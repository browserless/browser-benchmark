import { createHash } from 'node:crypto';
import { applyBrowserReviewBatch, type BrowserPromotion } from './apply-browser-review-batch.js';
import {
  readDecisions,
  readEntries,
  readValidationEvents,
  writeDecisions,
  writeEntries,
  writeValidationEvents,
} from './io.js';
import {
  CORPUS_SCHEMA_VERSION,
  DECISION_SCHEMA_VERSION,
  VALIDATION_SCHEMA_VERSION,
  type ContentAssertion,
  type CorpusDecision,
  type CorpusEntry,
  type ValidationEvent,
} from './schema.js';

const sourceId = 'manual-cloudflare-discovery-2026-10-08';

type FreshTarget = {
  id: string;
  url: string;
  finalUrl: string;
  domain: string;
  industry: string;
  checkedAt: string;
  bodySha256: string;
  probeAssertion: ContentAssertion;
  browserAssertion: ContentAssertion;
};

const targets: FreshTarget[] = [
  {
    id: 'manual-cloudflare-itch-io-20261008',
    url: 'https://itch.io/',
    finalUrl: 'https://itch.io/',
    domain: 'itch.io',
    industry: 'gaming',
    checkedAt: '2026-10-08T15:32:31.319Z',
    bodySha256: '825223551db9a04ff3659e243346bf510b3eebd640fce2d4dd8bd59a45909fe6',
    probeAssertion: {
      type: 'contains-text',
      value: 'Download the latest indie games - itch.io',
      source: 'document-title',
    },
    browserAssertion: {
      type: 'contains-text',
      value: 'Download the latest indie games - itch.io',
      source: 'document-title',
    },
  },
  {
    id: 'manual-cloudflare-stackblitz-com-20261008',
    url: 'https://stackblitz.com/',
    finalUrl: 'https://stackblitz.com/',
    domain: 'stackblitz.com',
    industry: 'developer-tools',
    checkedAt: '2026-10-08T15:32:31.326Z',
    bodySha256: 'f7f5927f4650a9bf9f716ad967d90cfcee4e67984ae42b49a0370c52923dd347',
    probeAssertion: {
      type: 'contains-text',
      value: 'How product & engineering teams work together with AI',
      source: 'heading',
    },
    browserAssertion: {
      type: 'contains-text',
      value: 'StackBlitz | Instant Dev Environments | Click. Code. Done.',
      source: 'document-title',
    },
  },
  {
    id: 'manual-cloudflare-replit-com-20261008',
    url: 'https://replit.com/',
    finalUrl: 'https://replit.com/',
    domain: 'replit.com',
    industry: 'developer-tools',
    checkedAt: '2026-10-08T15:32:31.327Z',
    bodySha256: 'acb8ac174ac4e1746d1946430f723894aa456ba00239366df27b87fb0ceb7308',
    probeAssertion: { type: 'contains-text', value: 'What will you build?', source: 'heading' },
    browserAssertion: {
      type: 'contains-text',
      value: 'AI App and Website Builder | Replit',
      source: 'document-title',
    },
  },
  {
    id: 'manual-cloudflare-etherscan-io-20261008',
    url: 'https://etherscan.io/',
    finalUrl: 'https://etherscan.io/',
    domain: 'etherscan.io',
    industry: 'blockchain',
    checkedAt: '2026-10-08T15:32:31.328Z',
    bodySha256: '10ddf510748dba2ba718f8afec442e8e59bb96a75443cc5f2df835bbe6ddbc1d',
    probeAssertion: { type: 'contains-text', value: 'The Ethereum Blockchain Explorer', source: 'heading' },
    browserAssertion: {
      type: 'contains-text',
      value: 'Ethereum (ETH) Blockchain Explorer',
      source: 'document-title',
    },
  },
  {
    id: 'manual-cloudflare-opensea-io-20261008',
    url: 'https://opensea.io/',
    finalUrl: 'https://opensea.io/',
    domain: 'opensea.io',
    industry: 'blockchain',
    checkedAt: '2026-10-08T15:32:31.328Z',
    bodySha256: 'd8c4a37fc3d84ee63cb683af23dfeacc1d902aa479b366ba19783f0a7d78756b',
    probeAssertion: {
      type: 'contains-text',
      value: 'OpenSea, exchange everything — token trading and NFT marketplace',
      source: 'document-title',
    },
    browserAssertion: {
      type: 'contains-text',
      value: 'OpenSea, exchange everything — token trading and NFT marketplace',
      source: 'document-title',
    },
  },
  {
    id: 'manual-cloudflare-producthunt-com-20261008',
    url: 'https://www.producthunt.com/',
    finalUrl: 'https://www.producthunt.com/',
    domain: 'producthunt.com',
    industry: 'technology',
    checkedAt: '2026-10-08T15:32:31.328Z',
    bodySha256: '9ef0b6217e861ad8cbb0fd93ae2fd2743f66908a89e7aeb46efd48db975c5d86',
    probeAssertion: {
      type: 'contains-text',
      value: 'Product Hunt – The best new products in tech.',
      source: 'document-title',
    },
    browserAssertion: {
      type: 'contains-text',
      value: 'Product Hunt – The best new products in tech.',
      source: 'document-title',
    },
  },
  {
    id: 'manual-cloudflare-pastebin-com-20261008',
    url: 'https://pastebin.com/',
    finalUrl: 'https://pastebin.com/',
    domain: 'pastebin.com',
    industry: 'developer-tools',
    checkedAt: '2026-10-08T15:32:31.328Z',
    bodySha256: '0eb73956394d7cf6ace89dc5f528e6fd3fddf8c75edf5290e25f09a116f31fb7',
    probeAssertion: {
      type: 'contains-text',
      value: 'Pastebin.com - #1 paste tool since 2002!',
      source: 'document-title',
    },
    browserAssertion: {
      type: 'contains-text',
      value: 'Pastebin.com - #1 paste tool since 2002!',
      source: 'document-title',
    },
  },
  {
    id: 'manual-cloudflare-cloudflare-com-20261008',
    url: 'https://www.cloudflare.com/',
    finalUrl: 'https://www.cloudflare.com/',
    domain: 'cloudflare.com',
    industry: 'technology',
    checkedAt: '2026-10-08T15:32:31.328Z',
    bodySha256: '8d6dadaca6f4f99836a0e422e71beafaf5195402ed3b36b3947ec7e92afcbbc0',
    probeAssertion: {
      type: 'contains-text',
      value: 'Everything we learned from powering 20% of the Internet—yours by default',
      source: 'heading',
    },
    browserAssertion: {
      type: 'contains-text',
      value: 'Cloudflare: Build for the agent era',
      source: 'document-title',
    },
  },
  {
    id: 'manual-cloudflare-cal-com-20261008',
    url: 'https://cal.com/',
    finalUrl: 'https://cal.com/',
    domain: 'cal.com',
    industry: 'software',
    checkedAt: '2026-10-08T15:32:31.328Z',
    bodySha256: '191047693938994bc834f24ca532a44779a5750e0045695749b9bbdada8ae99e',
    probeAssertion: {
      type: 'contains-text',
      value: 'Cal.com | Scheduling Software for Online Bookings',
      source: 'document-title',
    },
    browserAssertion: {
      type: 'contains-text',
      value: 'Cal.com | Scheduling Software for Online Bookings',
      source: 'document-title',
    },
  },
  {
    id: 'manual-cloudflare-linear-app-20261008',
    url: 'https://linear.app/',
    finalUrl: 'https://linear.app/',
    domain: 'linear.app',
    industry: 'software',
    checkedAt: '2026-10-08T15:32:31.328Z',
    bodySha256: 'df761c46b2e7df815b8ff3bb9d8278cef776b81e1f71c5f1dfcdd2d3e9b916e6',
    probeAssertion: {
      type: 'contains-text',
      value: 'Linear – The system for product development',
      source: 'document-title',
    },
    browserAssertion: {
      type: 'contains-text',
      value: 'Linear – The system for product development',
      source: 'document-title',
    },
  },
  {
    id: 'manual-cloudflare-asana-com-20261008',
    url: 'https://asana.com/',
    finalUrl: 'https://asana.com/',
    domain: 'asana.com',
    industry: 'software',
    checkedAt: '2026-10-08T15:32:31.328Z',
    bodySha256: '3dcbf81d876934abeeee7787545ef7eefbcce926f00be318e371ab562f294125',
    probeAssertion: {
      type: 'contains-text',
      value: 'Work & Project Management for Human-Agent Teams • Asana',
      source: 'document-title',
    },
    browserAssertion: {
      type: 'contains-text',
      value: 'Work & Project Management for Human-Agent Teams • Asana',
      source: 'document-title',
    },
  },
  {
    id: 'manual-cloudflare-notion-com-20261008',
    url: 'https://www.notion.com/',
    finalUrl: 'https://www.notion.com/',
    domain: 'notion.com',
    industry: 'software',
    checkedAt: '2026-10-08T15:32:31.329Z',
    bodySha256: '171520b71c1bf06e531d248ce707ed6d3fa870d51975ec0bdc493d8ef4c84ef2',
    probeAssertion: {
      type: 'contains-text',
      value: 'Where teams and agents Think together.',
      source: 'heading',
    },
    browserAssertion: {
      type: 'contains-text',
      value: 'The AI workspace that works for you. | Notion',
      source: 'document-title',
    },
  },
  {
    id: 'manual-cloudflare-discord-com-20261008',
    url: 'https://discord.com/',
    finalUrl: 'https://discord.com/',
    domain: 'discord.com',
    industry: 'communications',
    checkedAt: '2026-10-08T15:32:31.329Z',
    bodySha256: '5bb9d8de5f21ec289a5f120f483af9f5640a69e565c674c9086da7ddcd0d9cd3',
    probeAssertion: { type: 'contains-text', value: 'Group chat that’s all fun & games', source: 'heading' },
    browserAssertion: {
      type: 'contains-text',
      value: 'Discord - Group Chat That’s All Fun & Games',
      source: 'document-title',
    },
  },
  {
    id: 'manual-cloudflare-gitlab-com-20261008',
    url: 'https://gitlab.com/',
    finalUrl: 'https://about.gitlab.com/',
    domain: 'gitlab.com',
    industry: 'developer-tools',
    checkedAt: '2026-10-08T15:32:31.329Z',
    bodySha256: '3bcfedc8767d042889b37402d61752b4d8fe2dc4129790e1e1ac9450985d9b31',
    probeAssertion: {
      type: 'contains-text',
      value: 'Speed you can trust, all the way to production',
      source: 'heading',
    },
    browserAssertion: {
      type: 'contains-text',
      value: 'GitLab - Speed with control for agentic software engineering',
      source: 'document-title',
    },
  },
  {
    id: 'manual-cloudflare-render-com-20261008',
    url: 'https://render.com/',
    finalUrl: 'https://render.com/',
    domain: 'render.com',
    industry: 'cloud-hosting',
    checkedAt: '2026-10-08T15:32:31.329Z',
    bodySha256: '4708df166028706c2fee0dec0ebc9840488855de26f55a83be4cde07aae0b404',
    probeAssertion: {
      type: 'contains-text',
      value: 'Your fastest path to production for',
      source: 'heading',
    },
    browserAssertion: {
      type: 'contains-text',
      value: 'Render | The cloud for builders',
      source: 'document-title',
    },
  },
  {
    id: 'manual-cloudflare-planetscale-com-20261008',
    url: 'https://planetscale.com/',
    finalUrl: 'https://planetscale.com/',
    domain: 'planetscale.com',
    industry: 'cloud-database',
    checkedAt: '2026-10-08T15:32:31.329Z',
    bodySha256: 'f49fb65faf5de74359799ef49be9094e3b482d0b50522cf8193733421fb7821f',
    probeAssertion: {
      type: 'contains-text',
      value: 'The world’s fastest and most scalable cloud databases',
      source: 'heading',
    },
    browserAssertion: {
      type: 'contains-text',
      value: 'PlanetScale - the world’s fastest and most scalable cloud hosting for Vitess, Neki, and Postgres',
      source: 'document-title',
    },
  },
  {
    id: 'manual-cloudflare-auth0-com-20261008',
    url: 'https://auth0.com/',
    finalUrl: 'https://auth0.com/',
    domain: 'auth0.com',
    industry: 'identity',
    checkedAt: '2026-10-08T15:32:31.329Z',
    bodySha256: '2c85d8d76f7b35829ec11e83d71694de650f8a7263939b22808a658c7c173317',
    probeAssertion: {
      type: 'contains-text',
      value: 'Secure AI Agent & User Authentication | Auth0',
      source: 'document-title',
    },
    browserAssertion: {
      type: 'contains-text',
      value: 'Secure AI Agent & User Authentication | Auth0',
      source: 'document-title',
    },
  },
];

function id(prefix: string, ...parts: string[]): string {
  return `${prefix}-${createHash('sha256').update(parts.join(':')).digest('hex').slice(0, 20)}`;
}

const entries: CorpusEntry[] = targets.map((target) => ({
  schemaVersion: CORPUS_SCHEMA_VERSION,
  id: target.id,
  url: target.url,
  domain: target.domain,
  category: 'cloudflare',
  mechanisms: ['bot-management', 'waf'],
  pageType: 'homepage',
  industry: target.industry,
  assertion: null,
  classificationConfidence: 'high',
  classificationEvidence: [
    {
      type: 'manual',
      value: 'Provider-neutral HTTP validation observed Cloudflare.',
      sourceId,
      observedAt: target.checkedAt,
    },
  ],
  provenance: [{ sourceId, sourceRecordId: target.url, firstSeenAt: target.checkedAt }],
  note: 'Manually sourced to complete the 1,000-target corpus; independently browser-reviewed.',
}));

const categoryEvents: ValidationEvent[] = targets.map((target) => ({
  schemaVersion: VALIDATION_SCHEMA_VERSION,
  id: id('validation', target.id, target.checkedAt),
  targetId: target.id,
  validatorVersion: 'provider-neutral-http-v2',
  result: {
    checkedAt: target.checkedAt,
    finalUrl: target.finalUrl,
    redirectChain: target.url === target.finalUrl ? [target.url] : [target.url, target.finalUrl],
    httpStatus: 200,
    observedCategories: ['cloudflare'],
    assertionPresent: null,
    authenticationDetected: false,
    paywallDetected: false,
    assertionCandidate: target.probeAssertion,
    outcome: target.url === target.finalUrl ? 'reachable' : 'redirected',
    error: null,
    bodySha256: target.bodySha256,
  },
}));

const candidateDecisions: CorpusDecision[] = targets.map((target) => ({
  schemaVersion: DECISION_SCHEMA_VERSION,
  id: id('decision', target.id, target.checkedAt, 'candidate'),
  targetId: target.id,
  decidedAt: target.checkedAt,
  status: 'candidate',
  reasonCode: null,
  detail: 'Manually sourced candidate awaiting rendered-content review.',
  actor: 'codex-browser-review-2026-10-08',
  validationIds: [],
}));

async function ensureCandidateEvidence(): Promise<void> {
  const [existingEntries, existingDecisions, existingEvents] = await Promise.all([
    readEntries('benchmark/corpus/data/entries.ndjson'),
    readDecisions('benchmark/corpus/state/decisions.ndjson'),
    readValidationEvents('benchmark/corpus/validation/events.ndjson'),
  ]);
  const entryIds = new Set(existingEntries.map(({ id: entryId }) => entryId));
  const entryUrls = new Map(existingEntries.map(({ id: entryId, url }) => [url, entryId]));
  for (const entry of entries) {
    const existingUrlOwner = entryUrls.get(entry.url);
    if (existingUrlOwner && existingUrlOwner !== entry.id) {
      throw new Error(`${entry.url} already belongs to ${existingUrlOwner}`);
    }
    const existing = existingEntries.find(({ id: entryId }) => entryId === entry.id);
    if (existing && (existing.url !== entry.url || existing.category !== entry.category)) {
      throw new Error(`${entry.id} exists with conflicting target facts`);
    }
  }
  const decisionIds = new Set(existingDecisions.map(({ id: decisionId }) => decisionId));
  const eventIds = new Set(existingEvents.map(({ id: eventId }) => eventId));
  await Promise.all([
    writeEntries('benchmark/corpus/data/entries.ndjson', [
      ...existingEntries,
      ...entries.filter(({ id: entryId }) => !entryIds.has(entryId)),
    ]),
    writeDecisions('benchmark/corpus/state/decisions.ndjson', [
      ...existingDecisions,
      ...candidateDecisions.filter(({ id: decisionId }) => !decisionIds.has(decisionId)),
    ]),
    writeValidationEvents('benchmark/corpus/validation/events.ndjson', [
      ...existingEvents,
      ...categoryEvents.filter(({ id: eventId }) => !eventIds.has(eventId)),
    ]),
  ]);
}

const promotions: BrowserPromotion[] = targets.map((target) => ({
  targetId: target.id,
  finalUrl: target.finalUrl,
  assertion: target.browserAssertion,
}));

await ensureCandidateEvidence();
await applyBrowserReviewBatch({
  reviewedAt: new Date('2026-10-08T15:40:00.000Z'),
  actor: 'codex-browser-review-2026-10-08',
  validatorVersion: 'manual-browser-review-v19',
  promotions,
  quarantines: [],
});
