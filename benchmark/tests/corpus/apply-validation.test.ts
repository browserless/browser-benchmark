import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validationPolicyDecisions } from '../../corpus/apply-validation.js';
import {
  DECISION_SCHEMA_VERSION,
  VALIDATION_SCHEMA_VERSION,
  type CorpusDecision,
  type CorpusEntry,
  type ValidationEvent,
} from '../../corpus/schema.js';

function entry(id: string, url: string, category: string): CorpusEntry {
  return {
    schemaVersion: 2,
    id,
    url,
    domain: new URL(url).hostname.replace(/^www\./, ''),
    category,
    mechanisms: ['bot-management'],
    pageType: 'homepage',
    industry: null,
    assertion: { type: 'contains-text', value: 'Expected page text', source: 'curated' },
    classificationConfidence: 'high',
    classificationEvidence: [
      { type: 'manual', value: category, sourceId: 'test', observedAt: '2026-09-01T00:00:00.000Z' },
    ],
    provenance: [{ sourceId: 'test', sourceRecordId: id, firstSeenAt: '2026-09-01T00:00:00.000Z' }],
    note: null,
  };
}

function eligible(targetId: string): CorpusDecision {
  return {
    schemaVersion: DECISION_SCHEMA_VERSION,
    id: `decision-${targetId}-eligible`,
    targetId,
    decidedAt: '2026-10-01T00:00:00.000Z',
    status: 'eligible',
    reasonCode: null,
    detail: null,
    actor: 'test',
    validationIds: [],
  };
}

function validation(target: CorpusEntry, result: Partial<ValidationEvent['result']>): ValidationEvent {
  return {
    schemaVersion: VALIDATION_SCHEMA_VERSION,
    id: `validation-${target.id}`,
    targetId: target.id,
    validatorVersion: 'test',
    result: {
      checkedAt: '2026-11-17T22:00:00.000Z',
      finalUrl: target.url,
      redirectChain: [target.url],
      httpStatus: 403,
      observedCategories: [],
      challengeCategories: [],
      assertionPresent: false,
      authenticationDetected: false,
      paywallDetected: false,
      assertionCandidate: null,
      outcome: 'blocked',
      error: null,
      bodySha256: null,
      ...result,
    },
  };
}

function reasons(target: CorpusEntry, result: Partial<ValidationEvent['result']>): (string | null)[] {
  return validationPolicyDecisions([target], [eligible(target.id)], [validation(target, result)]).map(
    ({ reasonCode }) => reasonCode,
  );
}

const walmart = entry('walmart-product', 'https://www.walmart.com/ip/2501897203', 'perimeterx');
const ralphLauren = entry('ralphlauren-fr', 'https://www.ralphlauren.fr/', 'perimeterx');

test('a 200 block page recorded as blocked is not a stale assertion', () => {
  const blockedUrl = 'https://www.walmart.com/blocked?g=b&url=L2lw&uuid=344e8055&vid=';
  assert.deepEqual(
    reasons(walmart, {
      httpStatus: 200,
      finalUrl: blockedUrl,
      redirectChain: [walmart.url, blockedUrl],
      observedCategories: ['perimeterx'],
      challengeCategories: ['perimeterx'],
    }),
    [],
  );
  // The same response as the old validator recorded it was quarantined as stale.
  assert.deepEqual(
    reasons(walmart, {
      httpStatus: 200,
      finalUrl: blockedUrl,
      redirectChain: [walmart.url, blockedUrl],
      outcome: 'redirected',
      challengeCategories: undefined,
    }),
    ['stale-assertion'],
  );
});

test('a CDN 403 carrying only another vendor presence signal is not a category change', () => {
  assert.deepEqual(reasons(ralphLauren, { observedCategories: ['akamai'], challengeCategories: [] }), []);
});

test('another vendor challenge page is a category change, and several are ambiguous', () => {
  const [changed] = validationPolicyDecisions(
    [ralphLauren],
    [eligible(ralphLauren.id)],
    [validation(ralphLauren, { observedCategories: ['akamai'], challengeCategories: ['akamai'] })],
  );
  assert.equal(changed.reasonCode, 'category-changed');
  assert.equal(changed.detail, 'Expected perimeterx; challenged by akamai');
  assert.deepEqual(
    reasons(ralphLauren, {
      observedCategories: ['akamai', 'cloudflare'],
      challengeCategories: ['akamai', 'cloudflare'],
    }),
    ['ambiguous-classification'],
  );
});

test('the expected vendor in front of another challenge is not a category change', () => {
  assert.deepEqual(
    reasons(ralphLauren, { observedCategories: ['akamai', 'perimeterx'], challengeCategories: ['akamai'] }),
    [],
  );
});

test('events recorded before challenge evidence keep the rule they were judged by', () => {
  assert.deepEqual(reasons(ralphLauren, { observedCategories: ['akamai'], challengeCategories: undefined }), [
    'category-changed',
  ]);
});
