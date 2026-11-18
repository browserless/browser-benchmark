// Track 2 CLI entry point — runs every selected harness against the task set, judges each result, reports cost.
import { parseArgs } from 'node:util';
import { isatty } from 'node:tty';
import { HARNESSES } from './harnesses/index.js';
import { judge } from './harnesses/judge.js';
import { fetchHnTopStoryTitle } from './harnesses/hn-ground-truth.js';
import { computeLlmCostUsd } from './harnesses/llm-pricing.js';
import {
  computeSuccessStats,
  computeHarnessStats,
  computeShapeRows,
  mean,
  successExecutionTimes,
} from './harnesses/aggregate.js';
import { applyTaskShard } from './harnesses/task-shard.js';
import { projectTrack2Budget, formatBudgetLine } from './harnesses/budget.js';
import { missingEnvKeys } from './env-check.js';
import { createResultsWriter, type ResultsWriter } from './results.js';
import { browserlessWsEndpointIdentity } from './browserless-endpoint.js';
import { createMultiProgress, type Progress } from './progress.js';
import tasksFile from './tasks/agentic-tasks.json' with { type: 'json' };
import {
  TASK_SHAPES,
  taskSchema,
  type Task,
  type TaskResult,
  type Track2Row,
  type TrialRow,
} from '../shared/results-schema.js';

const taskInventory = tasksFile.tasks as Task[];
const defaultTaskIds = (tasksFile as { default_task_ids: string[] }).default_task_ids;
if (new Set(defaultTaskIds).size !== defaultTaskIds.length) throw new Error('default_task_ids contains duplicates');
const defaultTaskIdSet = new Set(defaultTaskIds);
const defaultTasks = taskInventory.filter((task) => defaultTaskIdSet.has(task.id));
if (defaultTasks.length !== defaultTaskIds.length) throw new Error('default_task_ids references an unknown task');

// --harness <name>     (repeatable) narrows to known harnesses; omit to run all.
// --task <id>          (repeatable) narrows to known tasks; omit to run the full task set.
// --task-shard <k>/<n> further narrows to every k-th task (applied after --task) — lets CI split one
//                      harness's task set across parallel jobs without hardcoding per-shard task ids;
//                      the selected shard must contain at least one task.
// --run-id <id>        stable logical run identity; required with --task-shard so the merger can reject differing ids.
// --trials <n>         positive integer repeated runs per task (default 1; fits current assumed plans)
// --allow-overage      proceed even when the pre-flight projects a provider's monthly allocation breach
const args = parseArgs({
  options: {
    harness: { type: 'string', multiple: true },
    task: { type: 'string', multiple: true },
    'task-shard': { type: 'string' },
    'run-id': { type: 'string' },
    trials: { type: 'string', default: '1' },
    'allow-overage': { type: 'boolean', default: false },
  },
});

const requestedHarnesses = args.values.harness ?? [];
const requestedTasks = args.values.task ?? [];
const harnessNames = new Set(HARNESSES.map((harness) => harness.name));
const taskIds = new Set(taskInventory.map((task) => task.id));

const unknownHarnesses = requestedHarnesses.filter((name) => !harnessNames.has(name));
if (unknownHarnesses.length) {
  throw new Error(`Unknown --harness value(s): ${unknownHarnesses.join(', ')}`);
}
const unknownTasks = requestedTasks.filter((id) => !taskIds.has(id));
if (unknownTasks.length) {
  throw new Error(`Unknown --task value(s): ${unknownTasks.join(', ')}`);
}

const selectedHarnesses = requestedHarnesses.length
  ? HARNESSES.filter((harness) => requestedHarnesses.includes(harness.name))
  : HARNESSES;
const selectedTasks = taskSchema
  .array()
  .parse(requestedTasks.length ? taskInventory.filter((task) => requestedTasks.includes(task.id)) : defaultTasks);
const trialsPerTask = Number(args.values.trials);
if (!Number.isSafeInteger(trialsPerTask) || trialsPerTask < 1) {
  throw new Error(`--trials must be a positive integer, got "${args.values.trials}"`);
}
const { tasks, shard } = applyTaskShard(selectedTasks, args.values['task-shard']);
const runId = args.values['run-id']?.trim();
if (shard && !runId) throw new Error('--run-id is required with --task-shard so every shard names one logical run');
if (shard && tasks.length === 0) throw new Error(`task shard ${shard.index}/${shard.count} selects no tasks`);
const browserlessWsEndpoint = selectedHarnesses.some((harness) => harness.name === 'browserless-agent')
  ? browserlessWsEndpointIdentity()
  : undefined;

const TASK_TIMEOUT_MS = 5 * 60 * 1000;

// Grace period for a signal-respecting harness to return real cost data after abort, before the synthetic
// fallback wins the race — without it, fallback.resolve() fires the same tick as abort() and wins almost every time.
const TIMEOUT_GRACE_MS = 3000;

// Aborts at the deadline so adapters can cancel or stop their provider run. Racing a synthetic timeout is
// still required because a provider SDK may never settle; runHarness refuses to start another paid task
// after such a timeout unless the adapter can prove abort completion synchronously.
function withTimeout(makeCall: (signal: AbortSignal) => Promise<TaskResult>, ms: number): Promise<TaskResult> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  let graceTimer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<TaskResult>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      // Without this delay, fallback.resolve() wins the race before a harness's own abort-result can settle, silently discarding real cost data.
      graceTimer = setTimeout(() => {
        // stepsTaken omitted — genuinely unknown here, not a real zero.
        resolve({ success: false, executionTimeS: ms / 1000, errorType: 'timeout' });
      }, TIMEOUT_GRACE_MS);
    }, ms);
  });
  const call = makeCall(controller.signal).catch((error) => {
    if (controller.signal.aborted) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      return { success: false, executionTimeS: ms / 1000, errorType: 'timeout', errorMessage } as TaskResult;
    }
    throw error;
  });
  return Promise.race([call, timeout]).finally(() => {
    clearTimeout(timer);
    clearTimeout(graceTimer);
  });
}

let resultsWriter: ResultsWriter<Track2Row> | undefined;

let rowsWritten = 0;
// Counted separately from rowsWritten for the completeness check in main(): the aggregate rows (task, harness,
// shape) are derived from trials and written immediately after them, so a run cut short is caught by the trial
// count alone — no need to predict how many aggregate rows a given task/shape selection produces.
let trialRowsWritten = 0;

// Echoed to stdout only when something is actually consuming it (`> rows.jsonl`, `| jq`). On a terminal the
// rows are already on disk at resultsWriter.path, so printing them there just buries the progress bars under a
// wall of JSON — one row per cell, each one scrolling the block.
function reportRow(row: Track2Row) {
  if (!isatty(process.stdout.fd)) console.log(JSON.stringify(row));
  if (!resultsWriter) throw new Error('results writer was not initialized');
  resultsWriter.writeRow(row);
  rowsWritten += 1;
}

async function runTrial(
  harness: (typeof HARNESSES)[number],
  task: Task,
  trial: number,
  resolvedDynamicGroundTruth?: string,
): Promise<TrialRow> {
  let result: TaskResult;
  const startedAt = Date.now();
  try {
    result = await withTimeout((signal) => harness.runTask(task, signal), TASK_TIMEOUT_MS);
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    // stepsTaken omitted — genuinely unknown here (the harness threw before we can say how far it got).
    result = {
      success: false,
      executionTimeS: (Date.now() - startedAt) / 1000,
      errorType: 'agent-error',
      errorMessage,
    };
    console.error(`${harness.name} threw on task ${task.id} (trial ${trial}):`, errorMessage);
  }

  let judged = false;
  let judgeError: string | undefined;
  if (result.errorType === 'none') {
    try {
      judged = await judge(task, result, resolvedDynamicGroundTruth);
    } catch (err) {
      judgeError = err instanceof Error ? err.message : String(err);
      console.error(`judge() threw on task ${task.id} (trial ${trial}):`, judgeError);
    }
  }

  const llmInferenceCostUsd =
    result.llmInputTokens !== undefined && result.llmOutputTokens !== undefined
      ? computeLlmCostUsd(
          result.llmInputTokens,
          result.llmOutputTokens,
          result.llmCacheCreationInputTokens,
          result.llmCacheReadInputTokens,
        )
      : undefined;
  // Requires every component of a path — a partial sum would silently understate cost and overstate costEfficiency.
  // Neither path is live today: no harness reports both llmInputTokens and llmOutputTokens, and Anchor Browser's
  // published per-step rate is a range rather than a point estimate. totalTaskCostUsd is
  // therefore undefined for every harness right now.
  const totalTaskCostUsd =
    result.browserSessionCostUsd !== undefined && llmInferenceCostUsd !== undefined
      ? result.browserSessionCostUsd + llmInferenceCostUsd
      : result.browserSessionCostUsd !== undefined && result.agentStepCostUsd !== undefined
        ? result.browserSessionCostUsd + result.agentStepCostUsd
        : undefined;

  return {
    ...result,
    aggregate: 'trial',
    harness: harness.name,
    category: harness.category,
    task: task.id,
    trial,
    success: judged,
    judgeError,
    resolvedDynamicGroundTruth,
    llmInferenceCostUsd,
    totalTaskCostUsd,
  };
}

// Sequential within a harness (per-account rate limits); harnesses hit different vendors, so running them
// concurrently (see main()) is safe. progress is this harness's own row in the multi-bar block built in
// main() — calling its methods from several concurrent runHarness calls at once is safe because none of
// them await anything internally.
async function runHarness(
  harness: (typeof HARNESSES)[number],
  progress: Progress,
  dynamicGroundTruth: ReadonlyMap<string, string>,
): Promise<void> {
  const missing = missingEnvKeys(harness.envKeys);
  if (missing.length) {
    progress.log(`SKIP: ${harness.name} — missing required env var(s): ${missing.join(', ')}`);
    return;
  }

  const allTrials: TrialRow[] = [];

  for (const task of tasks) {
    const taskTrials: TrialRow[] = [];
    for (let trial = 0; trial < trialsPerTask; trial++) {
      progress.update(`task=${task.id} trial=${trial + 1}/${trialsPerTask}`);
      const record = await runTrial(harness, task, trial, dynamicGroundTruth.get(task.id));
      taskTrials.push(record);
      allTrials.push(record);
      reportRow(record);
      trialRowsWritten += 1;
      progress.complete();
      if (record.errorType === 'timeout' && harness.timeoutSafety !== 'abortable') {
        throw new Error(
          `${harness.name} timed out and cannot confirm provider-side cancellation; stopping this shard before another paid task starts`,
        );
      }
    }

    const taskStats = computeSuccessStats(taskTrials);
    reportRow({
      harness: harness.name,
      category: harness.category,
      task: task.id,
      aggregate: 'task',
      trials: trialsPerTask,
      successRate: taskStats.successRate,
      judgeErrorRate: taskStats.judgeErrorRate,
      // Judged successes only — see successExecutionTimes: a fast failure must not read as a fast task.
      avgExecutionTimeS: mean(successExecutionTimes(taskTrials)),
    });
  }

  // 'artifact' shape is excluded from headline numbers (tasks/README.md) but still reported in the by-shape breakdown.
  const shapeOf = new Map(tasks.map((t) => [t.id, t.shape]));
  const headlineTrials = allTrials.filter((r) => shapeOf.get(r.task) !== 'artifact');
  const headlineTaskCount = tasks.filter((t) => t.shape !== 'artifact').length;

  reportRow({
    harness: harness.name,
    category: harness.category,
    aggregate: 'harness',
    trialsPerTask,
    taskCount: headlineTaskCount,
    ...computeHarnessStats(headlineTrials),
  });

  // Uses allTrials, not headlineTrials, so 'artifact' still gets its own row here.
  for (const shapeRow of computeShapeRows(allTrials, (t) => shapeOf.get(t.task)!, TASK_SHAPES)) {
    reportRow({ harness: harness.name, category: harness.category, aggregate: 'shape', ...shapeRow });
  }
}

async function main() {
  // Resolve changing answers before any provider call. A failed lookup aborts the suite instead of silently
  // changing that trial to a plausibility judge or comparing against a value captured after the agent ran.
  const dynamicGroundTruth = new Map<string, string>();
  if (selectedHarnesses.some((harness) => missingEnvKeys(harness.envKeys).length === 0)) {
    for (const task of tasks) {
      if (task.dynamicGroundTruth === 'hn-top-story') {
        const value = await fetchHnTopStoryTitle();
        if (!value) throw new Error(`could not capture dynamic ground truth for ${task.id} before paid calls`);
        dynamicGroundTruth.set(task.id, value);
      }
    }
  }

  // Countable monthly allocations are projected before spending; metered dollar spend isn't (depends on unknown
  // per-task duration). Projected against selectedTasks, not this shard's slice — a shard-only projection would under-report a breach by a factor of n.
  const budget = projectTrack2Budget(selectedHarnesses, selectedTasks.length, trialsPerTask);
  const breaches = budget.filter((b) => b.verdict === 'over');
  const unknowns = budget.filter((b) => b.verdict === 'unquantifiable');
  if (breaches.length || unknowns.length) {
    const shardNote = tasks.length === selectedTasks.length ? '' : ` (this shard runs ${tasks.length})`;
    console.error(`Budget pre-flight — ${selectedTasks.length} tasks x ${trialsPerTask} trials${shardNote}:`);
    for (const b of [...breaches, ...unknowns]) console.error(formatBudgetLine(b));
  }
  if (breaches.length && !args.values['allow-overage']) {
    console.error(
      `FATAL: ${breaches.length} harness(es) project past their assumed plan's monthly allocation. ` +
        `Lower --trials, narrow with --harness/--task, upgrade the plan, or pass --allow-overage to proceed anyway.`,
    );
    process.exit(1);
  }
  if (breaches.length) console.error('Proceeding past projected allocation breach: --allow-overage was passed.');

  resultsWriter = createResultsWriter<Track2Row>('track2', {
    taskSetSchemaVersion: tasksFile.schema_version,
    trialsPerTask,
    selectedHarnesses: selectedHarnesses.map((h) => h.name),
    tasks,
    runId,
    taskShard: shard && { ...shard, selectedTaskIds: selectedTasks.map((task) => task.id) },
    browserlessWsEndpoint,
  });

  console.error(`Writing results to ${resultsWriter.path}`);

  // One row per selected harness, one unit per trial within it. Harnesses missing their API key return
  // immediately inside runHarness without running any trials, so their row gets total 0 (still shown, just
  // never advances) rather than counting trials that are actually skipped.
  const multi = createMultiProgress(
    selectedHarnesses.map((h) => ({
      key: h.name,
      total: missingEnvKeys(h.envKeys).length === 0 ? tasks.length * trialsPerTask : 0,
      label: h.name,
    })),
  );

  // Node exits as soon as the event loop empties, even with an awaited promise still unsettled — runTrial
  // awaits judge() after the harness's own timeout, and a judge request that never settles would end the run
  // here with a partial results file and a 0 exit code. beforeExit is the only hook that still fires then
  // (process.exit() and uncaught throws skip it, and both already fail loudly).
  const plannedTrials =
    selectedHarnesses.filter((h) => missingEnvKeys(h.envKeys).length === 0).length * tasks.length * trialsPerTask;
  process.once('beforeExit', () => {
    if (trialRowsWritten < plannedTrials) {
      console.error(`Incomplete run: ${trialRowsWritten} of ${plannedTrials} planned trials reported a row.`);
      process.exitCode = 1;
    }
  });

  // allSettled, not all: a rejection here means something outside runTrial's own error handling (e.g. a disk
  // write failing) — Promise.all would abort the whole run and discard every other harness's in-flight work.
  const results = await Promise.allSettled(
    selectedHarnesses.map((h) => runHarness(h, multi.forKey(h.name), dynamicGroundTruth)),
  );
  multi.finish();
  // The rows aren't echoed to a terminal any more (see reportRow), so say what landed and where.
  console.error(`Wrote ${rowsWritten} rows to ${resultsWriter.path}`);
  for (const [i, result] of results.entries()) {
    if (result.status === 'rejected') {
      console.error(`${selectedHarnesses[i].name} failed unexpectedly:`, result.reason);
      // exitCode, not exit() — lets other harnesses finish flushing rows while still failing the process so CI can't mistake a partial run for a clean one.
      process.exitCode = 1;
    }
  }
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
