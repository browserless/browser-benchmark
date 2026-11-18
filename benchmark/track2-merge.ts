// Validates complete shard/task/trial coverage for every harness represented by an input, then recomputes
// every derived row from trials. The workflow matrix detects a wholly absent harness.
import { isDeepStrictEqual } from 'node:util';
import {
  computeHarnessStats,
  computeShapeRows,
  computeSuccessStats,
  mean,
  successExecutionTimes,
} from './harnesses/aggregate.js';
import {
  TASK_SHAPES,
  taskSchema,
  trialRowSchema,
  type Task,
  type Track2Row,
  type TrialRow,
} from '../shared/results-schema.js';

export interface Track2Shard {
  source: string;
  header: unknown;
  rows: unknown[];
}

export interface MergedTrack2Run {
  metadata: {
    runId: string;
    taskSetSchemaVersion: number;
    trialsPerTask: number;
    selectedHarnesses: string[];
    gitSha: string;
    gitDirty: false;
    region: string;
    browserlessWsEndpoint?: string;
    mergedFromShardCount: number;
  };
  tasks: Task[];
  rows: Track2Row[];
}

interface ShardIdentity {
  index: number;
  count: number;
  selectedTaskIds: string[];
}

export function mergeTrack2Shards(shards: Track2Shard[]): MergedTrack2Run {
  if (shards.length === 0) throw new Error('Expected at least one Track 2 shard');

  const first = shards[0];
  const firstHeader = readHeader(first.header, first.source);
  const runId = requiredString(firstHeader.runId, 'runId', first.source);
  const taskSetSchemaVersion = positiveInteger(firstHeader.taskSetSchemaVersion, 'taskSetSchemaVersion', first.source);
  const trialsPerTask = positiveInteger(firstHeader.trialsPerTask, 'trialsPerTask', first.source);
  const gitSha = requiredString(firstHeader.gitSha, 'gitSha', first.source);
  const region = requiredString(firstHeader.region, 'region', first.source);
  const firstIdentity = parseShardIdentity(firstHeader.taskShard, first.source);
  const selectedTaskIds = firstIdentity.selectedTaskIds;

  const taskDefinitions = new Map<string, Task>();
  const shardIndices = new Map<string, Map<number, string>>();
  const categories = new Map<string, TrialRow['category']>();
  const trials = new Map<string, TrialRow>();
  let browserlessWsEndpoint: string | undefined;
  let browserlessWsEndpointSource: string | undefined;
  let browserlessWsEndpointPresent: boolean | undefined;

  for (const shard of shards) {
    const header = readHeader(shard.header, shard.source);
    equalField('runId', requiredString(header.runId, 'runId', shard.source), runId, shard.source, first.source);
    equalField(
      'taskSetSchemaVersion',
      positiveInteger(header.taskSetSchemaVersion, 'taskSetSchemaVersion', shard.source),
      taskSetSchemaVersion,
      shard.source,
      first.source,
    );
    equalField(
      'trialsPerTask',
      positiveInteger(header.trialsPerTask, 'trialsPerTask', shard.source),
      trialsPerTask,
      shard.source,
      first.source,
    );
    equalField('gitSha', requiredString(header.gitSha, 'gitSha', shard.source), gitSha, shard.source, first.source);
    if (header.gitDirty !== false) {
      throw new Error(`${shard.source}: gitDirty must be false, got ${String(header.gitDirty)}`);
    }
    equalField('region', requiredString(header.region, 'region', shard.source), region, shard.source, first.source);
    const harnesses = uniqueStrings(header.selectedHarnesses, 'selectedHarnesses', shard.source);
    if (harnesses.includes('browserless-agent')) {
      const shardBrowserlessWsEndpoint = optionalBrowserlessWsEndpoint(header.browserlessWsEndpoint, shard.source);
      const present = shardBrowserlessWsEndpoint !== undefined;
      if (browserlessWsEndpointPresent === undefined) {
        browserlessWsEndpointPresent = present;
        browserlessWsEndpoint = shardBrowserlessWsEndpoint;
        browserlessWsEndpointSource = shard.source;
      } else {
        equalField(
          'browserlessWsEndpoint presence',
          present,
          browserlessWsEndpointPresent,
          shard.source,
          browserlessWsEndpointSource!,
        );
      }
      if (shardBrowserlessWsEndpoint && browserlessWsEndpoint) {
        equalField(
          'browserlessWsEndpoint',
          shardBrowserlessWsEndpoint,
          browserlessWsEndpoint,
          shard.source,
          browserlessWsEndpointSource!,
        );
      }
    }

    const identity = parseShardIdentity(header.taskShard, shard.source);
    if (identity.count !== firstIdentity.count) {
      throw new Error(`${shard.source}: shard count does not match ${first.source}`);
    }
    if (!isDeepStrictEqual(identity.selectedTaskIds, selectedTaskIds)) {
      throw new Error(`${shard.source}: selectedTaskIds do not match ${first.source}`);
    }

    const expectedTaskIds = selectedTaskIds.filter((_, index) => index % identity.count === identity.index);
    const shardTasks = readTasks(header.tasks, shard.source);
    if (
      !isDeepStrictEqual(
        shardTasks.map((task) => task.id),
        expectedTaskIds,
      )
    ) {
      throw new Error(
        `${shard.source}: tasks for shard ${identity.index} must be ${expectedTaskIds.join(', ') || '(none)'}`,
      );
    }

    for (const task of shardTasks) {
      const existing = taskDefinitions.get(task.id);
      if (existing && !isDeepStrictEqual(existing, task)) {
        throw new Error(`${shard.source}: conflicting definition for task ${task.id}`);
      }
      taskDefinitions.set(task.id, task);
    }

    for (const harness of harnesses) {
      const indices = shardIndices.get(harness) ?? new Map<number, string>();
      const duplicate = indices.get(identity.index);
      if (duplicate) {
        throw new Error(`${shard.source}: ${harness} has duplicate shard ${identity.index} (also ${duplicate})`);
      }
      indices.set(identity.index, shard.source);
      shardIndices.set(harness, indices);
    }

    for (const [rowIndex, value] of shard.rows.entries()) {
      const rowSource = `${shard.source}:${rowIndex + 2}`;
      const row = readTrialRow(value, rowSource);
      if (!row) continue;
      if (!harnesses.includes(row.harness)) {
        throw new Error(`${rowSource}: trial harness ${row.harness} is not declared by selectedHarnesses`);
      }
      if (!expectedTaskIds.includes(row.task)) {
        throw new Error(`${rowSource}: trial task ${row.task} does not belong to shard ${identity.index}`);
      }
      if (!Number.isSafeInteger(row.trial) || row.trial < 0 || row.trial >= trialsPerTask) {
        throw new Error(`${rowSource}: invalid trial index ${row.trial} for ${row.harness}/${row.task}`);
      }
      const category = categories.get(row.harness);
      if (category && category !== row.category) {
        throw new Error(`${rowSource}: harness ${row.harness} has conflicting category ${row.category}`);
      }
      categories.set(row.harness, row.category);

      const key = trialKey(row.harness, row.task, row.trial);
      if (trials.has(key)) {
        throw new Error(`${rowSource}: duplicate trial ${row.harness}/${row.task}/${row.trial}`);
      }
      trials.set(key, row);
    }
  }

  const selectedHarnesses = [...shardIndices.keys()].sort();
  for (const harness of selectedHarnesses) {
    const indices = shardIndices.get(harness)!;
    for (let index = 0; index < firstIdentity.count; index++) {
      if (!indices.has(index)) throw new Error(`Harness ${harness} is missing shard ${index}`);
    }
    for (const taskId of selectedTaskIds) {
      for (let trial = 0; trial < trialsPerTask; trial++) {
        if (!trials.has(trialKey(harness, taskId, trial))) {
          throw new Error(`Harness ${harness} is missing trial ${taskId}/${trial}`);
        }
      }
    }
  }

  const tasks = selectedTaskIds.map((taskId) => {
    const task = taskDefinitions.get(taskId);
    if (!task) throw new Error(`Logical run is missing task definition ${taskId}`);
    return task;
  });
  const shapeOf = new Map(tasks.map((task) => [task.id, task.shape]));
  const headlineTaskCount = tasks.filter((task) => task.shape !== 'artifact').length;
  const rows: Track2Row[] = [];

  for (const harness of selectedHarnesses) {
    const category = categories.get(harness)!;
    const harnessTrials: TrialRow[] = [];
    for (const task of tasks) {
      const taskTrials: TrialRow[] = [];
      for (let trial = 0; trial < trialsPerTask; trial++) {
        const row = trials.get(trialKey(harness, task.id, trial))!;
        rows.push(row);
        taskTrials.push(row);
        harnessTrials.push(row);
      }
      const stats = computeSuccessStats(taskTrials);
      rows.push({
        aggregate: 'task',
        harness,
        category,
        task: task.id,
        trials: trialsPerTask,
        successRate: stats.successRate,
        judgeErrorRate: stats.judgeErrorRate,
        avgExecutionTimeS: mean(successExecutionTimes(taskTrials)),
      });
    }

    const headlineTrials = harnessTrials.filter((trial) => shapeOf.get(trial.task) !== 'artifact');
    rows.push({
      aggregate: 'harness',
      harness,
      category,
      trialsPerTask,
      taskCount: headlineTaskCount,
      ...computeHarnessStats(headlineTrials),
    });
    for (const shapeRow of computeShapeRows(harnessTrials, (trial) => shapeOf.get(trial.task)!, TASK_SHAPES)) {
      rows.push({ aggregate: 'shape', harness, category, ...shapeRow });
    }
  }

  return {
    metadata: {
      runId,
      taskSetSchemaVersion,
      trialsPerTask,
      selectedHarnesses,
      gitSha,
      gitDirty: false,
      region,
      ...(browserlessWsEndpoint ? { browserlessWsEndpoint } : {}),
      mergedFromShardCount: shards.length,
    },
    tasks,
    rows,
  };
}

function parseShardIdentity(value: unknown, source: string): ShardIdentity {
  if (!isRecord(value)) {
    throw new Error(`${source}: taskShard metadata is required`);
  }
  const index = nonNegativeInteger(value.index, 'taskShard.index', source);
  const count = positiveInteger(value.count, 'taskShard.count', source);
  if (index >= count) throw new Error(`${source}: taskShard.index ${index} must be less than shard count ${count}`);
  return {
    index,
    count,
    selectedTaskIds: uniqueStrings(value.selectedTaskIds, 'taskShard.selectedTaskIds', source),
  };
}

function readHeader(value: unknown, source: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new Error(`${source}: expected a Track 2 run_metadata header`);
  }
  if (value.type !== 'run_metadata' || value.track !== 'track2') {
    throw new Error(`${source}: expected a Track 2 run_metadata header`);
  }
  return value;
}

function readTasks(value: unknown, source: string): Task[] {
  if (!Array.isArray(value)) throw new Error(`${source}: tasks must be an array`);
  return value.map((task) => readTask(task, source));
}

function readTask(value: unknown, source: string): Task {
  const parsed = taskSchema.safeParse(value);
  if (!parsed.success) {
    const id = isRecord(value) && typeof value.id === 'string' ? ` ${value.id}` : '';
    throw new Error(`${source}: task${id} has an invalid definition`);
  }
  return parsed.data;
}

function readTrialRow(value: unknown, source: string): TrialRow | undefined {
  if (!isRecord(value)) throw invalidResultRow(source);
  const row = value;
  if (row.aggregate === 'task' || row.aggregate === 'harness' || row.aggregate === 'shape') return undefined;
  if (row.aggregate === 'trial' && typeof row.trial === 'number' && !Number.isSafeInteger(row.trial)) {
    throw new Error(`${source}: invalid trial index ${row.trial}`);
  }
  const parsed = trialRowSchema.safeParse(row);
  if (!parsed.success) throw invalidResultRow(source);
  const validated = parsed.data;
  const judgeError = validated.judgeError;
  if (
    (validated.success && validated.errorType !== 'none') ||
    (typeof judgeError === 'string' && (!judgeError.trim() || validated.success || validated.errorType !== 'none'))
  ) {
    throw invalidResultRow(source);
  }
  return validated;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function invalidResultRow(source: string): Error {
  return new Error(`${source}: invalid result row`);
}

function uniqueStrings(value: unknown, name: string, source: string): string[] {
  if (!Array.isArray(value) || value.length === 0 || !value.every((item) => typeof item === 'string' && item)) {
    throw new Error(`${source}: ${name} must be a non-empty string array`);
  }
  if (new Set(value).size !== value.length) throw new Error(`${source}: ${name} must not contain duplicates`);
  return value;
}

function requiredString(value: unknown, name: string, source: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${source}: ${name} must be a non-empty string`);
  return value;
}

function optionalBrowserlessWsEndpoint(value: unknown, source: string): string | undefined {
  if (value === undefined) return undefined;
  const identity = requiredString(value, 'browserlessWsEndpoint', source);
  let endpoint: URL;
  try {
    endpoint = new URL(identity);
  } catch {
    throw new Error(`${source}: browserlessWsEndpoint must be a safe wss: endpoint identity`);
  }
  if (endpoint.protocol !== 'wss:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error(`${source}: browserlessWsEndpoint must be a safe wss: endpoint identity`);
  }
  const pathname = endpoint.pathname.replace(/\/+$/, '');
  return `${endpoint.origin}${pathname === '' ? '' : pathname}`;
}

function positiveInteger(value: unknown, name: string, source: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${source}: ${name} must be a positive integer`);
  }
  return value;
}

function nonNegativeInteger(value: unknown, name: string, source: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${source}: ${name} must be a non-negative integer`);
  }
  return value;
}

function equalField(name: string, actual: unknown, expected: unknown, source: string, expectedSource: string): void {
  if (actual !== expected) {
    throw new Error(`${source}: ${name} does not match ${expectedSource}`);
  }
}

function trialKey(harness: string, task: string, trial: number): string {
  return JSON.stringify([harness, task, trial]);
}
