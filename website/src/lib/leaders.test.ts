import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Cell, Summary } from './aggregate';
import { generateFaq, leaderSummaries } from './leaders';

function cell(
  provider: string,
  targetSet: 'baseline' | 'protected',
  values: {
    frt?: number | null;
    nav?: number | null;
    cost?: number | null;
    bypass?: number | null;
    provisional?: boolean;
  },
): Cell {
  return {
    provider,
    targetSet,
    concurrency: 1,
    antibot: null,
    status: 'benchmarked',
    sampleProvisional: values.provisional ?? false,
    thinTargets: false,
    fullRoundTripMs: { value: values.frt ?? null, n: 10, targetCount: 5 },
    navigationMs: { value: values.nav ?? null, n: 10, targetCount: 5 },
    consistencyMs: { value: values.frt != null ? 10 : null, n: 10, targetCount: 5 },
    costPer1000Usd: { value: values.cost ?? null, n: 10, targetCount: 5 },
    costAt10MinUsd: values.cost ?? null,
    bypassRate: { value: values.bypass ?? null, n: 10, targetCount: 5 },
  } as Cell;
}

function summary(cells: Cell[], withStealth = true, protectedMeasuredFrom?: string): Summary {
  return {
    protectedMeasuredFrom,
    meta: { timestamp: '2026-10-20T21:42:08.284Z', region: 'us-west' },
    providers: ['alpha', 'browserless', 'gamma', 'delta'],
    cells,
    hasFullStealth: withStealth,
    rows: [],
    proxyGbMeasured: false,
    captchaSolvesMeasured: false,
  } as unknown as Summary;
}

const answer = (s: Summary, question: string) => generateFaq(s).find((f) => f.question === question)!.answer;

describe('generateFaq headline answers', () => {
  const cells = [
    cell('alpha', 'baseline', { frt: 1000, nav: 800, cost: 3 }),
    cell('browserless', 'baseline', { frt: 2000, nav: 200, cost: 1 }),
    cell('gamma', 'baseline', { frt: 3000, nav: 400, cost: 2 }),
    cell('delta', 'baseline', { frt: 4000, nav: 900, cost: 4 }),
    cell('alpha', 'protected', { bypass: 0.5 }),
    cell('browserless', 'protected', { bypass: 0.9, provisional: true }),
    cell('gamma', 'protected', { bypass: 0.7 }),
  ];

  it('names the top three without singling out any provider', () => {
    const fastest = answer(summary(cells), 'What is the fastest cloud browser for web automation?');
    assert.match(fastest, /^In the October 2026 run from US West,/);
    assert.match(fastest, /were alpha \(1,000 ms\), Browserless \(2,000 ms\), then gamma \(3,000 ms\)\./);
    assert.match(fastest, /Full round trip includes session startup and teardown\./);
    assert.match(
      fastest,
      /in-session navigation \(page load after a session is ready\).*were Browserless \(200 ms\), gamma \(400 ms\), then alpha \(800 ms\)\./,
    );
    assert.doesNotMatch(fastest, /delta/);
  });

  it('never adds a placement sentence for a provider outside the top three', () => {
    const outside = cells.map((c) =>
      c.provider === 'browserless' && c.targetSet === 'baseline'
        ? cell('browserless', 'baseline', { frt: 5000, nav: 5000, cost: 5 })
        : c,
    );
    for (const q of [
      'What is the fastest cloud browser for web automation?',
      'What is the cheapest cloud browser per 1,000 sessions?',
      'What is the best cloud browser for AI agents?',
    ]) {
      assert.doesNotMatch(answer(summary(outside), q), /Browserless/);
    }
  });

  it('leaves provisional figures out of the ranking', () => {
    const reliable = answer(summary(cells), 'Which cloud browser is most reliable on protected sites?');
    assert.match(reliable, /were gamma \(70%\), then alpha \(50%\)\./);
    assert.doesNotMatch(reliable, /Browserless/);
  });

  it('names no leaders when every figure is provisional', () => {
    const allProvisional = cells.map((c) =>
      c.targetSet === 'baseline'
        ? cell(c.provider, 'baseline', { frt: 1000, nav: 200, cost: 1, provisional: true })
        : c,
    );
    assert.match(
      answer(summary(allProvisional), 'What is the cheapest cloud browser per 1,000 sessions?'),
      /no leaders are named\. Each session/,
    );
  });

  it('omits protected-target rankings without full-stealth coverage', () => {
    const s = summary(cells, false);
    assert.match(
      answer(s, 'Which cloud browser is most reliable on protected sites?'),
      /does not include full-stealth/,
    );
    assert.doesNotMatch(answer(s, 'What is the best cloud browser for AI agents?'), /bypass/);
  });

  it('groups leads by provider in the AI-agent answer', () => {
    const agents = answer(summary(cells), 'What is the best cloud browser for AI agents?');
    assert.match(
      agents,
      /alpha was fastest; gamma had the highest bypass rate on protected sites; Browserless was cheapest/,
    );
    assert.doesNotMatch(agents, /ranked|On speed|On cost/);
  });

  it('names every tied leader with a plural verb', () => {
    const tied = cells.map((c) =>
      c.provider === 'alpha' && c.targetSet === 'baseline'
        ? cell('alpha', 'baseline', { frt: 1000, nav: 800, cost: 1 })
        : c,
    );
    assert.match(
      answer(summary(tied), 'What is the best cloud browser for AI agents?'),
      /alpha and Browserless were cheapest per 1,000 sessions/,
    );
  });

  it('formats round trips of 10 s or more without a doubled unit', () => {
    const slow = cells.map((c) =>
      c.provider === 'alpha' && c.targetSet === 'baseline'
        ? cell('alpha', 'baseline', { frt: 12_000, nav: 800, cost: 3 })
        : c,
    );
    const fastest = answer(summary(slow), 'What is the fastest cloud browser for web automation?');
    assert.match(fastest, /gamma \(3,000 ms\), then delta \(4,000 ms\)/);
    const slowest = answer(
      summary(slow.filter((c) => c.provider === 'alpha' || c.targetSet === 'protected')),
      'What is the fastest cloud browser for web automation?',
    );
    assert.match(slowest, /were alpha \(12\.0s\)\./);
    assert.doesNotMatch(slowest, /s ms/);
  });

  it('attributes protected results to the region they were measured from', () => {
    const s = summary(cells, true, 'us-east');
    assert.match(
      answer(s, 'Which cloud browser is most reliable on protected sites?'),
      /^In the October 2026 run, with protected targets measured from US East,/,
    );
    assert.match(
      answer(s, 'What is the best cloud browser for AI agents?'),
      /\(protected-site results measured from US East\)\./,
    );
    assert.match(
      answer(s, 'What is the fastest cloud browser for web automation?'),
      /^In the October 2026 run from US West,/,
    );
  });
});

describe('leaderSummaries', () => {
  it('ranks full round trip and in-session navigation separately', () => {
    const cells = [
      cell('alpha', 'baseline', { frt: 1000, nav: 800, cost: 3 }),
      cell('browserless', 'baseline', { frt: 2000, nav: 200, cost: 1 }),
      cell('gamma', 'baseline', { frt: 3000, nav: 400, cost: 2 }),
      cell('delta', 'baseline', { frt: 4000, nav: 900, cost: 4 }),
    ];
    const lines = leaderSummaries(summary(cells), {
      targetSet: 'baseline',
      concurrency: 1,
      antibot: null,
      comparableOnly: false,
    });
    assert.match(lines[1], /^Fastest full round trip \(baseline targets, concurrency 1\): alpha \(1,000 ms median\)/);
    assert.match(
      lines[2],
      /^Fastest in-session navigation \(baseline targets, concurrency 1\): Browserless \(200 ms median\), gamma \(400 ms median\), then alpha \(800 ms median\)\./,
    );
  });
});
