import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadOtherBenchmarks, type OtherBenchmark } from './other-benchmarks';
import {
  buildListingMarkdown,
  buildOtherBenchmarksMarkdown,
  escapeMarkdownCell,
  listingMarkdownDocuments,
  listingMarkdownPath,
} from './other-benchmarks-markdown';

function bench(overrides: Partial<OtherBenchmark> = {}): OtherBenchmark {
  return {
    schema_version: 1,
    slug: 'example',
    display_order: 1,
    name: 'Example Bench',
    publisher: 'Example Co',
    published_url: 'https://example.com/post',
    harness_url: null,
    harness_commit: null,
    rerun_url: null,
    summary: 'Measures something.',
    measures: 'Something specific.',
    method: ['Ran it once.'],
    runs: [{ label: 'Published', date: '2026-11-30', region: null, detail: 'Once' }],
    columns: [{ key: 'score', label: 'Score', format: 'text' }],
    sort: [{ key: 'score', direction: 'desc' }],
    rows: [{ label: 'A|B', measured_by: 'Example Co', values: { score: '1\\2' } }],
    caveats: ['Read this first.'],
    ...overrides,
  };
}

describe('escapeMarkdownCell', () => {
  it('escapes pipes and backslashes', () => {
    assert.equal(escapeMarkdownCell('a|b'), 'a\\|b');
    assert.equal(escapeMarkdownCell('a\\b'), 'a\\\\b');
    assert.equal(escapeMarkdownCell('a\\|b'), 'a\\\\\\|b');
  });
});

describe('buildListingMarkdown', () => {
  it('places caveats before the results table and escapes cells', () => {
    const md = buildListingMarkdown(bench());
    assert.ok(md.indexOf('## Caveats') < md.indexOf('## Results'));
    assert.ok(md.indexOf('Read this first.') < md.indexOf('| Provider | Score |'));
    assert.match(md, /\| A\\\|B \| 1\\\\2 \|/);
    assert.match(md, /Something specific\./);
    assert.match(md, /Ran it once\./);
    assert.match(md, /https:\/\/example.com\/post/);
  });
});

describe('listingMarkdownDocuments', () => {
  it('builds one markdown document per committed listing', () => {
    const listings = loadOtherBenchmarks();
    const docs = listingMarkdownDocuments(listings);
    assert.equal(docs.length, listings.length);
    assert.deepEqual(
      docs.map((doc) => doc.slug),
      listings.map((bench) => bench.slug),
    );
    for (const doc of docs) {
      assert.equal(doc.path, listingMarkdownPath(doc.slug));
      assert.match(doc.markdown, /^# /);
      assert.ok(doc.markdown.indexOf('## Caveats') < doc.markdown.indexOf('## Results'));
    }
  });

  it('links every listing markdown file from the full-page markdown', () => {
    const listings = loadOtherBenchmarks();
    const page = buildOtherBenchmarksMarkdown(listings);
    assert.ok(page.indexOf('## Caveats') < page.indexOf('## Results'));
    for (const bench of listings) {
      assert.match(page, new RegExp(listingMarkdownPath(bench.slug).replaceAll('.', '\\.')));
    }
  });
});
