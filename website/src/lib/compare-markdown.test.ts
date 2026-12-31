import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildCompareIndexMarkdown, buildPairMarkdown, featureTablesMarkdown } from './compare-markdown';
import { parseFeatures } from './features';

const features = parseFeatures({
  schema_version: 1,
  areas: [
    {
      id: 'stealth',
      label: 'Stealth',
      features: [
        {
          id: 'stealth_mode',
          label: 'Stealth mode',
          description: 'Hardening against bot detection.',
          children: [{ id: 'stealth_fingerprint', label: 'Fingerprint spoofing' }],
        },
      ],
    },
  ],
  providers: {
    browserless: {
      products: [{ name: 'BaaS', description: 'Hosted browsers | over CDP.', source: 'https://example.com/baas' }],
      features: {
        stealth_mode: { status: 'yes', source: 'https://example.com/stealth', checked: '2026-12-20' },
        stealth_fingerprint: { status: 'limited', source: 'https://example.com/stealth', checked: '2026-12-20' },
      },
    },
    steel: { products: [], features: {} },
  },
});

describe('compare markdown', () => {
  it('lists sub-features in place of their parent, with Unknown for a missing entry', () => {
    const md = featureTablesMarkdown(features, ['browserless', 'steel']);
    assert.match(md, /### Stealth/);
    assert.doesNotMatch(md, /\| Stealth mode \|/);
    assert.match(md, /\| Stealth mode: Fingerprint spoofing \| Limited \| Unknown \|/);
  });

  it('builds a pair page without a shared run and escapes table pipes', () => {
    const plan = { free: 'Yes (Free)', entry: '$25 / month | annual', concurrency: 'Up to 100 \\' };
    const md = buildPairMarkdown({
      a: 'browserless',
      b: 'steel',
      title: 'Browserless vs Steel',
      url: 'https://example.com/compare/browserless-vs-steel/',
      summary: null,
      metrics: [],
      intro: null,
      matrixGuide: null,
      historyCaption: null,
      featureCaption: 'From each provider docs.',
      stealthIntro: 'Stealth mode: Unknown.',
      pick: {
        leads: ['No shared run yet.'],
        rows: [{ label: 'Bottom line', a: 'Unknown.', b: 'Unknown.' }],
      },
      faqs: [{ question: 'Which is faster?', answer: 'Not measured yet.', lead: 'Not measured yet.', bullets: [] }],
      tldr: [{ label: 'Plans', text: 'Both have a free tier.' }],
      features,
      planA: plan,
      planB: plan,
      planLists: { a: 'Free', b: 'Free' },
      pricingUpdated: '2026-12-01',
    });
    assert.match(md, /^# Browserless vs Steel: benchmark results, features and pricing/);
    assert.match(md, /Source: https:\/\/example\.com\/compare\/browserless-vs-steel\//);
    assert.match(md, /No published run has measured Browserless and Steel together yet\./);
    assert.match(md, /\*\*BaaS:\*\* Hosted browsers \| over CDP\./);
    assert.match(md, /Product lineup not added yet\./);
    assert.match(md, /\$25 \/ month \\\| annual/);
    // A trailing backslash is escaped, so it cannot escape the cell's closing pipe.
    assert.match(md, /\| Up to 100 \\\\ \|/);
    assert.match(md, /\*\*Which is faster\?\*\*/);
    assert.match(md, /## TL;DR\n\n- \*\*Plans:\*\* Both have a free tier\./);
    assert.match(
      md,
      /- Stealth mode: Fingerprint spoofing, Browserless: Limited\. Source: https:\/\/example\.com\/stealth, checked 2026-12-20\./,
    );
    assert.doesNotMatch(md, /, Steel: Unknown/);
    assert.match(md, /## Which should you pick\?/);
    assert.match(md, /\| Bottom line \| Unknown\. \| Unknown\. \|/);
  });

  it('builds the index with absolute comparison links and the full matrix', () => {
    const md = buildCompareIndexMarkdown({
      url: 'https://example.com/compare/',
      siteUrl: 'https://example.com',
      providers: ['browserless', 'steel'],
      pairs: [{ title: 'Browserless vs Steel', href: '/compare/browserless-vs-steel/' }],
      features,
    });
    assert.match(md, /- \[Browserless vs Steel\]\(https:\/\/example\.com\/compare\/browserless-vs-steel\/\)/);
    assert.match(md, /\| Feature \| Browserless \| Steel \|/);
    assert.match(md, /- \[Steel\]\(https:\/\/example\.com\/providers\/steel\/#features\)/);
    assert.doesNotMatch(md, /Notes:/);
  });
});
