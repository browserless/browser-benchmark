import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { materializeCorpus, readDecisions, readEntries, readValidationEvents } from '../../corpus/io.js';

test('corpus CLIs execute from encoded paths and reject invalid filters without replacing reports', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'corpus é # '));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await cp('benchmark/corpus', join(dir, 'corpus'), { recursive: true });
  await symlink(resolve('node_modules'), join(dir, 'node_modules'), 'dir');
  await writeFile(join(dir, 'package.json'), '{"type":"module"}');
  const corpus = join(dir, 'empty.ndjson');
  const output = join(dir, 'events.ndjson');
  await writeFile(corpus, '');
  await writeFile(output, '');

  for (const [script, args, diagnostic] of [
    ['import-crawlora', [], /--crawlora must point/],
    ['sample-monthly', [], /--month is required/],
    ...['abc', '0', '-1', '1.5'].map(
      (limit) => ['validate-corpus', [`--limit=${limit}`], /limit must be a positive integer/] as const,
    ),
    ['validate-corpus', ['--status=unknown'], /candidate|eligible|quarantined/],
    ['validate-corpus', ['--status=candidate', '--limit=1'], /no corpus entries matched/],
    ['validate-corpus', ['--snapshot=benchmark/corpus/snapshots/2026-10.json'], /snapshot targets missing from corpus/],
    ['preflight', [], /--month is required/],
    ['preflight', ['--month=2026-10'], /snapshot already exists/],
  ] as const) {
    const result = spawnSync(
      process.execPath,
      [
        '--import',
        'tsx',
        join(dir, 'corpus', `${script}.ts`),
        ...args,
        ...(script === 'validate-corpus'
          ? ['--corpus', corpus, '--events', output, '--taxonomy', join(dir, 'corpus', 'taxonomy.json')]
          : []),
      ],
      { encoding: 'utf8' },
    );
    assert.equal(result.status, 1, `${script}: ${result.stderr}`);
    assert.match(result.stderr, diagnostic);
    assert.equal(await readFile(output, 'utf8'), '');
  }

  // A corpus entry whose URL moved since the snapshot must not be validated in the snapshot's name.
  const snapshotPath = join(dir, 'corpus', 'snapshots', '2026-10.json');
  const [movedId] = (JSON.parse(await readFile(snapshotPath, 'utf8')) as { targets: { id: string }[] }).targets.map(
    ({ id }) => id,
  );
  const movedCorpus = join(dir, 'moved.ndjson');
  await writeFile(
    movedCorpus,
    (await readFile(join(dir, 'corpus', 'generated', 'stealth-urls.ndjson'), 'utf8'))
      .split('\n')
      .map((line) => {
        if (!line) return line;
        const row = JSON.parse(line) as { id: string; url: string };
        return row.id === movedId ? JSON.stringify({ ...row, url: `${row.url}moved` }) : line;
      })
      .join('\n'),
  );
  const moved = spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      join(dir, 'corpus', 'validate-corpus.ts'),
      '--snapshot',
      snapshotPath,
      '--corpus',
      movedCorpus,
      '--events',
      output,
      '--taxonomy',
      join(dir, 'corpus', 'taxonomy.json'),
    ],
    { encoding: 'utf8' },
  );
  assert.equal(moved.status, 1, moved.stderr);
  assert.match(moved.stderr, new RegExp(`corpus entries changed since the snapshot: .*${movedId}`));
  assert.equal(await readFile(output, 'utf8'), '');

  const copiedEntries = join(dir, 'corpus', 'data', 'entries.ndjson');
  const copiedDecisions = join(dir, 'corpus', 'state', 'decisions.ndjson');
  const copiedEvents = join(dir, 'corpus', 'validation', 'events.ndjson');
  const copiedTaxonomy = join(dir, 'corpus', 'taxonomy.json');
  const [entries, decisions, validations] = await Promise.all([
    readEntries(copiedEntries),
    readDecisions(copiedDecisions),
    readValidationEvents(copiedEvents),
  ]);
  const eligible = materializeCorpus(entries, decisions, validations).find(({ status }) => status === 'eligible')!;
  const manage = (args: string[]) =>
    spawnSync(
      process.execPath,
      [
        '--import',
        'tsx',
        join(dir, 'corpus', 'manage-corpus.ts'),
        ...args,
        '--entries',
        copiedEntries,
        '--decisions',
        copiedDecisions,
        '--events',
        copiedEvents,
        '--taxonomy',
        copiedTaxonomy,
      ],
      { encoding: 'utf8' },
    );

  const invalidSource = manage([
    'update',
    '--id',
    eligible.id,
    '--actor',
    'test-reviewer',
    '--assertion',
    'replacement assertion',
    '--assertion-source',
    'title',
  ]);
  assert.equal(invalidSource.status, 1);
  assert.match(invalidSource.stderr, /curated|document-title|heading|structured-data/);

  const changedUrl = 'https://revalidation-changed.example/new-path';
  const update = manage([
    'update',
    '--id',
    eligible.id,
    '--actor',
    'test-reviewer',
    '--url',
    changedUrl,
    '--at',
    '2026-10-09T00:00:00.000Z',
  ]);
  assert.equal(update.status, 0, update.stderr);
  const [updatedEntries, updatedDecisions, updatedValidations] = await Promise.all([
    readEntries(copiedEntries),
    readDecisions(copiedDecisions),
    readValidationEvents(copiedEvents),
  ]);
  const updated = materializeCorpus(updatedEntries, updatedDecisions, updatedValidations).find(
    ({ id }) => id === eligible.id,
  )!;
  assert.equal(updated.url, changedUrl);
  assert.equal(updated.status, 'candidate');
});
