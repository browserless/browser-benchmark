import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { RankBarChart } from './RankBarChart';

const router = {
  back: () => {},
  forward: () => {},
  refresh: () => {},
  push: () => {},
  replace: () => {},
  prefetch: () => {},
  bfcacheId: 'fixture',
};

test('full round trip chart draws per-segment targets and keeps the row total', () => {
  const html = renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: router },
      createElement(RankBarChart, {
        data: [
          {
            provider: 'browserless',
            value: 1452,
            bandLo: 1400,
            bandHi: 1500,
            n: 10,
            targetCount: 5,
            provisional: false,
            thinTargets: false,
            startupMs: 554,
            navMs: 641,
          },
        ],
        excluded: [],
        notBenchmarked: [],
        format: (v) => String(Math.round(v)),
        unit: 'ms',
        direction: 'lower',
        ariaLabel: 'Median full round trip',
        speedParts: true,
      }),
    ),
  );

  assert.match(html, /Startup/);
  assert.match(html, /Navigation/);
  assert.match(html, /Teardown/);
  assert.match(html, /data-speed-legend/);
  assert.match(html, /mb-6/);
  assert.match(html, /aria-label="Browserless startup 554 ms"/);
  assert.match(html, /aria-label="Browserless navigation 641 ms"/);
  assert.match(html, /aria-label="Browserless teardown 257 ms"/);
  assert.match(html, /Startup 554 ms · Navigation 641 ms · Teardown 257 ms · Full round trip 1,452 ms/);
  assert.match(html, /1452/);
  assert.doesNotMatch(html, /aria-label="Startup 554 ms · Navigation/);
});

test('other rank charts keep a single solid bar', () => {
  const html = renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: router },
      createElement(RankBarChart, {
        data: [
          {
            provider: 'browserless',
            value: 554,
            bandLo: null,
            bandHi: null,
            n: 10,
            targetCount: 5,
            provisional: false,
            thinTargets: false,
          },
        ],
        excluded: [],
        notBenchmarked: [],
        format: (v) => String(Math.round(v)),
        unit: 'ms',
        direction: 'lower',
        ariaLabel: 'Median session-ready time',
      }),
    ),
  );

  assert.doesNotMatch(html, /aria-label="Browserless startup/);
  assert.doesNotMatch(html, /Teardown/);
});
