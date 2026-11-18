import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { track1MetadataFixture, track1RowFixture } from '../../../shared/test-fixtures';
import { buildSummary } from '../lib/aggregate';
import { HeadToHead } from './HeadToHead';
import { AntibotMatrix } from './AntibotMatrix';
import { AnchorNav } from './Sections';

test('page navigation puts speed before reliability', () => {
  const html = renderToStaticMarkup(createElement(AnchorNav));
  assert.ok(html.indexOf('href="#speed"') >= 0);
  assert.ok(html.indexOf('href="#speed"') < html.indexOf('href="#reliability"'));
});

const summary = () =>
  buildSummary([
    {
      meta: track1MetadataFixture(),
      fileName: 'fixture.jsonl',
      rows: [
        track1RowFixture({ provider: 'steel', targetSet: 'protected', stealthTier: 'full' }),
        track1RowFixture({ provider: 'browserusecloud' }),
      ],
    },
  ]);

test('head-to-head explains single-provider coverage without rendering invalid provider links', () => {
  for (const providers of [[], ['steel']]) {
    const html = renderToStaticMarkup(
      createElement(HeadToHead, {
        summary: { ...summary(), providers },
        targetSet: 'baseline',
        concurrency: 1,
        a: 'steel',
        b: undefined as unknown as string,
        onChange: () => {},
      }),
    );
    assert.match(html, /requires at least two providers/);
    assert.doesNotMatch(html, /undefined|<table|<select/);
  }
});

test('head-to-head still renders two-provider comparisons', () => {
  const html = renderToStaticMarkup(
    createElement(HeadToHead, {
      summary: summary(),
      targetSet: 'baseline',
      concurrency: 1,
      a: 'steel',
      b: 'browserusecloud',
      onChange: () => {},
    }),
  );
  assert.match(html, /href="\/providers\/steel\/"/);
  assert.match(html, /href="\/providers\/browserusecloud\/"/);
  assert.doesNotMatch(html, /undefined/);
});

test('antibot matrix distinguishes missing measurements from genuine single-sample data', () => {
  for (const comparableOnly of [false, true]) {
    const html = renderToStaticMarkup(
      createElement(
        AppRouterContext.Provider,
        {
          value: {
            back: () => {},
            forward: () => {},
            refresh: () => {},
            push: () => {},
            replace: () => {},
            prefetch: () => {},
            bfcacheId: 'fixture',
          },
        },
        createElement(AntibotMatrix, { summary: summary(), concurrency: 1, comparableOnly }),
      ),
    );
    assert.match(html, /Browser Use vs All vendors: no measurement/);
    assert.doesNotMatch(html, /Browser Use vs All vendors: single-sample/);
    if (comparableOnly) assert.match(html, /Steel vs All vendors: single-sample data hidden/);
    else assert.match(html, /Steel vs All vendors: 100% bypass rate/);
  }
});
