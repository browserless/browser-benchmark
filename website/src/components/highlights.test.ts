import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { track1MetadataFixture, track1RowFixture } from '../../../shared/test-fixtures';
import { buildSummary } from '../lib/aggregate';
import { Highlights } from './Highlights';

const router = {
  back: () => {},
  forward: () => {},
  refresh: () => {},
  push: () => {},
  replace: () => {},
  prefetch: () => {},
  bfcacheId: 'fixture',
};

function renderHighlights(summary: ReturnType<typeof buildSummary>) {
  return renderToStaticMarkup(
    createElement(AppRouterContext.Provider, { value: router }, createElement(Highlights, { summary })),
  );
}

function row(
  provider: string,
  timings: { fullRoundTripMs: number; navigationMs: number | null; sessionReadyMs?: number | null },
  extra: Parameters<typeof track1RowFixture>[0] = {},
) {
  return track1RowFixture({
    provider,
    firstBatch: {
      isIsolatedColdStart: true,
      iterations: [
        {
          sessionReadyMs: timings.sessionReadyMs === undefined ? 100 : timings.sessionReadyMs,
          navigationMs: timings.navigationMs,
          fullRoundTripMs: timings.fullRoundTripMs,
          failed: false,
          blocked: false,
          errorMessage: null,
        },
      ],
    },
    ...extra,
  });
}

test('speed highlight draws one compact row per provider and keeps navigation in accessible text', () => {
  const summary = buildSummary([
    {
      meta: track1MetadataFixture(),
      fileName: 'fixture.jsonl',
      rows: [
        row('steel', { fullRoundTripMs: 1452, navigationMs: 641 }),
        row('browserless', { fullRoundTripMs: 2000, navigationMs: null, sessionReadyMs: 400 }),
        row(
          'steel',
          { fullRoundTripMs: 1452, navigationMs: 641 },
          { targetSet: 'protected', stealthTier: 'full', antibot: 'akamai', target: 'protected-target' },
        ),
      ],
    },
  ]);
  const html = renderHighlights(summary);

  assert.match(html, /id="highlights"/);
  assert.match(html, /Median full round trip · Lower is better/);
  assert.match(html, /grid-cols-\[8\.5rem_minmax\(0,1fr\)_3\.5rem\]/);
  assert.match(html, /Startup/);
  assert.match(html, /Navigation/);
  assert.match(html, /Teardown/);
  assert.doesNotMatch(html, /Startup and teardown/);
  assert.doesNotMatch(html, /Full round trip includes session startup and teardown/);
  assert.doesNotMatch(html, />nav /);
  assert.match(html, /aria-label="Steel startup 100 ms"/);
  assert.match(html, /aria-label="Steel navigation 641 ms"/);
  assert.match(html, /aria-label="Steel teardown 711 ms"/);
  assert.match(html, /Startup 100 ms · Navigation 641 ms · Teardown 711 ms · Full round trip 1,452 ms/);
  assert.doesNotMatch(html, /aria-label="Startup 100 ms · Navigation 641 ms/);
  assert.match(html, /aria-label="Browserless startup 400 ms"/);
  assert.match(html, /Startup 400 ms · Full round trip 2,000 ms/);
  assert.doesNotMatch(html, /aria-label="Browserless teardown/);
  assert.doesNotMatch(html, /aria-label="Browserless navigation/);
  assert.match(html, /width:44\.146/);
  assert.match(html, /baseline targets · concurrency 1/);
  assert.match(html, /href="#speed"/);
});

test('copy-page markdown still includes navigation values', async () => {
  const { buildMarkdownSummary } = await import('../lib/markdown');
  const summary = buildSummary([
    {
      meta: track1MetadataFixture(),
      fileName: 'fixture.jsonl',
      rows: [row('steel', { fullRoundTripMs: 1452, navigationMs: 641 })],
    },
  ]);
  const md = buildMarkdownSummary(
    summary,
    { targetSet: 'baseline', concurrency: 1, antibot: null, comparableOnly: false },
    'defaults',
    'https://example.test/',
  );
  assert.match(md, /### Navigation time \(ms\)/);
  assert.match(md, /641/);
});
