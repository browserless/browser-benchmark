// Tests runner.ts's summarize() (cold-start/concurrency, empty-sample safety), computeCost(), proxyCostUnknown(), and the reached-content-vs-blocked assertion.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  summarize,
  computeCost,
  proxyCostUnknown,
  STEALTH_DEADLINES,
  PROTOCOL_TIMEOUT_MS,
  hasContent,
  isInfrastructureHttpStatus,
  waitForContent,
  spansMultipleNavigationModels,
  withTimeout,
  TimeoutError,
  type ContentSource,
  type IterationResult,
  type PricingEntry,
} from '../../providers/runner.js';
import { entryAsOf, resolveHourlyRate } from '../../../shared/session-pricing.js';

// A page whose content changes over successive reads, so a client-rendered target can be simulated.
function pageYielding(...bodies: string[]): ContentSource & { reads: number } {
  return {
    reads: 0,
    async evaluate() {
      const body = bodies[Math.min(this.reads, bodies.length - 1)];
      this.reads++;
      return body;
    },
  };
}

// Deterministic clock: every sleep advances virtual time, so a 30s timeout costs no real wall-clock.
function fakeClock() {
  let t = 0;
  return {
    now: () => t,
    sleep: async (ms: number) => {
      t += ms;
    },
  };
}

function ok(sessionReadyMs: number, navigationMs: number, fullRoundTripMs: number): IterationResult {
  return { sessionReadyMs, navigationMs, fullRoundTripMs, failed: false, blocked: false, navigationModel: 'client' };
}

function failedIteration(errorMessage: string): IterationResult {
  return {
    sessionReadyMs: NaN,
    navigationMs: NaN,
    fullRoundTripMs: 5,
    failed: true,
    blocked: false,
    errorMessage,
    navigationModel: 'client',
  };
}

test('summarize: every steady-state iteration failing produces null stats, not NaN, and sets allFailed', () => {
  const results = [ok(10, 10, 20), failedIteration('boom'), failedIteration('boom')];
  const summary = summarize(results, 1);

  assert.equal(summary.allFailed, true);
  assert.equal(summary.sampleErrorMessage, 'boom');
  assert.equal(summary.sessionReady, null);
  assert.equal(summary.navigation, null);
  assert.equal(summary.fullRoundTrip, null);
  assert.equal(summary.failureRate, 1);
});

test('summarize retains mixed-success scored errors with counts, excluding warmup errors', () => {
  const summary = summarize(
    [
      failedIteration('warmup only'),
      ok(1, 2, 3),
      failedIteration('WebSocket closed'),
      failedIteration('WebSocket closed'),
      { ...ok(1, 2, 3), blocked: true, errorMessage: 'Challenge remained' },
    ],
    1,
  );
  assert.equal(summary.allFailed, false);
  assert.equal(summary.sampleErrorMessage, undefined);
  assert.deepEqual(summary.diagnosticErrors, [
    { kind: 'failed', errorMessage: 'WebSocket closed', count: 2 },
    { kind: 'blocked', errorMessage: 'Challenge remained', count: 1 },
  ]);
});

test('summarize: concurrency=1 excludes exactly the first iteration as an isolated cold start', () => {
  const results = [ok(100, 100, 200), ok(10, 10, 20), ok(12, 12, 24)];
  const summary = summarize(results, 1);

  assert.equal(summary.firstBatch.isIsolatedColdStart, true);
  assert.equal(summary.firstBatch.iterations.length, 1);
  assert.equal(summary.sampleSize, 2); // the two non-cold-start iterations
  assert.equal(summary.sessionReady?.meanMs, 11); // (10 + 12) / 2 — the 100ms cold start must not leak in
});

test('summarize: concurrency=5 excludes the whole contended first batch, not just one iteration', () => {
  // 5 contended iterations, all excluded from steady state, then 5 clean ones
  const contended = Array.from({ length: 5 }, () => ok(100, 100, 200));
  const steady = Array.from({ length: 5 }, () => ok(10, 10, 20));
  const summary = summarize([...contended, ...steady], 5);

  assert.equal(summary.firstBatch.isIsolatedColdStart, false);
  assert.equal(summary.firstBatch.iterations.length, 5);
  assert.equal(summary.sampleSize, 5);
  assert.equal(summary.sessionReady?.meanMs, 10); // none of the contended batch's 100ms values should appear
});

test('summarize: a single failing iteration at n <= concurrency (e.g. --n 1) is not silently invisible', () => {
  const results = [failedIteration('401 Unauthorized')];
  const summary = summarize(results, 1);

  assert.equal(summary.allFailed, true);
  assert.equal(summary.sampleErrorMessage, '401 Unauthorized');
  assert.equal(summary.failureRate, 1);
  assert.equal(summary.sampleSize, 1);
  assert.equal(summary.firstBatch.iterations[0].failed, true);
  assert.equal(summary.firstBatch.iterations[0].errorMessage, '401 Unauthorized');
});

test('summarize: a single succeeding iteration at n <= concurrency is not flagged as failed', () => {
  const results = [ok(10, 10, 20)];
  const summary = summarize(results, 1);

  assert.equal(summary.allFailed, false);
  assert.equal(summary.failureRate, 0);
  assert.equal(summary.firstBatch.iterations[0].failed, false);
});

function assertClose(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} !== ${expected}`);
}

const FLAT_RATE_ENTRY: PricingEntry = {
  rate_usd_per_hour: 0.06,
  assumed_plan: 'Developer',
  stealth: { proxy: { usd_per_gb: 8 }, captcha_solving: { usd_per_1k_solves: 3 } },
};

test('computeCost: none-tier cost never includes proxy/captcha surcharge even if usage is passed in', () => {
  const cost = computeCost('kernel', FLAT_RATE_ENTRY, 'none', 60 * 60 * 1000, 5, 100);
  assert.equal(cost.costPerSessionUsd, 0.06); // 1 hour at the flat rate, nothing else
});

test('computeCost: full-tier cost adds metered proxy + captcha on top of the base rate', () => {
  const cost = computeCost('kernel', FLAT_RATE_ENTRY, 'full', 60 * 60 * 1000, 2, 1000);
  // base 0.06 + proxy (2 GB * $8/GB = 16) + captcha (1000/1000 * $3 = 3)
  assert.equal(cost.costPerSessionUsd, 0.06 + 16 + 3);
});

test('computeCost: the 10-minute list price leaves out row-specific proxy and CAPTCHA usage', () => {
  const cost = computeCost('kernel', FLAT_RATE_ENTRY, 'full', 60 * 60 * 1000, 2, 1000);
  assertClose(cost.costAt10MinSessionUsd, 0.06 / 6);
});

test('computeCost: at-scale plan resolves its own rate, not the single-session assumed_plan rate', () => {
  const entry: PricingEntry = {
    rate_usd_per_hour: { Starter: 0.0933, Scale: 0.084 },
    assumed_plan: 'Starter',
    assumed_plan_at_scale: 'Scale',
    stealth: {},
  };
  const cost = computeCost('browserless', entry, 'none', 5 * 60 * 1000, 0, 0);
  // costPer1000SessionsUsd must be computed at the Scale rate, not Starter * 1000
  const scaleCostPerSession = 0.084 * (5 / 60);
  assert.equal(cost.costPer1000SessionsUsd, scaleCostPerSession * 1000);
  assert.notEqual(cost.costPer1000SessionsUsd, cost.costPerSessionUsd * 1000);
});

test('computeCost: a rate table keyed by browser type uses browser_type, not the plan', () => {
  const entry: PricingEntry = {
    rate_usd_per_hour: { headless: 0.06, headful: 0.48 },
    assumed_plan: 'Hobbyist',
    browser_type: 'headful',
    stealth: {},
  };
  assert.equal(computeCost('kernel', entry, 'none', 60 * 60 * 1000, 0, 0).costPerSessionUsd, 0.48);
});

test('entryAsOf: a run before a browser-type change is priced as the type it ran as', () => {
  const entry: PricingEntry = {
    rate_usd_per_hour: { headless: 0.06, headful: 0.48 },
    assumed_plan: 'Hobbyist',
    browser_type: 'headless',
    browser_type_history: [{ before: '2026-11-03T00:00:00Z', browser_type: 'headful' }],
    stealth: {},
  };
  assert.equal(resolveHourlyRate('kernel', entryAsOf(entry, '2026-10-20T00:00:00Z'), 'Hobbyist'), 0.48);
  assert.equal(resolveHourlyRate('kernel', entryAsOf(entry, '2026-11-13T07:00:00Z'), 'Hobbyist'), 0.06);
});

test('STEALTH_DEADLINES: full stealth gets the longer navigation and solve window, and CDP calls outlast both', () => {
  assert.deepEqual(STEALTH_DEADLINES.none, { navigationMs: 30_000, contentMs: 30_000 });
  assert.deepEqual(STEALTH_DEADLINES.full, { navigationMs: 60_000, contentMs: 120_000 });
  // A shorter protocolTimeout would cut off page.goto() before its own deadline.
  assert.ok(PROTOCOL_TIMEOUT_MS > STEALTH_DEADLINES.full.navigationMs);
});

test('target HTTP throttling and server errors are infrastructure failures', () => {
  assert.equal(isInfrastructureHttpStatus(429), true);
  assert.equal(isInfrastructureHttpStatus(500), true);
  assert.equal(isInfrastructureHttpStatus(503), true);
  assert.equal(isInfrastructureHttpStatus(403), false);
  assert.equal(isInfrastructureHttpStatus(404), false);
  assert.equal(isInfrastructureHttpStatus(200), false);
});

test('proxyCostUnknown: full-tier cost is unknown when proxy bytes were not measured', () => {
  assert.equal(proxyCostUnknown(FLAT_RATE_ENTRY, 'full', null), true);
  assert.equal(proxyCostUnknown(FLAT_RATE_ENTRY, 'full', 0), false);
  assert.equal(proxyCostUnknown(FLAT_RATE_ENTRY, 'full', 2_000_000), false);
});

test('proxyCostUnknown: full-tier cost is unknown when the plan has no readable per-GB rate', () => {
  // Browserless prices its proxy in units per MB, which computeCost cannot convert, so measured or not
  // its bandwidth would otherwise be priced at zero.
  const unitsOnly: PricingEntry = { rate_usd_per_hour: 0.15, assumed_plan: 'Prototyping', stealth: { proxy: {} } };
  assert.equal(proxyCostUnknown(unitsOnly, 'full', 2_000_000), true);
  const otherPlanOnly: PricingEntry = {
    rate_usd_per_hour: 0.12,
    assumed_plan: 'Developer',
    stealth: { proxy: { usd_per_gb: { Startup: 10 } } },
  };
  assert.equal(proxyCostUnknown(otherPlanOnly, 'full', 2_000_000), true);
  // The per-1,000 figure is priced at the at-scale plan, so a missing rate there is unknown too.
  const scalePlanMissing: PricingEntry = {
    rate_usd_per_hour: 0.12,
    assumed_plan: 'Developer',
    assumed_plan_at_scale: 'Scale',
    stealth: { proxy: { usd_per_gb: { Developer: 12, Scale: 'custom' } } },
  };
  assert.equal(proxyCostUnknown(scalePlanMissing, 'full', 2_000_000), true);
  assert.equal(proxyCostUnknown({ ...scalePlanMissing, assumed_plan_at_scale: 'Developer' }, 'full', 2_000_000), false);
  // An explicit zero rate (proxy bandwidth included in the plan) is a known price, not a missing one.
  const included: PricingEntry = {
    rate_usd_per_hour: 0.06,
    assumed_plan: 'Hobbyist',
    stealth: { proxy: { usd_per_gb: 0 } },
  };
  assert.equal(proxyCostUnknown(included, 'full', 2_000_000), false);
});

test('proxyCostUnknown: none-tier cost depends on proxy telemetry only where proxyless egress is billed', () => {
  const unitsOnly: PricingEntry = { rate_usd_per_hour: 0.15, assumed_plan: 'Prototyping', stealth: {} };
  assert.equal(proxyCostUnknown(unitsOnly, 'none', null), false);
  const egress: PricingEntry = { ...FLAT_RATE_ENTRY, stealth: { proxy: { egress_usd_per_gb_without_proxy: 0.2 } } };
  assert.equal(proxyCostUnknown(egress, 'none', null), true);
  assert.equal(proxyCostUnknown(egress, 'none', 300_000), false);
});

test('computeCost: rounds session time up to the billing increment, with a per-session minimum', () => {
  const minuteBilled: PricingEntry = { ...FLAT_RATE_ENTRY, session_billing: { increment_s: 60, minimum_s: 60 } };
  // A 2-second session bills a full minute; 61 seconds bills two.
  assertClose(computeCost('steel', minuteBilled, 'none', 2_000, 0, 0).costPerSessionUsd, 0.06 / 60);
  assertClose(computeCost('steel', minuteBilled, 'none', 61_000, 0, 0).costPerSessionUsd, (0.06 / 60) * 2);
  const unitBilled: PricingEntry = { ...FLAT_RATE_ENTRY, session_billing: { increment_s: 30, minimum_s: 30 } };
  assertClose(computeCost('browserless', unitBilled, 'none', 1_500, 0, 0).costPerSessionUsd, (0.06 * 30) / 3600);
});

test('computeCost: adds the per-session creation fee to every session, but not to the hourly list price', () => {
  const entry: PricingEntry = { ...FLAT_RATE_ENTRY, session_billing: { per_session_usd: 0.01 } };
  const cost = computeCost('anchorbrowser', entry, 'none', 60 * 60 * 1000, 0, 0);
  assertClose(cost.costPerSessionUsd, 0.06 + 0.01);
  // The 10-minute figure is shown ×6 as a per-hour list price, so a per-session fee would be counted six times.
  assertClose(cost.costAt10MinSessionUsd, 0.06 / 6);
  assertClose(cost.costPer1000SessionsUsd, (0.06 + 0.01) * 1000);
});

test('computeCost: rounds proxy bandwidth up to the MB, with a one-MB minimum per proxied session', () => {
  const entry: PricingEntry = { ...FLAT_RATE_ENTRY, session_billing: { proxy_increment_mb: 1, proxy_minimum_mb: 1 } };
  // 0.2 MB bills 1 MB at $8/GB; 1.5 MB bills 2 MB.
  assert.equal(computeCost('browserbase', entry, 'full', 0, 0.0002, 0).costPerSessionUsd, 0.001 * 8);
  assert.equal(computeCost('browserbase', entry, 'full', 0, 0.0015, 0).costPerSessionUsd, 0.002 * 8);
  // No bandwidth at all bills no proxy minimum.
  assert.equal(computeCost('browserbase', entry, 'full', 0, 0, 0).costPerSessionUsd, 0);
});

test('computeCost: none-tier bills proxyless egress where the provider charges for it', () => {
  const entry: PricingEntry = {
    ...FLAT_RATE_ENTRY,
    stealth: { proxy: { usd_per_gb: 8, egress_usd_per_gb_without_proxy: 0.2 } },
  };
  assert.equal(computeCost('anchorbrowser', entry, 'none', 0, 0.5, 0).costPerSessionUsd, 0.5 * 0.2);
});

function blockedIteration(): IterationResult {
  // A soft bot-block: navigation resolved fast, but the expected content was absent.
  return {
    sessionReadyMs: 200,
    navigationMs: 50,
    fullRoundTripMs: 300,
    failed: false,
    blocked: true,
    errorMessage: 'expected content absent: "Bike Lock Heavy Duty"',
    navigationModel: 'client',
  };
}

test('summarize: a blocked iteration counts against bypassRate but is not a failure', () => {
  const summary = summarize([ok(10, 10, 20), ok(10, 10, 20), blockedIteration(), blockedIteration()], 1);
  assert.equal(summary.failureRate, 0);
  assert.ok(Math.abs(summary.blockedRate - 2 / 3) < 1e-9);
  assert.ok(Math.abs(summary.bypassRate - 1 / 3) < 1e-9);
});

test('summarize: blocked iterations are excluded from timing stats', () => {
  // a block's fast navigation would make a mostly-blocked provider look like the quickest one measured
  const summary = summarize([ok(500, 900, 1400), ok(500, 900, 1400), blockedIteration()], 1);
  assert.equal(summary.navigation?.meanMs, 900);
  assert.equal(summary.navigation?.minMs, 900);
});

test('summarize: failures and blocks are counted separately, and both suppress bypassRate', () => {
  const summary = summarize([ok(10, 10, 20), failedIteration('boom'), blockedIteration(), ok(10, 10, 20)], 1);
  assert.ok(Math.abs(summary.failureRate - 1 / 3) < 1e-9);
  assert.ok(Math.abs(summary.blockedRate - 1 / 3) < 1e-9);
  assert.ok(Math.abs(summary.bypassRate - 1 / 3) < 1e-9);
});

test('summarize: fully blocked sample yields allFailed with the block reason, not silent null stats', () => {
  const summary = summarize([blockedIteration(), blockedIteration()], 1);
  assert.equal(summary.allFailed, true);
  assert.equal(summary.bypassRate, 0);
  assert.match(summary.sampleErrorMessage!, /expected content absent/);
  assert.equal(summary.navigation, null);
});

test('hasContent: matches case-insensitively', () => {
  assert.equal(hasContent('<p>Linen Sheer Cafe Curtains</p>', 'linen sheer cafe curtains'), true);
  assert.equal(hasContent('<p>CHICAGO, IL HOMES</p>', 'Chicago, IL homes'), true);
  assert.equal(hasContent('<html>Just a moment...</html>', 'Linen Sheer Cafe Curtains'), false);
});

test('hasContent: decodes entities and normalizes whitespace in October target titles', () => {
  assert.equal(
    hasContent('<p>Experts in Holidays, Cruises &amp; Tours</p>', 'Experts in Holidays, Cruises & Tours'),
    true,
  );
  assert.equal(
    hasContent(
      '<title>National, World &amp; Politics News |  McClatchy Washington Bureau</title>',
      'National, World & Politics News | McClatchy Washington Bureau',
    ),
    true,
  );
  assert.equal(
    hasContent(
      '<title>Road Tech Marine | For the Boating, Caravanning &amp; 4WD Enthusiast | Road Tech Marine</title>',
      'Road Tech Marine | For the Boating, Caravanning & 4WD Enthusiast',
    ),
    true,
  );
  assert.equal(hasContent('<p>Holidays&#32;&amp;&#x20;Tours&nbsp;today</p>', 'Holidays & Tours today'), true);
});

test('hasContent: handles inline markup and block boundaries without matching hidden source data', () => {
  assert.equal(hasContent('<p>Ex<span>ample</span> <strong>content</strong></p>', 'Example content'), true);
  assert.equal(hasContent('<p>Example</p><p>content</p>', 'Example content'), true);
  assert.equal(hasContent('<p>Example</p><p>content</p>', 'Examplecontent'), false);
  for (const html of [
    '<script>"Example content"</script><p>Access denied</p>',
    '<style>/* Example content */</style><p>Access denied</p>',
    '<template><p>Example content</p></template>',
    '<noscript>Example content</noscript>',
    '<!-- Example content -->',
    '<p data-title="Example content">Access denied</p>',
    '<p hidden>Example content</p>',
  ])
    assert.equal(hasContent(html, 'Example content'), false, html);
  assert.equal(hasContent('<p>Access denied</p>', '  '), false);
});

test('waitForContent: returns true on the first read when the text is already present', async () => {
  const page = pageYielding('<p>Tim Berners-Lee</p>');
  assert.equal(await waitForContent(page, 'Tim Berners-Lee', fakeClock()), true);
  assert.equal(page.reads, 1);
});

test('waitForContent: keeps polling for a client-rendered target that renders after domcontentloaded', async () => {
  // polls because domcontentloaded can still be an empty JS shell; a single check would read as blocked
  const page = pageYielding('<div id="root"></div>', '<div id="root"></div>', '<div id="root">facebook/react</div>');
  assert.equal(await waitForContent(page, 'facebook/react', fakeClock()), true);
  assert.equal(page.reads, 3);
});

test('waitForContent: returns false when the text never appears, without hanging past the timeout', async () => {
  const clock = fakeClock();
  const page = pageYielding('<html>Access to this page has been denied</html>');
  assert.equal(await waitForContent(page, 'Linen Sheer Cafe Curtains', { ...clock, timeoutMs: 30_000 }), false);
  // Bounded: 30s of virtual time at a 500ms interval, not an unbounded spin.
  assert.equal(clock.now(), 30_000);
});

test('waitForContent: checks content once more before giving up, so the deadline is not an early exit', async () => {
  // Text appears on the read that happens exactly at the deadline — it must still count as reached.
  const clock = fakeClock();
  const page = pageYielding('<empty/>', '<p>So Happy You</p>');
  assert.equal(await waitForContent(page, 'So Happy You', { ...clock, timeoutMs: 500 }), true);
});

test('waitForContent: survives a challenge-triggered navigation destroying the execution context mid-poll', async () => {
  // real anchorbrowser/Datadome run: a challenge reload destroyed the execution context mid-poll; must not fail
  let reads = 0;
  const page: ContentSource = {
    async evaluate() {
      reads++;
      if (reads === 1) throw new Error('Execution context was destroyed, most likely because of a navigation.');
      return '<p>Linen Sheer Cafe Curtains</p>';
    },
  };
  assert.equal(await waitForContent(page, 'Linen Sheer Cafe Curtains', fakeClock()), true);
  assert.equal(reads, 2);
});

test('waitForContent: survives the same navigation race surfacing as a detached-Frame error', async () => {
  // same race as above, seen on a published notte/stockx-product run as a detached-Frame error instead
  let reads = 0;
  const page: ContentSource = {
    async evaluate() {
      reads++;
      if (reads === 1) throw new Error("Attempted to use detached Frame 'E00705BEB86DE347141895403913F5AB'.");
      return '<p>Jordan 5 Retro</p>';
    },
  };
  assert.equal(await waitForContent(page, 'Jordan 5 Retro', fakeClock()), true);
  assert.equal(reads, 2);
});

test('waitForContent: does not swallow an unrelated error as if it were a transient navigation', async () => {
  const page: ContentSource = {
    async evaluate() {
      throw new Error('boom: unrelated CDP failure');
    },
  };
  await assert.rejects(() => waitForContent(page, 'anything', fakeClock()), /boom: unrelated CDP failure/);
});

test('withTimeout: resolves with the promise value when it settles before the timeout', async () => {
  assert.equal(await withTimeout(Promise.resolve('ok'), 50, 'unused'), 'ok');
});

test('withTimeout: rejects with TimeoutError, not a hang, when the promise never settles', async () => {
  const start = Date.now();
  await assert.rejects(() => withTimeout(new Promise(() => {}), 15, 'boom'), TimeoutError);
  assert.ok(Date.now() - start < 1000, `must not wait anywhere near a real hang, took ${Date.now() - start}ms`);
});

test('waitForContent: bounds a single hanging page.content() call instead of waiting on it forever', async () => {
  // real browserless/etsy-listing run: ~180s unaccounted in fullRoundTripMs from an unbounded page.content() call
  const page: ContentSource = { evaluate: () => new Promise(() => {}) };
  const start = Date.now();
  const result = await waitForContent(page, 'anything', { timeoutMs: 30, pollIntervalMs: 10, callTimeoutMs: 15 });
  assert.equal(result, false);
  assert.ok(Date.now() - start < 1000, `must not wait anywhere near a real hang, took ${Date.now() - start}ms`);
});

test('waitForContent: recovers after one hung call once a later attempt returns real content', async () => {
  let calls = 0;
  const page: ContentSource = {
    evaluate: () => {
      calls++;
      return calls === 1 ? new Promise<string>(() => {}) : Promise.resolve('<p>So Happy You</p>');
    },
  };
  const result = await waitForContent(page, 'So Happy You', {
    timeoutMs: 5000,
    pollIntervalMs: 10,
    callTimeoutMs: 15,
  });
  assert.equal(result, true);
  assert.equal(calls, 2);
});

test('summarize: navigationModel is carried onto the row so provider-side timings are never pooled as client ones', () => {
  const providerSide = (): IterationResult => ({
    sessionReadyMs: 900,
    navigationMs: 4700,
    fullRoundTripMs: 11000,
    failed: false,
    blocked: false,
    navigationModel: 'provider',
  });
  assert.equal(summarize([providerSide(), providerSide()], 1).navigationModel, 'provider');
  assert.equal(summarize([ok(10, 10, 20), ok(10, 10, 20)], 1).navigationModel, 'client');
});

test('summarize: an empty result set reports the client model rather than undefined', () => {
  assert.equal(summarize([], 1).navigationModel, 'client');
});

test('spansMultipleNavigationModels: false for a single model and for an empty set', () => {
  assert.equal(spansMultipleNavigationModels(['client', 'client']), false);
  assert.equal(spansMultipleNavigationModels([]), false);
});

test('spansMultipleNavigationModels: true when a file mixes client and provider rows', () => {
  assert.equal(spansMultipleNavigationModels(['client', 'provider']), true);
});

test('summarize: proxyBytesTransferred/captchaSolveRate are null, not 0, when no iteration reports them', () => {
  // ok()/blockedIteration() never set these fields — most providers' transport exposes neither signal.
  const summary = summarize([ok(10, 10, 20), ok(10, 10, 20), blockedIteration()], 1);
  assert.equal(summary.proxyBytesTransferred, null);
  assert.equal(summary.captchaSolveRate, null);
});

test('summarize: proxyBytesTransferred averages across blocked iterations too, not just completed ones', () => {
  // a blocked iteration still paid for bytes transferred; excluding it would understate real proxy spend
  const withBytes = (bytes: number, blocked: boolean): IterationResult => ({
    sessionReadyMs: 10,
    navigationMs: 10,
    fullRoundTripMs: 20,
    failed: false,
    blocked,
    navigationModel: 'client',
    proxyBytesTransferred: bytes,
  });
  // concurrency equals the sample size so neither iteration is dropped as a cold start
  const summary = summarize([withBytes(1_000_000, false), withBytes(3_000_000, true)], 2);
  assert.equal(summary.proxyBytesTransferred, 2_000_000);
});

test('summarize: proxyBytesTransferred excludes hard failures, which may never have reached the network', () => {
  const withBytes = (bytes: number): IterationResult => ({
    sessionReadyMs: 10,
    navigationMs: 10,
    fullRoundTripMs: 20,
    failed: false,
    blocked: false,
    navigationModel: 'client',
    proxyBytesTransferred: bytes,
  });
  const summary = summarize([withBytes(1_000_000), withBytes(3_000_000), failedIteration('boom')], 3);
  assert.equal(summary.proxyBytesTransferred, 2_000_000); // the failure must not pull the mean down
});

test('summarize: proxyBytesTransferred is measured even at n <= concurrency (falls back like bypassRate does)', () => {
  const iteration: IterationResult = {
    sessionReadyMs: 10,
    navigationMs: 10,
    fullRoundTripMs: 20,
    failed: false,
    blocked: false,
    navigationModel: 'client',
    proxyBytesTransferred: 500_000,
  };
  assert.equal(summarize([iteration], 1).proxyBytesTransferred, 500_000);
});

test('summarize: captchaSolveRate is the fraction of cost-eligible iterations that actually solved', () => {
  const withSolve = (captchaSolved: boolean): IterationResult => ({
    sessionReadyMs: 10,
    navigationMs: 10,
    fullRoundTripMs: 20,
    failed: false,
    blocked: false,
    navigationModel: 'client',
    captchaSolved,
  });
  const summary = summarize([withSolve(true), withSolve(false), withSolve(true), withSolve(false)], 4);
  assert.equal(summary.captchaSolveRate, 0.5);
});
