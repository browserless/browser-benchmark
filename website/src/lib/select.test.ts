import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Cell, Summary } from './aggregate';
import { resolveTargetSetSelection, selectChart, type MetricAccessor } from './select';

const metric: MetricAccessor = {
  value: (cell) => cell.bypassRate.value,
  n: (cell) => cell.bypassRate.n,
  targetCount: (cell) => cell.bypassRate.targetCount,
};

function cell(provider: string, value: number | null): Cell {
  return {
    provider,
    targetSet: 'baseline',
    concurrency: 1,
    antibot: null,
    status: 'benchmarked',
    sampleProvisional: false,
    bypassRate: { value, n: 10, targetCount: 2 },
  } as Cell;
}

function summary(cells: Cell[]): Summary {
  return {
    providers: ['alpha', 'beta'],
    cells,
  } as Summary;
}

describe('selectChart coverage', () => {
  it('omits complete N-of-N coverage', () => {
    const selection = selectChart(summary([cell('alpha', 1), cell('beta', 0.5)]), 'baseline', '1', null, false, metric);

    assert.equal(selection.coverage, undefined);
    assert.equal(selection.coverageDetail, undefined);
  });

  it('keeps partial coverage when a provider is hidden', () => {
    const selection = selectChart(
      summary([cell('alpha', 1), cell('beta', null)]),
      'baseline',
      '1',
      null,
      false,
      metric,
    );

    assert.equal(selection.coverage, '1 of 2 providers shown');
    assert.equal(selection.coverageDetail, '1 with no measured value for this metric');
  });
});

describe('resolveTargetSetSelection', () => {
  it('uses baseline when a regional snapshot has no full-stealth coverage', () => {
    assert.equal(resolveTargetSetSelection(null, false), 'baseline');
    assert.equal(resolveTargetSetSelection('protected', false), 'baseline');
    assert.equal(resolveTargetSetSelection('compare', false), 'baseline');
    assert.equal(resolveTargetSetSelection('baseline', false), 'baseline');
  });

  it('preserves the requested selection when protected coverage exists', () => {
    assert.equal(resolveTargetSetSelection(null, true), null);
    assert.equal(resolveTargetSetSelection('protected', true), 'protected');
    assert.equal(resolveTargetSetSelection('compare', true), 'compare');
  });
});
