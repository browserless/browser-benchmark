import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MaterializedTarget } from '../../corpus/schema.js';
import { loadTaxonomySync } from '../../corpus/taxonomy.js';
import {
  detectChallengeCategories,
  detectVendors,
  responseValidationResult,
  validationOutcome,
} from '../../corpus/validate-corpus.js';

test('passive vendor detector recognizes high-signal headers and cookie names', () => {
  const headers = new Headers({
    'cf-ray': 'abc',
    'x-datadome': 'protected',
    'set-cookie': '_abck=value; Path=/',
    'x-amzn-waf-action': 'challenge',
  });
  assert.deepEqual(detectVendors(headers, ''), ['akamai', 'aws-waf', 'cloudflare', 'datadome']);
});

test('ticketmaster custom defense is classified from the final destination', () => {
  assert.deepEqual(detectVendors(new Headers(), '', 'https://www.ticketmaster.com/event/123'), ['ticketmaster']);
  assert.deepEqual(detectVendors(new Headers(), '', 'https://ticketmaster.com/event/123'), ['ticketmaster']);
  assert.deepEqual(detectVendors(new Headers(), '', 'https://notticketmaster.com/event/123'), []);
  assert.deepEqual(detectVendors(new Headers(), '', 'https://ticketmaster.com.example.org/event/123'), []);
});

test('redirected error responses remain blocked or unreachable', () => {
  assert.equal(validationOutcome(true, 200, 2), 'redirected');
  assert.equal(validationOutcome(false, 403, 2), 'blocked');
  assert.equal(validationOutcome(false, 404, 2), 'unreachable');
  assert.equal(validationOutcome(false, 500, 2), 'unreachable');
  assert.equal(validationOutcome(true, 202, 1), 'blocked');
});

const taxonomy = loadTaxonomySync();
const walmartUrl =
  'https://www.walmart.com/ip/Nike-Men-s-Short-Sleeve-Just-Do-It-Swoosh-Graphic-Active-T-Shirt-Navy-L/2501897203';
// The block page the November 2026 preflight (run 44193451586) was redirected to, served with a 200.
const walmartBlockedUrl =
  'https://www.walmart.com/blocked?g=b&url=L2lwL05pa2UtTWVuLXMtU2hvcnQtU2xlZXZlLUp1c3QtRG8tSXQtU3dvb3NoLUdyYXBoaWMtQWN0aXZlLVQtU2hpcnQtTmF2eS1MLzI1MDE4OTcyMDM%3D&uuid=344e8055-e2d9-11f1-9258-5fee6cd721c0&vid=';

const walmartTarget: MaterializedTarget = {
  schemaVersion: 2,
  id: 'walmart-product',
  url: walmartUrl,
  domain: 'walmart.com',
  vendor: 'perimeterx',
  mechanisms: ['bot-management'],
  pageType: 'product',
  industry: null,
  containsText: 'Short Sleeve Just Do It Swoosh Graphic Active',
  classificationConfidence: 'high',
  status: 'eligible',
  quarantineReason: null,
  sourceId: 'test',
  firstSeenAt: '2026-09-03T00:00:00.000Z',
  lastVerifiedAt: null,
  lastValidationId: null,
  note: null,
};

test('vendor challenge pages are recognized from response evidence, not passive presence signals', () => {
  assert.deepEqual(detectChallengeCategories(new Headers(), '<html></html>', walmartBlockedUrl, taxonomy), [
    'perimeterx',
  ]);
  assert.deepEqual(
    detectChallengeCategories(new Headers(), '<div id="px-captcha"></div>', 'https://example.com/', taxonomy),
    ['perimeterx'],
  );
  assert.deepEqual(
    detectChallengeCategories(new Headers({ 'cf-mitigated': 'challenge' }), '', 'https://example.com/', taxonomy),
    ['cloudflare'],
  );
  assert.deepEqual(
    detectChallengeCategories(
      new Headers(),
      '<script src="https://geo.captcha-delivery.com/captcha/"></script>',
      'https://example.com/',
      taxonomy,
    ),
    ['datadome'],
  );
  // A sensor cookie, CDN header, or an unrelated /blocked page is only presence, not a challenge.
  const passive = new Headers({ 'set-cookie': '_px3=value; Path=/', server: 'AkamaiGHost', 'cf-ray': 'abc' });
  assert.deepEqual(detectChallengeCategories(passive, '<html></html>', walmartUrl, taxonomy), []);
  assert.deepEqual(detectChallengeCategories(new Headers(), '', 'https://example.com/blocked', taxonomy), []);
  // DataDome documents this CSP for protected pages, so it says nothing about a challenge.
  assert.deepEqual(
    detectChallengeCategories(
      new Headers({ 'x-datadome': 'protected' }),
      '<meta http-equiv="Content-Security-Policy" content="frame-src *.captcha-delivery.com">',
      'https://example.com/',
      taxonomy,
    ),
    [],
  );
});

test('a block page served with a 200 is recorded as blocked by its vendor', () => {
  assert.equal(validationOutcome(true, 200, 2, true), 'blocked');
  const result = responseValidationResult(walmartTarget, taxonomy, {
    checkedAt: '2026-11-17T22:49:53.668Z',
    redirectChain: [walmartUrl, walmartBlockedUrl],
    finalUrl: walmartBlockedUrl,
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'text/html' }),
    body: '<html><head><title>Robot or human?</title></head><body></body></html>',
  });
  assert.equal(result.outcome, 'blocked');
  assert.deepEqual(result.observedCategories, ['perimeterx']);
  assert.deepEqual(result.challengeCategories, ['perimeterx']);
  assert.equal(result.assertionPresent, false);
  assert.equal(result.assertionCandidate, null);
});

test('an ordinary 200 page stays reachable with no challenge recorded', () => {
  const result = responseValidationResult(walmartTarget, taxonomy, {
    checkedAt: '2026-11-17T22:49:53.668Z',
    redirectChain: [walmartUrl],
    finalUrl: walmartUrl,
    ok: true,
    status: 200,
    headers: new Headers({ 'set-cookie': '_pxhd=value; Path=/' }),
    body: '<html><head><title>Short Sleeve Just Do It Swoosh Graphic Active T-Shirt</title></head></html>',
  });
  assert.equal(result.outcome, 'reachable');
  assert.deepEqual(result.observedCategories, ['perimeterx']);
  assert.deepEqual(result.challengeCategories, []);
  assert.equal(result.assertionPresent, true);
});

test('a title that did not decode is never offered as the assertion', () => {
  const candidate = (title: string) =>
    responseValidationResult(walmartTarget, taxonomy, {
      checkedAt: '2026-11-17T22:49:53.668Z',
      redirectChain: [walmartUrl],
      finalUrl: walmartUrl,
      ok: true,
      status: 200,
      headers: new Headers(),
      body: `<html><head><title>${title}</title></head></html>`,
    }).assertionCandidate;
  assert.deepEqual(candidate('LIXIL 公式通販サイト'), {
    type: 'contains-text',
    value: 'LIXIL 公式通販サイト',
    source: 'document-title',
  });
  // The same title read as UTF-8 from Shift_JIS bytes: no browser renders these characters.
  assert.equal(candidate('LIXIL \uFFFD\uFFFD\uFFFD\uFFFD\uFFFD\u0294\u0303T\uFFFDC\uFFFDg'), null);
});
