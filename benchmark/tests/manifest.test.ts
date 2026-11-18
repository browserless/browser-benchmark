// Tests manifest.ts's manifest.json/latest.json maintenance; writes to a temp dir, cleans up after itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readManifest, addToManifestAndWriteLatest } from '../manifest.js';

const SHA256 = 'a'.repeat(64);

function withTempDir(fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'browser-benchmark-manifest-test-'));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('readManifest returns an empty array when manifest.json does not exist yet', () => {
  withTempDir((dir) => {
    assert.deepEqual(readManifest(dir), []);
  });
});

test('addToManifestAndWriteLatest writes both manifest.json and latest.json for a first entry', () => {
  withTempDir((dir) => {
    addToManifestAndWriteLatest(
      {
        track: 'track1',
        filename: 'track1-2026-01-01T00-00-00-000Z.jsonl',
        timestamp: '2026-01-01T00:00:00.000Z',
        gitSha: 'abc123',
        sha256: SHA256,
      },
      dir,
    );
    const manifest = readManifest(dir);
    assert.equal(manifest.length, 1);
    const latest = JSON.parse(readFileSync(join(dir, 'latest.json'), 'utf8'));
    assert.equal(latest.track1, 'track1-2026-01-01T00-00-00-000Z.jsonl');
    assert.equal(latest.track2, null);
  });
});

test('addToManifestAndWriteLatest keeps track1 and track2 latest pointers independent', () => {
  withTempDir((dir) => {
    addToManifestAndWriteLatest(
      {
        track: 'track1',
        filename: 't1-old.jsonl',
        timestamp: '2026-01-01T00:00:00.000Z',
        gitSha: null,
        sha256: SHA256,
      },
      dir,
    );
    addToManifestAndWriteLatest(
      {
        track: 'track2',
        filename: 't2-a.jsonl',
        timestamp: '2026-01-02T00:00:00.000Z',
        gitSha: null,
        sha256: SHA256,
      },
      dir,
    );
    const latest = JSON.parse(readFileSync(join(dir, 'latest.json'), 'utf8'));
    assert.equal(latest.track1, 't1-old.jsonl');
    assert.equal(latest.track2, 't2-a.jsonl');
  });
});

test('addToManifestAndWriteLatest recomputes latest from the whole manifest, not just the newest push', () => {
  // Publishing an older, backfilled run after a newer one already exists must not clobber the newest pointer.
  withTempDir((dir) => {
    addToManifestAndWriteLatest(
      {
        track: 'track1',
        filename: 'newer.jsonl',
        timestamp: '2026-01-05T00:00:00.000Z',
        gitSha: null,
        sha256: SHA256,
      },
      dir,
    );
    addToManifestAndWriteLatest(
      {
        track: 'track1',
        filename: 'older-backfill.jsonl',
        timestamp: '2026-01-01T00:00:00.000Z',
        gitSha: null,
        sha256: SHA256,
      },
      dir,
    );
    const latest = JSON.parse(readFileSync(join(dir, 'latest.json'), 'utf8'));
    assert.equal(latest.track1, 'newer.jsonl');
  });
});

test('addToManifestAndWriteLatest sorts manifest.json newest-first', () => {
  withTempDir((dir) => {
    addToManifestAndWriteLatest(
      {
        track: 'track1',
        filename: 'a.jsonl',
        timestamp: '2026-01-01T00:00:00.000Z',
        gitSha: null,
        sha256: SHA256,
      },
      dir,
    );
    addToManifestAndWriteLatest(
      {
        track: 'track1',
        filename: 'b.jsonl',
        timestamp: '2026-01-03T00:00:00.000Z',
        gitSha: null,
        sha256: SHA256,
      },
      dir,
    );
    addToManifestAndWriteLatest(
      {
        track: 'track1',
        filename: 'c.jsonl',
        timestamp: '2026-01-02T00:00:00.000Z',
        gitSha: null,
        sha256: SHA256,
      },
      dir,
    );
    const manifest = readManifest(dir);
    assert.deepEqual(
      manifest.map((e) => e.filename),
      ['b.jsonl', 'c.jsonl', 'a.jsonl'],
    );
  });
});

test('publication ordering compares instants rather than timestamp text', () => {
  withTempDir((dir) => {
    addToManifestAndWriteLatest(
      {
        track: 'track1',
        filename: 'newer.jsonl',
        timestamp: '2026-01-01T23:00:00.000Z',
        gitSha: null,
        sha256: SHA256,
      },
      dir,
    );
    addToManifestAndWriteLatest(
      {
        track: 'track1',
        filename: 'older.jsonl',
        timestamp: '2026-01-02T00:00:00.000+02:00',
        gitSha: null,
        sha256: SHA256,
      },
      dir,
    );
    assert.equal(JSON.parse(readFileSync(join(dir, 'latest.json'), 'utf8')).track1, 'newer.jsonl');
    assert.deepEqual(
      readManifest(dir).map((entry) => entry.filename),
      ['newer.jsonl', 'older.jsonl'],
    );
  });
});
