import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadTrackRuns, loadTrack1Releases, preferredTrack1Run } from './loader';
import { buildRegionalSummary } from './aggregate';

const hashes = {
  'us-west': 'b28693d29638f6a779bca5b31de0c3613b9808a859d0908e83db17e46237a8a2',
  'us-east': 'a286af41422c3eb6dd427eefabdb54fb0e31bd062dd6940272369d156cc6464f',
  'eu-west': 'f36c3403257b870bc29f218010f248a8683989ab51be7f50993d7c6f6529a21a',
};

test('October is persisted as one consolidated file per region, with original provenance inside', () => {
  const raw = loadTrackRuns('track1');
  const october = raw.filter((run) => run.meta.timestamp.startsWith('2026-10'));
  assert.equal(october.length, 3);
  assert.deepEqual(october.map((run) => run.meta.region).sort(), ['eu-west', 'us-east', 'us-west']);
  assert.deepEqual(loadTrack1Releases(), raw);
  for (const run of october) {
    assert.equal(run.fileName, `track1-2026-10-${run.meta.region}.jsonl`);
    // Every region also carries Driver's baseline rows, and US West its full-stealth rows, added after the
    // October runs.
    assert.equal(run.rows.length, run.meta.region === 'us-west' ? 1242 : 612);
    assert.equal(new Set(run.rows.map((row) => row.provider)).size, 9);
    assert.ok(run.rows.every((row) => row.region === run.meta.region));
    assert.equal(run.meta.gitSha, null);
    assert.equal(run.meta.gitDirty, null);
    assert.equal(run.meta.consolidatedRelease?.version, 1);
    assert.equal(run.meta.consolidatedRelease?.month, '2026-10');
    assert.equal(run.meta.consolidatedRelease?.sourceFilesLocation, 'private-backup');
    assert.ok(
      run.meta.consolidatedRelease?.sourceFiles.every((file) => !raw.some((entry) => entry.fileName === file.filename)),
    );
    assert.ok(!run.meta.targetedRecoveryReview?.explanation.includes('remain downloadable'));
    assert.equal(run.meta.consolidatedRelease?.sourceFiles.length, run.meta.region === 'us-west' ? 10 : 4);
    assert.ok(run.meta.measurementSources?.some((source) => source.gitDirty === true && source.reviewedSnapshotOnly));
    assert.ok(run.meta.measurementSources?.some((source) => source.gitDirty === false));
    const content = readFileSync(join('official_results', run.fileName), 'utf8');
    assert.equal(createHash('sha256').update(content).digest('hex'), hashes[run.meta.region as keyof typeof hashes]);
    const rows = run.rows.map((row) => JSON.stringify(row)).join('\n') + '\n';
    assert.equal(createHash('sha256').update(rows).digest('hex'), run.meta.consolidatedRelease?.rowsSha256);
  }
  const latest = JSON.parse(readFileSync('official_results/latest.json', 'utf8'));
  assert.equal(latest.track1, 'track1-2026-10-us-west.jsonl');
  assert.equal(preferredTrack1Run(raw)?.fileName, latest.track1);
  assert.equal(preferredTrack1Run(raw)?.meta.timestamp, '2026-10-20T21:42:08.284Z');
  assert.equal(raw[0]?.meta.timestamp, '2026-10-21T00:58:33.225Z');
});

test('consolidated October preserves all selected cells, failures, regional baselines and other providers', () => {
  const releases = loadTrack1Releases();
  const west = releases.find((run) => run.fileName === 'track1-2026-10-us-west.jsonl')!;
  const bl = west.rows.filter((row) => row.provider === 'browserless' && row.targetSet === 'protected');
  assert.equal(bl.length, 70);
  assert.equal(bl.filter((row) => row.target === 'canadagoose-product' && row.blockedRate === 1).length, 2);
  assert.equal(bl.filter((row) => row.target === 'crawlora-a1976cd6d2069fc7' && row.blockedRate === 1).length, 2);
  assert.ok(bl.some((row) => row.target === 'ticketmaster-event' && row.concurrency === 5 && row.bypassRate === 0.8));
  assert.equal(west.meta.measurementSources?.length, 10);
  for (const run of releases.filter((run) => run.meta.timestamp.startsWith('2026-10'))) {
    const summary = buildRegionalSummary(run, releases);
    assert.equal(summary.providers.length, 9);
    assert.deepEqual(summary.targetCounts, { baseline: 34, protected: 35 });
    assert.ok(
      summary.rows.filter((row) => row.targetSet === 'baseline').every((row) => row.runnerRegion === run.meta.region),
    );
    const cell = summary.cells.find(
      (cell) =>
        cell.provider === 'browserless' &&
        cell.targetSet === 'protected' &&
        cell.concurrency === 1 &&
        cell.antibot === null,
    )!;
    assert.ok(Math.abs(cell.bypassRate.value! - 295 / 315) < 1e-10);
    assert.ok(summary.meta.targetedRecoveryReview!.latestMeasurementAt >= run.meta.timestamp);
  }
});

test('Anchor recovery replaces the complete approved matrix without altering non-Anchor rows', () => {
  const expectedNonAnchor = {
    'us-west': '76c635b5a534818fa82ddf931ea125bf7dd21328b13f1232bb52719528c3b443',
    'us-east': 'bffc974502679205bf74b370b94a53d7390d81de5b6aa23e895cb1dd009d0a39',
    'eu-west': '33dcf86f76eef7ff3ead3d16b23aa53a14fa91996587537486d92c2fd1460ab8',
  };
  const runs = loadTrack1Releases().filter((run) => run.meta.consolidatedRelease);
  for (const run of runs) {
    const review = run.meta.anchorRerunReview!;
    assert.equal(review.id, 'october-anchor-39502235016');
    assert.equal(review.sourceSha, '74b8b33cc132f0caf4ba8f4ae6d487362aee4589');
    assert.equal(review.snapshotHash, '3b28b3df4553507a44b74eafbacc8e8ab9c0ca36a970b437db967596c758b1e8');
    // Driver's later additions are outside the Anchor review's frozen scope.
    const others = run.rows.filter((row) => row.provider !== 'anchorbrowser' && row.provider !== 'driver');
    const hash = createHash('sha256')
      .update(others.map((row) => JSON.stringify(row)).join('\n') + '\n')
      .digest('hex');
    assert.equal(hash, expectedNonAnchor[run.meta.region as keyof typeof expectedNonAnchor]);
    assert.equal(hash, review.nonAnchorRowsSha256);
    const anchor = run.rows.filter((row) => row.provider === 'anchorbrowser');
    assert.equal(anchor.length, run.meta.region === 'us-west' ? 138 : 68);
    const sources = run.meta.measurementSources!.filter((source) => source.providers.includes('anchorbrowser'));
    assert.equal(sources.length, 1);
    assert.deepEqual(sources[0].providers, ['anchorbrowser']);
    assert.equal(sources[0].gitSha, review.sourceSha);
    assert.equal(sources[0].gitDirty, false);
    assert.equal(sources[0].timestamp, run.meta.timestamp);
    assert.equal(sources[0].targetIds?.length, run.meta.region === 'us-west' ? 69 : 34);
    assert.deepEqual(
      review.correctedAssertionTargetIds,
      run.meta.region === 'us-west' ? ['crawlora-bd5f1035551ca84b'] : [],
    );
  }
  const west = runs.find((run) => run.meta.region === 'us-west')!;
  const summary = buildRegionalSummary(west, runs);
  for (const [concurrency, numerator, denominator] of [
    [1, 255, 315],
    [5, 143, 175],
  ]) {
    const cell = summary.cells.find(
      (cell) =>
        cell.provider === 'anchorbrowser' &&
        cell.targetSet === 'protected' &&
        cell.concurrency === concurrency &&
        cell.antibot === null,
    )!;
    assert.ok(Math.abs(cell.bypassRate.value! - numerator / denominator) < 1e-10);
    assert.equal(cell.status, 'benchmarked');
  }
  assert.ok(west.rows.some((row) => row.provider === 'anchorbrowser' && row.blockedRate > 0));
  assert.ok(west.rows.some((row) => row.provider === 'anchorbrowser' && row.failureRate > 0));
});

test("Driver's regional baselines and US West full-stealth tier are added without altering any other provider's rows", () => {
  const runs = loadTrack1Releases().filter((run) => run.meta.timestamp.startsWith('2026-10'));
  for (const run of runs) {
    const driver = run.rows.filter((row) => row.provider === 'driver');
    if (run.meta.region !== 'us-west') {
      const region = run.meta.region as 'us-east' | 'eu-west';
      // Baseline only outside US West, from a droplet in the runner's region. Driver picks machines by country,
      // so US East uses `us` and EU West `nl`.
      const country = { 'us-east': 'us', 'eu-west': 'nl' }[region];
      assert.equal(driver.length, 68);
      assert.ok(driver.every((row) => row.stealthTier === 'none' && row.targetSet === 'baseline'));
      assert.ok(driver.every((row) => row.providerRegion === country));
      assert.equal(run.meta.providerRegions?.driver, country);
      const others = run.rows.filter((row) => row.provider !== 'driver');
      const hash = createHash('sha256')
        .update(others.map((row) => JSON.stringify(row)).join('\n') + '\n')
        .digest('hex');
      // rowsSha256 of each release before Driver was added.
      assert.equal(
        hash,
        {
          'us-east': 'ba71660d789e60a935d2857aa8e752a367b255b78280b77b562e57d8da84f8c3',
          'eu-west': '434132a29110ac0eaff20b033406188f4ff2997999cac714511fa69092a9ea32',
        }[region],
      );
      const sources = run.meta.measurementSources!.filter((source) => source.providers.includes('driver'));
      assert.equal(sources.length, 1);
      assert.equal(sources[0].gitDirty, false);
      assert.equal(sources[0].gitSha?.slice(0, 7), { 'us-east': 'e39b4e9', 'eu-west': '5d929ad' }[region]);
      assert.equal(sources[0].targetIds?.length, 34);
      // Published as measured: from NL, Driver's network could not reach three US government sites.
      const allFailed = driver.filter((row) => row.allFailed).map((row) => `${row.target}@${row.concurrency}`);
      assert.deepEqual(
        allFailed.sort(),
        region === 'eu-west'
          ? [
              'ietf-rfc2616@5',
              'loc-gov-home@1',
              'loc-gov-home@5',
              'nasa-history@1',
              'nasa-history@5',
              'usa-gov-home@1',
              'usa-gov-home@5',
            ]
          : [],
      );
      assert.ok(sources[0].timestamp > run.meta.timestamp);
      continue;
    }
    assert.equal(driver.length, 138);
    const baseline = driver.filter((row) => row.stealthTier === 'none' && row.targetSet === 'baseline');
    const full = driver.filter((row) => row.stealthTier === 'full' && row.targetSet === 'protected');
    assert.equal(baseline.length, 68);
    assert.equal(full.length, 70);
    assert.equal(new Set(full.map((row) => `${row.target}|${row.concurrency}`)).size, 70);
    const others = run.rows.filter((row) => row.provider !== 'driver');
    const hash = createHash('sha256')
      .update(others.map((row) => JSON.stringify(row)).join('\n') + '\n')
      .digest('hex');
    // rowsSha256 of the US West release before Driver was added.
    assert.equal(hash, 'c939c321047c647f8dc97c83f29f4319814f8734ed9beb2f5c9c6237a6895bdb');
    const sources = run.meta.measurementSources!.filter((source) => source.providers.includes('driver'));
    assert.equal(sources.length, 4);
    assert.ok(sources.every((source) => source.providers.length === 1 && source.providers[0] === 'driver'));
    assert.ok(sources.every((source) => source.gitDirty === false));
    assert.deepEqual(
      sources.map((source) => source.targetIds?.length),
      [34, 4, 31, 1],
    );
    // The release keeps its October timestamp so it stays in October; Driver's own run time is in its source.
    assert.equal(run.meta.timestamp, '2026-10-20T21:42:08.284Z');
    assert.ok(sources[0].timestamp > run.meta.timestamp);
  }
});

test('September publications are unchanged and remain selectable alongside October', () => {
  const raw = loadTrackRuns('track1');
  assert.equal(raw.length, 6);
  const september = raw.filter((run) => run.meta.timestamp.startsWith('2026-09'));
  assert.equal(september.length, 3);
  for (const run of september) {
    const west = run.meta.region === 'us-west';
    assert.equal(run.meta.gitDirty, false);
    assert.equal(run.meta.measurementSources, undefined);
    assert.equal(run.meta.targetSnapshot, undefined);
    assert.equal(
      run.meta.gitSha,
      west ? '079845fa0a0beb4cb131f117f1b2647d14e9afff' : 'dbccb2ed40f33615813d043f5245175c4d56e6f8',
    );
    assert.equal(run.rows.length, west ? 1168 : 544);
  }
  assert.deepEqual([...new Set(raw.map((run) => run.meta.timestamp.slice(0, 7)))], ['2026-10', '2026-09']);
});

test('manifest validates every persisted file and rejects modified consolidated content', () => {
  const manifest = JSON.parse(readFileSync('official_results/manifest.json', 'utf8'));
  for (const entry of manifest) {
    const content = readFileSync(join('official_results', entry.filename), 'utf8');
    assert.equal(createHash('sha256').update(content).digest('hex'), entry.sha256);
    const metadata = JSON.parse(content.split('\n')[0]);
    assert.equal(metadata.gitSha, entry.gitSha);
    assert.equal(metadata.timestamp, entry.timestamp);
  }
  const dir = mkdtempSync(join(tmpdir(), 'consolidated-result-'));
  try {
    const entry = manifest.find((entry: { filename: string }) => entry.filename === 'track1-2026-10-us-west.jsonl');
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify([entry]));
    writeFileSync(join(dir, entry.filename), readFileSync(join('official_results', entry.filename), 'utf8') + '\n');
    assert.throws(() => loadTrackRuns('track1', dir), /SHA-256/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
