import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildSummary } from './aggregate';
import { allPairs, pairRuns } from './compare';
import { pairMetrics, pairTldr } from './compare-copy';
import { loadFeatures, parseFeatures } from './features';
import { loadPricing, loadTrack1Releases, preferredTrack1Run } from './loader';
import { providersAcrossRuns } from './provider-profile';

const entry = (status: string) => ({ status, source: 'https://example.com/docs', checked: '2026-12-01' });

const features = parseFeatures({
  schema_version: 1,
  areas: [
    {
      id: 'stealth',
      label: 'Stealth',
      features: [
        { id: 'proxies', label: 'Residential proxies', description: 'Built-in proxies.' },
        {
          id: 'captcha_solving',
          label: 'CAPTCHA solving',
          description: 'Built-in solving.',
          children: [
            { id: 'captcha_hcaptcha', label: 'hCaptcha' },
            { id: 'captcha_turnstile', label: 'Cloudflare Turnstile' },
          ],
        },
        { id: 'extensions', label: 'Browser extensions', description: 'Load extensions.' },
      ],
    },
  ],
  providers: {
    browserless: {
      products: [],
      features: {
        proxies: entry('yes'),
        captcha_hcaptcha: entry('yes'),
        captcha_turnstile: entry('limited'),
        extensions: entry('yes'),
      },
    },
    steel: {
      products: [],
      features: { proxies: entry('yes'), captcha_hcaptcha: entry('no'), captcha_turnstile: entry('no') },
    },
  },
});

const noPlans = { free: '--', entry: '--', concurrency: 'Not published' };

describe('pair TL;DR', () => {
  it('counts confirmed differences, names sub-features with their parent, and keeps Unknown apart', () => {
    const tldr = pairTldr({
      summary: null,
      metrics: [],
      features,
      a: 'browserless',
      b: 'steel',
      planA: { free: 'Yes (Free)', entry: '$35 / month (Starter)', concurrency: 'Up to 10' },
      planB: noPlans,
    });
    const byLabel = Object.fromEntries(tldr.map((item) => [item.label, item.text]));
    assert.equal(byLabel.Benchmark, 'No published run has measured Browserless and Steel together yet.');
    assert.equal(
      byLabel.Features,
      'Both offer 1 of the 4 features listed. Only Browserless offers CAPTCHA solving (hCaptcha) and CAPTCHA solving (Cloudflare Turnstile). 1 is not confirmed yet for one or both.',
    );
    assert.equal(
      byLabel.Plans,
      'Browserless has a free tier; paid plans start at $35 / month (Starter). Steel has no plans in the pricing snapshot yet.',
    );
  });

  it('states each side for every published pair without naming an overall winner', () => {
    const runs = loadTrack1Releases();
    const pricing = loadPricing();
    const real = loadFeatures();
    for (const [a, b] of allPairs(providersAcrossRuns(runs))) {
      const selected = preferredTrack1Run(pairRuns(runs, a, b));
      const summary = selected ? buildSummary([selected], pricing) : null;
      const tldr = pairTldr({
        summary,
        metrics: summary ? pairMetrics(summary, a, b) : [],
        features: real,
        a,
        b,
        planA: noPlans,
        planB: noPlans,
      });
      assert.deepEqual(
        tldr.map((item) => item.label),
        ['Benchmark', 'Features', 'Plans'],
      );
      for (const { text } of tldr) {
        assert.equal(text.includes('\u2014'), false, text);
        assert.equal(/winner|overall/i.test(text), false, text);
      }
    }
  });
});
