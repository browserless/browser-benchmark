// Tests that Track 2 shards form one complete run before aggregates are recomputed from trials.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeTrack2Shards } from '../track2-merge.js';
import type {
  HarnessAggregateRow,
  Track2Metadata as RunMetadataRow,
  Task,
  Track2Row,
  TrialRow,
} from '../../shared/results-schema.js';
import type { Track2Shard } from '../track2-merge.js';

function task(id: string, shape: Task['shape'] = 'read'): Task {
  return {
    id,
    description: `desc ${id}`,
    startingUrl: 'https://example.test',
    shape,
    ...(shape === 'artifact' ? { expectedArtifact: 'png' as const } : { groundTruth: id }),
  };
}

function trial(
  harness: string,
  taskId: string,
  trialIndex: number,
  success: boolean,
  category: TrialRow['category'] = 'autonomous-hosted',
): TrialRow {
  return {
    aggregate: 'trial',
    harness,
    category,
    task: taskId,
    trial: trialIndex,
    success,
    executionTimeS: trialIndex + 1,
    errorType: 'none',
  };
}

const poisonedAggregates: Track2Row[] = [
  {
    aggregate: 'task',
    harness: 'ignored',
    category: 'autonomous-hosted',
    task: 'ignored',
    trials: 999,
    successRate: 999,
    judgeErrorRate: 999,
    avgExecutionTimeS: 999,
  },
  {
    aggregate: 'harness',
    harness: 'ignored',
    category: 'autonomous-hosted',
    trialsPerTask: 999,
    taskCount: 999,
    successRate: 999,
    judgeErrorRate: 999,
    avgExecutionTimeS: 999,
    p95ExecutionTimeS: 999,
    timeoutRate: 999,
    costCoverageRate: 999,
    avgLlmInferenceCostUsd: 999,
    avgTotalTaskCostUsd: 999,
    costPerSuccessfulTaskUsd: 999,
    costEfficiency: 999,
  },
  {
    aggregate: 'shape',
    harness: 'ignored',
    category: 'autonomous-hosted',
    shape: 'read',
    trials: 999,
    successRate: 999,
    judgeErrorRate: 999,
  },
];

function shard(
  source: string,
  harness: string,
  index: number,
  tasks: Task[],
  options: { count?: number; trialsPerTask?: number; rows?: Track2Row[] } = {},
): Track2Shard {
  const count = options.count ?? 2;
  const trialsPerTask = options.trialsPerTask ?? 2;
  // Each JSONL file is parsed independently in production, so task definitions must not share references here.
  const shardTasks = structuredClone(tasks.filter((_, taskIndex) => taskIndex % count === index));
  const header: RunMetadataRow = {
    type: 'run_metadata',
    track: 'track2',
    timestamp: `2026-08-28T00:00:0${index}.000Z`,
    gitSha: 'abc123',
    gitDirty: false,
    nodeVersion: 'v22.0.0',
    region: 'us-east',
    ...(harness === 'browserless-agent' ? { browserlessWsEndpoint: 'wss://production-ams.browserless.io' } : {}),
    runId: 'run-1-attempt-1',
    taskSetSchemaVersion: 17,
    trialsPerTask,
    selectedHarnesses: [harness],
    tasks: shardTasks,
    taskShard: { index, count, selectedTaskIds: tasks.map((candidate) => candidate.id) },
  };
  const rows =
    options.rows ??
    shardTasks.flatMap((candidate, taskIndex) => [
      trial(harness, candidate.id, 0, true),
      trial(harness, candidate.id, 1, taskIndex % 2 === 0),
      ...poisonedAggregates,
    ]);
  return { source, header, rows };
}

function validRun(): Track2Shard[] {
  const tasks = [task('t1', 'read'), task('t2', 'artifact'), task('t3', 'form')];
  return [
    shard('h2-1.jsonl', 'h2', 1, tasks),
    shard('browserless-agent-0.jsonl', 'browserless-agent', 0, tasks),
    shard('h2-0.jsonl', 'h2', 0, tasks),
    shard('browserless-agent-1.jsonl', 'browserless-agent', 1, tasks),
  ];
}

function cloneRun(): Track2Shard[] {
  return structuredClone(validRun());
}

function runHeader(shard: Track2Shard): RunMetadataRow {
  return shard.header as RunMetadataRow;
}

test('mergeTrack2Shards: recomputes task, harness, and shape rows only from complete trial rows', () => {
  const merged = mergeTrack2Shards(validRun());

  assert.deepEqual(
    merged.tasks.map((candidate) => candidate.id),
    ['t1', 't2', 't3'],
  );
  assert.equal(merged.rows.filter((row) => row.aggregate === 'trial').length, 12);
  assert.equal(merged.rows.filter((row) => row.aggregate === 'task').length, 6);

  const browserlessT1 = merged.rows.find(
    (row) => row.aggregate === 'task' && row.harness === 'browserless-agent' && row.task === 't1',
  );
  assert.deepEqual(browserlessT1, {
    aggregate: 'task',
    harness: 'browserless-agent',
    category: 'autonomous-hosted',
    task: 't1',
    trials: 2,
    successRate: 1,
    judgeErrorRate: 0,
    avgExecutionTimeS: 1.5,
  });

  const browserlessT3 = merged.rows.find(
    (row): row is Extract<Track2Row, { aggregate: 'task' }> =>
      row.aggregate === 'task' && row.harness === 'browserless-agent' && row.task === 't3',
  );
  assert.equal(browserlessT3?.avgExecutionTimeS, 1, 'task timing excludes failed trials, matching run-agentic');

  const browserless = merged.rows.find(
    (row): row is HarnessAggregateRow => row.aggregate === 'harness' && row.harness === 'browserless-agent',
  );
  assert.equal(browserless?.taskCount, 2);
  assert.equal(browserless?.successRate, 0.75);
  assert.ok(
    merged.rows.some(
      (row) => row.aggregate === 'shape' && row.harness === 'browserless-agent' && row.shape === 'artifact',
    ),
  );
  assert.ok(!merged.rows.some((row) => row.harness === 'ignored'));
});

test('mergeTrack2Shards: output ordering does not depend on input file ordering', () => {
  const shards = validRun();
  assert.deepEqual(mergeTrack2Shards(shards), mergeTrack2Shards([...shards].reverse()));
});

test('mergeTrack2Shards: returns validated producer provenance for the merged header', () => {
  assert.deepEqual(mergeTrack2Shards(validRun()).metadata, {
    runId: 'run-1-attempt-1',
    taskSetSchemaVersion: 17,
    trialsPerTask: 2,
    selectedHarnesses: ['browserless-agent', 'h2'],
    gitSha: 'abc123',
    gitDirty: false,
    region: 'us-east',
    browserlessWsEndpoint: 'wss://production-ams.browserless.io',
    mergedFromShardCount: 4,
  });
});

test('mergeTrack2Shards: rejects incomplete or conflicting run metadata', () => {
  const cases: Array<[string, (shards: Track2Shard[]) => void, RegExp]> = [
    [
      'wrong first header',
      (shards) => ((runHeader(shards[0]) as unknown as Record<string, unknown>).track = 'track1'),
      /Track 2 run_metadata header/,
    ],
    ['mixed run id', (shards) => (runHeader(shards[0]).runId = 'another-run'), /runId/],
    ['mixed schema', (shards) => (runHeader(shards[0]).taskSetSchemaVersion = 18), /taskSetSchemaVersion/],
    [
      'unsafe schema integer',
      (shards) => (runHeader(shards[0]).taskSetSchemaVersion = Number.MAX_SAFE_INTEGER + 1),
      /taskSetSchemaVersion/,
    ],
    ['mixed sha', (shards) => (runHeader(shards[0]).gitSha = 'def456'), /gitSha/],
    ['dirty producer', (shards) => shards.forEach((item) => (runHeader(item).gitDirty = true)), /gitDirty/],
    ['mixed region', (shards) => (runHeader(shards[0]).region = 'us-west'), /region/],
    [
      'mixed Browserless endpoint',
      (shards) =>
        (runHeader(shards.find((item) => item.source === 'browserless-agent-0.jsonl')!).browserlessWsEndpoint =
          'wss://production-sfo.browserless.io'),
      /browserlessWsEndpoint/,
    ],
    [
      'Browserless endpoint with secret query',
      (shards) =>
        shards
          .filter((item) => item.source.startsWith('browserless-agent-'))
          .forEach((item) => (runHeader(item).browserlessWsEndpoint = 'wss://host?token=secret')),
      /browserlessWsEndpoint/,
    ],
    ['mixed trials', (shards) => (runHeader(shards[0]).trialsPerTask = 3), /trialsPerTask/],
    [
      'mixed shard count',
      (shards) => (runHeader(shards[0]).taskShard = { index: 1, count: 3, selectedTaskIds: ['t1', 't2', 't3'] }),
      /shard count/,
    ],
    [
      'duplicate selected harness',
      (shards) => (runHeader(shards[0]).selectedHarnesses = ['h2', 'h2']),
      /selectedHarnesses/,
    ],
    [
      'mixed selected tasks',
      (shards) => ((runHeader(shards[0]).taskShard as { selectedTaskIds: string[] }).selectedTaskIds = ['t1', 't2']),
      /selectedTaskIds/,
    ],
  ];

  for (const [name, mutate, expected] of cases) {
    const shards = cloneRun();
    mutate(shards);
    assert.throws(() => mergeTrack2Shards(shards), expected, name);
  }
});

test('mergeTrack2Shards: rejects mixed Browserless endpoint presence in either shard ordering', () => {
  const shards = cloneRun();
  delete runHeader(shards.find((item) => item.source === 'browserless-agent-0.jsonl')!).browserlessWsEndpoint;
  assert.throws(() => mergeTrack2Shards(shards), /browserlessWsEndpoint/);
  assert.throws(() => mergeTrack2Shards([...shards].reverse()), /browserlessWsEndpoint/);
});

test('mergeTrack2Shards: accepts legacy runs where every Browserless shard omits endpoint metadata', () => {
  const shards = cloneRun();
  for (const shard of shards.filter((item) => item.source.startsWith('browserless-agent-'))) {
    delete runHeader(shard).browserlessWsEndpoint;
  }
  assert.equal(mergeTrack2Shards(shards).metadata.browserlessWsEndpoint, undefined);
});

test('mergeTrack2Shards: rejects missing and duplicate shard indices per harness', () => {
  const missing = validRun().filter((item) => item.source !== 'browserless-agent-1.jsonl');
  assert.throws(() => mergeTrack2Shards(missing), /browserless-agent.*missing shard 1/);

  const duplicate = validRun();
  duplicate.push(structuredClone(duplicate[0]));
  duplicate.at(-1)!.source = 'duplicate.jsonl';
  assert.throws(() => mergeTrack2Shards(duplicate), /h2.*duplicate shard 1/);
});

test('mergeTrack2Shards: rejects task definition conflicts and wrong shard membership', () => {
  const conflicting = cloneRun();
  runHeader(conflicting[0]).tasks![0].description = 'conflicting task definition';
  assert.throws(() => mergeTrack2Shards(conflicting), /conflicting definition.*t2/);

  const misplaced = cloneRun();
  runHeader(misplaced[0]).tasks = [task('t1')];
  assert.throws(() => mergeTrack2Shards(misplaced), /tasks.*shard 1/);
});

test('mergeTrack2Shards: rejects malformed task definitions', () => {
  const cases: Array<[string, (candidate: Record<string, unknown>) => void]> = [
    ['missing description', (candidate) => delete candidate.description],
    ['invalid startingUrl', (candidate) => (candidate.startingUrl = 42)],
    ['invalid groundTruth', (candidate) => (candidate.groundTruth = ['valid', 42])],
    ['invalid dynamicGroundTruth', (candidate) => (candidate.dynamicGroundTruth = 'unknown')],
    ['invalid antibot', (candidate) => (candidate.antibot = false)],
    ['invalid expectedArtifact', (candidate) => (candidate.expectedArtifact = 'text')],
    ['undeclared field', (candidate) => (candidate.authorization = 'secret')],
  ];

  for (const [name, mutate] of cases) {
    const shards = cloneRun();
    mutate(runHeader(shards[0]).tasks![0] as unknown as Record<string, unknown>);
    assert.throws(() => mergeTrack2Shards(shards), /task.*(?:invalid|non-empty|unexpected)/, name);
  }
});

test('mergeTrack2Shards: rejects trials outside the declared harness, task, category, or index', () => {
  const cases: Array<[string, (shards: Track2Shard[]) => void, RegExp]> = [
    [
      'undeclared harness',
      (shards) => ((shards[0].rows[0] as TrialRow).harness = 'other'),
      /h2-1\.jsonl:2: trial harness.*not declared/,
    ],
    [
      'wrong task',
      (shards) => ((shards[0].rows[0] as TrialRow).task = 't1'),
      /h2-1\.jsonl:2: trial task.*does not belong/,
    ],
    [
      'unknown category',
      (shards) => ((shards[0].rows[0] as TrialRow).category = 'other' as TrialRow['category']),
      /h2-1\.jsonl:2: invalid result row/,
    ],
    [
      'out of range index',
      (shards) => ((shards[0].rows[0] as TrialRow).trial = 2),
      /h2-1\.jsonl:2: invalid trial index/,
    ],
    [
      'fractional index',
      (shards) => ((shards[0].rows[0] as TrialRow).trial = 0.5),
      /h2-1\.jsonl:2: invalid trial index/,
    ],
  ];

  for (const [name, mutate, expected] of cases) {
    const shards = cloneRun();
    mutate(shards);
    assert.throws(() => mergeTrack2Shards(shards), expected, name);
  }
});

test('mergeTrack2Shards: rejects duplicate and missing trial identities', () => {
  const duplicate = cloneRun();
  duplicate[0].rows.push(structuredClone(duplicate[0].rows[0]));
  assert.throws(() => mergeTrack2Shards(duplicate), /duplicate trial/);

  const missing = cloneRun();
  missing[0].rows.splice(0, 1);
  assert.throws(() => mergeTrack2Shards(missing), /missing trial/);
});

test('mergeTrack2Shards: rejects malformed trial rows and unknown aggregate types', () => {
  const cases: Array<[string, unknown]> = [
    ['non-object row', null],
    ['unknown aggregate', { aggregate: 'unknown' }],
    ['undeclared field', { ...trial('h2', 't2', 0, true), apiKey: 'secret' }],
    ['invalid success', { ...trial('h2', 't2', 0, true), success: 'false' }],
    ['success with execution error', { ...trial('h2', 't2', 0, true), errorType: 'timeout' }],
    ['blank judge error', { ...trial('h2', 't2', 0, false), judgeError: '  ' }],
    ['successful judge error', { ...trial('h2', 't2', 0, true), judgeError: 'judge unavailable' }],
    [
      'execution and judge error',
      { ...trial('h2', 't2', 0, false), errorType: 'agent-error', judgeError: 'judge unavailable' },
    ],
    ['missing executionTimeS', { ...trial('h2', 't2', 0, true), executionTimeS: undefined }],
    ['negative executionTimeS', { ...trial('h2', 't2', 0, true), executionTimeS: -1 }],
    ['non-finite executionTimeS', { ...trial('h2', 't2', 0, true), executionTimeS: Infinity }],
    ['invalid errorType', { ...trial('h2', 't2', 0, true), errorType: 'unknown' }],
    ['invalid judgeError', { ...trial('h2', 't2', 0, true), judgeError: false }],
    ['invalid output', { ...trial('h2', 't2', 0, true), output: 42 }],
    ['invalid artifact type', { ...trial('h2', 't2', 0, true), artifactBytesDetected: ['gif'] }],
  ];

  for (const [name, malformed] of cases) {
    const shards = cloneRun();
    (shards[0].rows as unknown[])[0] = malformed;
    assert.throws(() => mergeTrack2Shards(shards), /h2-1\.jsonl:2: invalid result row/, name);
  }

  const numericFields = [
    'stepsTaken',
    'llmInputTokens',
    'llmOutputTokens',
    'llmCacheCreationInputTokens',
    'llmCacheReadInputTokens',
    'browserSessionCostUsd',
    'agentStepCostUsd',
    'providerTotalCostUsd',
    'providerCreditsUsed',
    'llmInferenceCostUsd',
    'totalTaskCostUsd',
  ];
  for (const field of numericFields) {
    const shards = cloneRun();
    (shards[0].rows[0] as unknown as Record<string, unknown>)[field] = -1;
    assert.throws(() => mergeTrack2Shards(shards), /invalid result row/, field);
  }

  for (const field of ['stepsTaken', 'llmInputTokens', 'llmOutputTokens']) {
    const shards = cloneRun();
    (shards[0].rows[0] as unknown as Record<string, unknown>)[field] = 1.5;
    assert.throws(() => mergeTrack2Shards(shards), /invalid result row/, `${field} must be an integer`);
  }

  const unsafeCount = cloneRun();
  (unsafeCount[0].rows[0] as unknown as Record<string, unknown>).stepsTaken = Number.MAX_SAFE_INTEGER + 1;
  assert.throws(() => mergeTrack2Shards(unsafeCount), /invalid result row/, 'counts must be safe integers');
});

test('run-agentic rejects a sharded run without a run id before writing results', () => {
  const script = fileURLToPath(new URL('../run-agentic.ts', import.meta.url));
  const tsx = join(dirname(script), '..', 'node_modules', '.bin', 'tsx');
  const cwd = mkdtempSync(join(tmpdir(), 'browser-benchmark-run-agentic-'));
  try {
    const result = spawnSync(tsx, [script, '--task-shard', '0/1'], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, TSX_TSCONFIG_PATH: undefined },
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /--run-id is required with --task-shard/);
    assert.equal(existsSync(join(cwd, 'results')), false);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('run-agentic rejects invalid run selections before writing results', async (t) => {
  const script = fileURLToPath(new URL('../run-agentic.ts', import.meta.url));
  const tsx = join(dirname(script), '..', 'node_modules', '.bin', 'tsx');
  const taskManifest = JSON.parse(readFileSync(join(dirname(script), 'tasks', 'agentic-tasks.json'), 'utf8')) as {
    tasks: Task[];
  };
  const cases: Array<{ name: string; args: string[]; error: RegExp }> = [
    {
      name: 'unknown harness among valid selections',
      args: ['--harness', 'browserless-agent', '--harness', 'unknown-harness'],
      error: /Unknown --harness.*unknown-harness/,
    },
    {
      name: 'unknown task among valid selections',
      args: ['--task', taskManifest.tasks[0].id, '--task', 'unknown-task'],
      error: /Unknown --task.*unknown-task/,
    },
    {
      name: 'inventory-only task without independent scoring',
      args: ['--task', 'vuori-add-to-cart-joggers'],
      error: /require independent static or dynamic ground truth/,
    },
    { name: 'zero trials', args: ['--trials', '0'], error: /--trials must be a positive integer/ },
    { name: 'negative trials', args: ['--trials=-1'], error: /--trials must be a positive integer/ },
    { name: 'fractional trials', args: ['--trials', '1.5'], error: /--trials must be a positive integer/ },
    {
      name: 'empty task shard',
      args: ['--task', taskManifest.tasks[0].id, '--task-shard', '1/2', '--run-id', 'empty-shard-test'],
      error: /task shard 1\/2 selects no tasks/,
    },
  ];

  for (const scenario of cases) {
    await t.test(scenario.name, () => {
      const cwd = mkdtempSync(join(tmpdir(), 'browser-benchmark-run-agentic-invalid-'));
      try {
        const result = spawnSync(tsx, [script, ...scenario.args], {
          cwd,
          encoding: 'utf8',
          env: { ...process.env, TSX_TSCONFIG_PATH: undefined },
        });
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, scenario.error);
        assert.equal(existsSync(join(cwd, 'results')), false);
      } finally {
        rmSync(cwd, { recursive: true, force: true });
      }
    });
  }
});

test('run-agentic writes complete logical-run metadata and only its local task slice', () => {
  const script = fileURLToPath(new URL('../run-agentic.ts', import.meta.url));
  const tsx = join(dirname(script), '..', 'node_modules', '.bin', 'tsx');
  const cwd = mkdtempSync(join(tmpdir(), 'browser-benchmark-run-agentic-metadata-'));
  const taskManifest = JSON.parse(readFileSync(join(dirname(script), 'tasks', 'agentic-tasks.json'), 'utf8')) as {
    tasks: Task[];
  };
  const selectedTasks = taskManifest.tasks.slice(0, 3);
  const args = selectedTasks.flatMap((candidate) => ['--task', candidate.id]);
  try {
    const result = spawnSync(
      tsx,
      [
        script,
        '--harness',
        'browserless-agent',
        ...args,
        '--task-shard',
        '1/2',
        '--run-id',
        'producer-contract-test',
        '--trials',
        '1',
      ],
      {
        cwd,
        encoding: 'utf8',
        env: {
          ...process.env,
          BROWSERLESS_API_KEY: '',
          BROWSERLESS_WS_ENDPOINT: 'wss://production-ams.browserless.io/?token=do-not-record',
          TSX_TSCONFIG_PATH: undefined,
        },
      },
    );
    assert.equal(result.status, 0, result.stderr);

    const resultFiles = readdirSync(join(cwd, 'results'));
    assert.equal(resultFiles.length, 1);
    const header = JSON.parse(
      readFileSync(join(cwd, 'results', resultFiles[0]), 'utf8').split('\n', 1)[0],
    ) as RunMetadataRow;
    assert.equal(header.runId, 'producer-contract-test');
    assert.deepEqual(header.selectedHarnesses, ['browserless-agent']);
    assert.equal(header.browserlessWsEndpoint, 'wss://production-ams.browserless.io');
    assert.deepEqual(header.taskShard, {
      index: 1,
      count: 2,
      selectedTaskIds: selectedTasks.map((candidate) => candidate.id),
    });
    assert.deepEqual(header.tasks, [selectedTasks[1]]);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('merge-and-publish Track 2 publishes only from the matching clean checkout', () => {
  const sourceBenchmark = fileURLToPath(new URL('..', import.meta.url));
  const tsx = join(sourceBenchmark, '..', 'node_modules', '.bin', 'tsx');
  const sourceNodeModules = join(sourceBenchmark, '..', 'node_modules');

  for (const state of ['clean', 'mismatched', 'dirty'] as const) {
    const root = mkdtempSync(join(tmpdir(), `browser-benchmark-merge-${state}-`));
    const repo = join(root, 'repo');
    const artifacts = join(root, 'artifacts');
    try {
      mkdirSync(repo);
      mkdirSync(artifacts);
      mkdirSync(join(repo, 'official_results'));
      mkdirSync(join(repo, 'benchmark', 'harnesses'), { recursive: true });
      mkdirSync(join(repo, 'shared'));
      for (const source of [
        'manifest.ts',
        'merge-and-publish-track2.ts',
        'publish-results.ts',
        'region.ts',
        'results.ts',
        'git-provenance.ts',
        'publication-provenance.ts',
        'track2-merge.ts',
      ]) {
        copyFileSync(join(sourceBenchmark, source), join(repo, 'benchmark', source));
      }
      copyFileSync(
        join(sourceBenchmark, 'harnesses', 'aggregate.ts'),
        join(repo, 'benchmark', 'harnesses', 'aggregate.ts'),
      );
      copyFileSync(
        join(sourceBenchmark, '..', 'shared', 'results-schema.ts'),
        join(repo, 'shared', 'results-schema.ts'),
      );
      copyFileSync(
        join(sourceBenchmark, '..', 'shared', 'public-redaction.ts'),
        join(repo, 'shared', 'public-redaction.ts'),
      );
      copyFileSync(join(sourceBenchmark, '..', 'shared', 'region-label.ts'), join(repo, 'shared', 'region-label.ts'));
      execFileSync('git', ['init', '-q'], { cwd: repo });
      execFileSync('git', ['config', 'user.name', 'Benchmark Test'], { cwd: repo });
      execFileSync('git', ['config', 'user.email', 'benchmark@example.test'], { cwd: repo });
      execFileSync('git', ['config', 'commit.gpgsign', 'false'], { cwd: repo });
      writeFileSync(join(repo, 'README.md'), 'fixture\n');
      writeFileSync(join(repo, '.gitignore'), 'node_modules\nresults\n');
      writeFileSync(join(repo, 'official_results', '.gitkeep'), '');
      execFileSync('git', ['add', 'README.md', '.gitignore', 'official_results/.gitkeep', 'benchmark', 'shared'], {
        cwd: repo,
      });
      execFileSync('git', ['commit', '-qm', 'fixture'], { cwd: repo });
      symlinkSync(sourceNodeModules, join(repo, 'node_modules'), 'dir');
      const checkoutSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim();
      const producerSha = state === 'mismatched' ? '0000000000000000000000000000000000000000' : checkoutSha;
      if (state === 'dirty') writeFileSync(join(repo, 'dirty.txt'), 'uncommitted\n');

      const candidate = task('t1');
      const path = join(artifacts, 'shard.jsonl');
      writeFileSync(
        path,
        [
          JSON.stringify({
            type: 'run_metadata',
            track: 'track2',
            timestamp: '2026-08-28T00:00:00.000Z',
            gitSha: producerSha,
            gitDirty: false,
            nodeVersion: process.version,
            region: 'us-east',
            browserlessWsEndpoint: 'wss://production-ams.browserless.io',
            runId: 'run-1',
            taskSetSchemaVersion: 17,
            trialsPerTask: 1,
            selectedHarnesses: ['browserless-agent'],
            tasks: [candidate],
            taskShard: { index: 0, count: 1, selectedTaskIds: [candidate.id] },
          }),
          JSON.stringify(trial('browserless-agent', candidate.id, 0, true)),
          '',
        ].join('\n'),
      );

      const result = spawnSync(tsx, [join(repo, 'benchmark', 'merge-and-publish-track2.ts'), path], {
        cwd: repo,
        encoding: 'utf8',
        env: { ...process.env, TSX_TSCONFIG_PATH: undefined },
      });
      if (state === 'clean') {
        assert.equal(result.status, 0, result.stderr);
        const resultFiles = readdirSync(join(repo, 'results'));
        assert.equal(resultFiles.length, 1);
        const published = join(repo, 'official_results', resultFiles[0]);
        const rows = readFileSync(published, 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line) as Record<string, unknown>);
        assert.equal(rows[0].gitSha, checkoutSha);
        assert.equal(rows[0].gitDirty, false);
        assert.equal(rows[0].runId, undefined);
        assert.equal(rows[0].publicRedactionSchemaVersion, 1);
        assert.equal(rows[0].taskSetSchemaVersion, 17);
        assert.equal(rows[0].trialsPerTask, 1);
        assert.deepEqual(rows[0].selectedHarnesses, ['browserless-agent']);
        assert.equal(rows[0].region, 'us-east');
        assert.equal(rows[0].browserlessWsEndpoint, 'wss://production-ams.browserless.io');
        assert.equal(rows[0].mergedFromShardCount, 1);
        assert.deepEqual(rows[0].tasks, [candidate]);
        assert.deepEqual(
          rows.slice(1).map((row) => row.aggregate),
          ['trial', 'task', 'harness', 'shape'],
        );
        assert.ok(existsSync(join(repo, 'official_results', 'manifest.json')));
        assert.ok(existsSync(join(repo, 'official_results', 'latest.json')));
      } else {
        assert.notEqual(result.status, 0, state);
        assert.match(
          result.stderr,
          state === 'dirty' ? /merger checkout must be clean/ : /merger checkout HEAD.*producer/,
        );
        assert.equal(existsSync(join(repo, 'results')), false, `${state}: guard must run before writing results`);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

test('merge-and-publish Track 2 reports physical lines and rejects internal blanks', () => {
  const script = fileURLToPath(new URL('../merge-and-publish-track2.ts', import.meta.url));
  const tsx = join(dirname(script), '..', 'node_modules', '.bin', 'tsx');
  const root = mkdtempSync(join(tmpdir(), 'browser-benchmark-merge-lines-'));
  try {
    const path = join(root, 'shard.jsonl');
    writeFileSync(path, '{}\n\n{}\n');
    const result = spawnSync(tsx, [script, path], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, TSX_TSCONFIG_PATH: undefined },
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /shard\.jsonl:2: unexpected blank line/);
    assert.equal(existsSync(join(root, 'results')), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('mergeTrack2Shards: rejects an empty shard set', () => {
  assert.throws(() => mergeTrack2Shards([]), /at least one Track 2 shard/);
});
