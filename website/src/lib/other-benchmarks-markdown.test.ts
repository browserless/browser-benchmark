import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { loadOtherBenchmarks, shortName, type OtherBenchmark } from './other-benchmarks';
import {
  buildListingMarkdown,
  buildOtherBenchmarksMarkdown,
  escapeMarkdownCell,
  listingMarkdownDocuments,
  listingMarkdownPath,
  OTHER_BENCHMARKS_MARKDOWN_PATH,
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

describe('other benchmarks copy page dropdown', () => {
  it('uses the full-page markdown and the standard Copy page menu', () => {
    const page = fs.readFileSync(path.join(import.meta.dirname, '../app/other-benchmarks/page.tsx'), 'utf8');
    const button = fs.readFileSync(path.join(import.meta.dirname, '../components/Sections.tsx'), 'utf8');
    const listings = loadOtherBenchmarks();
    const markdown = buildOtherBenchmarksMarkdown(listings);

    assert.match(page, /const markdown = buildOtherBenchmarksMarkdown\(benchmarks\);/);
    assert.match(
      page,
      /<CopyPageMarkdownButton markdown=\{markdown\} markdownHref=\{OTHER_BENCHMARKS_MARKDOWN_PATH\} \/>/,
    );
    assert.equal(page.includes('extraItems'), false);
    assert.equal(page.includes('listingMarkdownPath'), false);
    for (const bench of listings) {
      assert.equal(page.includes(`${shortName(bench)} markdown`), false);
    }

    assert.match(button, /Copy markdown/);
    assert.match(button, /View markdown ↗/);
    assert.match(button, /Open in Claude/);
    assert.match(button, /Open in ChatGPT/);
    assert.match(button, /Open in Perplexity/);
    assert.equal(button.includes('extraItems'), false);

    assert.equal(OTHER_BENCHMARKS_MARKDOWN_PATH, '/other-benchmarks.md');
    assert.ok(markdown.startsWith('# Other browser benchmarks'));
    assert.ok(markdown.indexOf('## Caveats') < markdown.indexOf('## Results'));
    for (const bench of listings) {
      assert.match(markdown, new RegExp(`## ${bench.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
    }
  });
});
