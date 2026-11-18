import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  parsePersistedRun,
  type Track1Metadata,
  type Track1Row,
  type Track2Metadata,
  type Track2Row,
} from './results-schema.js';
import { PUBLIC_REDACTION_SCHEMA_VERSION, redactSensitiveText, sanitizeRunForPublication } from './public-redaction.js';
import { track1MetadataFixture, track1RowFixture } from './test-fixtures.js';

test('redaction removes standalone auth assignments without matching unrelated words', () => {
  assert.equal(
    redactSensitiveText('auth=example-secret; AUTH : another-secret, author=public'),
    'auth=[REDACTED]; AUTH : [REDACTED], author=public',
  );
});

test('publication redacts standalone auth in sample, mixed-success and first-batch diagnostics', () => {
  const row = track1RowFixture();
  row.sampleErrorMessage = 'auth=sample-secret';
  row.diagnosticErrors = [{ kind: 'failed', count: 1, errorMessage: 'AUTH: mixed-secret' }];
  row.firstBatch.iterations[0].errorMessage = 'auth = first-batch-secret';
  const content = sanitizeRunForPublication(track1MetadataFixture(), [row]);
  const [publicRow] = parsePersistedRun('auth-redaction.jsonl', content).rows as Track1Row[];
  assert.equal(publicRow.sampleErrorMessage, 'auth=[REDACTED]');
  assert.equal(publicRow.diagnosticErrors?.[0].errorMessage, 'AUTH: [REDACTED]');
  assert.equal(publicRow.firstBatch.iterations[0].errorMessage, 'auth = [REDACTED]');
  assert.doesNotMatch(content, /sample-secret|mixed-secret|first-batch-secret/);
});

test('publication redacts Track 1 URLs and diagnostic strings', () => {
  const metadata = {
    ...track1MetadataFixture(),
    browserlessWsEndpoint: 'wss://user:password@example.com?token=top-secret',
    targetSetOverride: { internal: true },
  } as Track1Metadata;
  const row = {
    ...track1RowFixture(),
    url: 'https://example.com/path?api_key=top-secret&public=yes#private',
    sampleErrorMessage: 'Authorization: Bearer top-secret contact operator@example.com',
    diagnosticErrors: [{ kind: 'failed', count: 2, errorMessage: 'token=top-secret contact operator@example.com' }],
  } as Track1Row;

  const publicContent = sanitizeRunForPublication(metadata, [row]);
  const parsed = parsePersistedRun('public.jsonl', publicContent);
  assert.equal(parsed.metadata.publicRedactionSchemaVersion, PUBLIC_REDACTION_SCHEMA_VERSION);
  assert.equal(parsed.metadata.browserlessWsEndpoint, 'wss://example.com?token=%5BREDACTED%5D');
  assert.equal((parsed.metadata as Track1Metadata).targetSetOverride, null);
  const [publicRow] = parsed.rows as Track1Row[];
  assert.equal(publicRow.url, 'https://example.com/path?api_key=%5BREDACTED%5D&public=yes');
  assert.equal(publicRow.sampleErrorMessage, 'Authorization: [REDACTED] contact [REDACTED_EMAIL]');
  assert.deepEqual(publicRow.diagnosticErrors, [
    { kind: 'failed', count: 2, errorMessage: 'token=[REDACTED] contact [REDACTED_EMAIL]' },
  ]);
  assert.doesNotMatch(publicContent, /top-secret|operator@example\.com|"internal":true/);
});

test('publication drops Track 2 provider identifiers, recordings, and arbitrary output', () => {
  const metadata: Track2Metadata = {
    type: 'run_metadata',
    track: 'track2',
    timestamp: '2026-10-14T12:00:00.000Z',
    gitSha: 'abc',
    gitDirty: false,
    nodeVersion: 'v24.0.0',
    region: 'us-west',
    taskSetSchemaVersion: 1,
    trialsPerTask: 1,
    selectedHarnesses: ['example'],
    runId: 'private-run-id',
    tasks: [
      {
        id: 'task-1',
        description: 'Read a page',
        startingUrl: 'https://example.com/?session=private-session',
        groundTruth: 'Example Domain',
        shape: 'read',
      },
    ],
  };
  const row: Track2Row = {
    aggregate: 'trial',
    harness: 'example',
    category: 'autonomous-hosted',
    task: 'task-1',
    trial: 0,
    success: false,
    executionTimeS: 1,
    errorType: 'agent-error',
    errorMessage: 'token=private-token',
    judgeError: 'contact judge@example.com',
    providerRunId: 'provider-run-id',
    sessionRecordingUrl: 'https://recordings.example.com/private',
    finalUrl: 'https://example.com/result?authorization=private-auth',
    output: 'arbitrary private output',
  };

  const publicContent = sanitizeRunForPublication(metadata, [row]);
  const parsed = parsePersistedRun('public.jsonl', publicContent);
  assert.equal(parsed.metadata.publicRedactionSchemaVersion, PUBLIC_REDACTION_SCHEMA_VERSION);
  assert.equal('runId' in parsed.metadata, false);
  assert.equal((parsed.metadata as Track2Metadata).tasks[0].startingUrl, 'https://example.com/?session=%5BREDACTED%5D');
  const [publicRow] = parsed.rows as Track2Row[];
  assert.equal(publicRow.aggregate, 'trial');
  if (publicRow.aggregate !== 'trial') assert.fail('expected trial row');
  assert.equal(publicRow.providerRunId, undefined);
  assert.equal(publicRow.sessionRecordingUrl, undefined);
  assert.equal(publicRow.output, undefined);
  assert.equal(publicRow.errorMessage, 'token=[REDACTED]');
  assert.equal(publicRow.judgeError, 'contact [REDACTED_EMAIL]');
  assert.equal(publicRow.finalUrl, 'https://example.com/result?authorization=%5BREDACTED%5D');
  assert.doesNotMatch(publicContent, /private-token|judge@example\.com|provider-run-id|arbitrary private output/);
});
