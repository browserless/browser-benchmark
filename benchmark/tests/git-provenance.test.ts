import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { resolveGitDirty } from '../git-provenance.js';
import { reviewedPublicationMetadata } from '../publication-provenance.js';
import { track1MetadataFixture } from '../../shared/test-fixtures.js';

test('dirty provenance ignores generated publications/snapshot, but catches source, config and untracked inputs', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'benchmark-git-provenance-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe' });
  try {
    assert.equal(resolveGitDirty(cwd), null);
    git('init');
    writeFileSync(join(cwd, 'source.ts'), 'export const n = 1;');
    writeFileSync(join(cwd, 'package-lock.json'), '{}');
    mkdirSync(join(cwd, 'official_results'));
    writeFileSync(join(cwd, 'official_results', 'manifest.json'), '[]');
    git('add', '.');
    git(
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.test',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-m',
      'fixture',
    );
    assert.equal(resolveGitDirty(cwd), false);
    mkdirSync(join(cwd, 'monthly-target-snapshot'));
    writeFileSync(join(cwd, 'monthly-target-snapshot', 'monthly-snapshot.json'), '{}');
    writeFileSync(join(cwd, 'official_results', 'manifest.json'), '[{}]');
    writeFileSync(join(cwd, 'official_results', 'new.jsonl'), '{}');
    assert.equal(resolveGitDirty(cwd), false);
    writeFileSync(join(cwd, 'monthly-target-snapshot', 'unexpected.ts'), 'code');
    assert.equal(resolveGitDirty(cwd), true);
    rmSync(join(cwd, 'monthly-target-snapshot', 'unexpected.ts'));
    writeFileSync(join(cwd, 'untracked.ts'), 'code');
    assert.equal(resolveGitDirty(cwd), true);
    rmSync(join(cwd, 'untracked.ts'));
    writeFileSync(join(cwd, 'source.ts'), 'export const n = 2;');
    assert.equal(resolveGitDirty(cwd), true);
    git('add', 'source.ts');
    assert.equal(resolveGitDirty(cwd), true);
    writeFileSync(join(cwd, 'source.ts'), 'export const n = 1;');
    git('add', 'source.ts');
    assert.equal(resolveGitDirty(cwd), false);
    writeFileSync(join(cwd, 'package-lock.json'), '{"changed":true}');
    assert.equal(resolveGitDirty(cwd), true);
    writeFileSync(join(cwd, 'package-lock.json'), '{}');
    rmSync(join(cwd, 'source.ts'));
    assert.equal(resolveGitDirty(cwd), true);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('publication rejects arbitrary dirty/unknown runs, even when a review is asserted by the caller', () => {
  for (const gitDirty of [true, null]) {
    assert.throws(
      () =>
        reviewedPublicationMetadata({
          ...track1MetadataFixture(),
          gitDirty,
          gitSha: '1a856b40b44551d4c955e3e36d3b9d7b6168c7f4',
          provenanceReview: {
            id: 'october-38648250398-snapshot-only',
            codeDirty: false,
            rawSha256: '2a917b86e6ab1fa8ff5b20d43277466a1ee74ba3bbea26cd9841ac5561828919',
            explanation: 'Caller claims an exception, but bytes do not match.',
          },
        }),
      /clean source provenance/,
    );
  }
  const clean = track1MetadataFixture();
  assert.equal(reviewedPublicationMetadata(clean), clean);
});

test('clean publications cannot carry a caller-supplied provenance review', () => {
  const clean = track1MetadataFixture();
  const withClaim = {
    ...clean,
    provenanceReview: {
      id: 'october-38648250398-snapshot-only' as const,
      codeDirty: false as const,
      rawSha256: '2a917b86e6ab1fa8ff5b20d43277466a1ee74ba3bbea26cd9841ac5561828919',
      explanation: 'An unverified caller claim.',
    },
  };
  assert.throws(() => reviewedPublicationMetadata(withClaim), /Caller-supplied provenanceReview/);
  assert.equal(reviewedPublicationMetadata(clean), clean);
  assert.equal(withClaim.provenanceReview.explanation, 'An unverified caller claim.');
});
