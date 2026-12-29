import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildSummary } from './aggregate';
import { allPairs, pairRuns, pairTitle } from './compare';
import { pairFaq } from './compare-copy';
import {
  captchaFaqAnswer,
  copyBlockText,
  featureSourcingCaption,
  pairIntro,
  pairPickSection,
  planListCompact,
  stealthIntro,
} from './compare-page-copy';
import { loadFeatures, parseFeatures } from './features';
import { loadPricing, loadTrack1Releases, preferredTrack1Run } from './loader';
import { providersAcrossRuns } from './provider-profile';
import { compareIndexStructuredData, comparePairStructuredData } from './structured-data';

function generatedStrings(a: string, b: string): string[] {
  const runs = loadTrack1Releases();
  const pricing = loadPricing();
  const features = loadFeatures();
  const selected = preferredTrack1Run(pairRuns(runs, a, b));
  const summary = selected ? buildSummary([selected], pricing) : null;
  const plansA = pricing?.plans[a] ?? [];
  const plansB = pricing?.plans[b] ?? [];
  const pick = pairPickSection({ summary, features, a, b, plansA, plansB });
  return [
    pairIntro(features, a, b),
    featureSourcingCaption(),
    copyBlockText(stealthIntro(features, a, b)),
    ...pick.leads,
    ...pick.rows.flatMap((row) => [row.a, row.b]),
    ...pairFaq(summary, features, a, b, plansA, plansB).flatMap((faq) => [faq.question, faq.answer]),
  ];
}

describe('pair page generated copy', () => {
  it('states Browserbase and Browserless results per condition and keeps existing FAQ questions', () => {
    const runs = loadTrack1Releases();
    const pricing = loadPricing();
    const features = loadFeatures();
    const selected = preferredTrack1Run(pairRuns(runs, 'browserbase', 'browserless'));
    assert.ok(selected);
    const summary = buildSummary([selected], pricing);
    const faqs = pairFaq(
      summary,
      features,
      'browserbase',
      'browserless',
      pricing?.plans.browserbase,
      pricing?.plans.browserless,
    );
    assert.deepEqual(
      faqs.map((faq) => faq.question),
      [
        'Which gets through protected sites more often, Browserbase or Browserless?',
        'Is Browserbase faster than Browserless?',
        'Which is more reliable, Browserbase or Browserless?',
        'Which is cheaper, Browserbase or Browserless?',
        'Do Browserbase and Browserless solve CAPTCHAs?',
        'Which is better for large-scale browser automation workflows?',
        'How do I choose between Browserbase and Browserless?',
      ],
    );
    const bypass = faqs[0].answer;
    assert.match(bypass, /93\.7%/);
    assert.match(bypass, /78\.1%/);
    assert.match(bypass, /1 session/);
    assert.match(bypass, /5 concurrent sessions/);
    const speed = faqs[1].answer;
    assert.match(speed, /1,452 ms/);
    assert.match(speed, /1,604 ms/);
    assert.doesNotMatch(speed, /s ms/);
    assert.match(speed, /baseline sites/);
    assert.match(speed, /antibot-protected sites/);
    const reliability = faqs[2].answer;
    assert.match(reliability, /0\.0%/);
    assert.match(reliability, /2\.9%/);
    assert.match(reliability, /baseline sites at 1 session/);
    assert.match(reliability, /antibot-protected sites at 1 session/);
    const captcha = faqs[4].answer;
    assert.match(captcha, /Browserless: CAPTCHA solving Yes/);
    assert.match(captcha, /Browserbase: CAPTCHA solving Yes[\s\S]*hCaptcha Unknown/);
    assert.match(captcha, /Browserbase: CAPTCHA solving Yes[\s\S]*Turnstile Unknown/);
    assert.doesNotMatch(captcha, /not fully documented/);
  });

  it('keeps Unknown wording, avoids em dashes, and does not name an overall winner', () => {
    const runs = loadTrack1Releases();
    for (const [a, b] of allPairs(providersAcrossRuns(runs))) {
      for (const text of generatedStrings(a, b)) {
        assert.equal(text.includes('\u2014'), false, text);
        assert.equal(/non-negotiable|overall winner|wins on/i.test(text), false, text);
        assert.doesNotMatch(text, /\ds ms/);
      }
    }
  });

  it('writes Unknown when a feature entry is missing', () => {
    const features = parseFeatures({
      schema_version: 1,
      areas: [
        {
          id: 'stealth',
          label: 'Stealth and access',
          features: [{ id: 'captcha_solving', label: 'CAPTCHA solving', description: 'Built-in solving.' }],
        },
      ],
      providers: {
        steel: { products: [], features: {} },
        kernel: { products: [], features: {} },
      },
    });
    const text = copyBlockText(captchaFaqAnswer(features, 'steel', 'kernel'));
    assert.match(text, /Steel: CAPTCHA solving Unknown/);
    assert.match(text, /Kernel: CAPTCHA solving Unknown[\s\S]*hCaptcha Unknown/);
    assert.doesNotMatch(text, / No/);
  });

  it('lists each provider plan from the pricing snapshot', () => {
    const pricing = loadPricing();
    assert.equal(
      planListCompact(pricing?.plans.browserbase ?? []),
      'Free, Developer, Startup and Scale (custom price)',
    );
    assert.equal(
      planListCompact(pricing?.plans.browserless ?? []),
      'Free, Prototyping (billed annually), Starter (billed annually), Scale (billed annually) and Enterprise (custom price)',
    );
    assert.doesNotMatch(featureSourcingCaption(), /plans:/);
  });

  it('keeps the bot detection section to a lead and short status bullets', () => {
    const block = stealthIntro(loadFeatures(), 'browserbase', 'browserless');
    assert.equal(block.bullets.length, 4);
    assert.match(block.lead, /Stealth mode, proxies and CAPTCHA solving/);
    assert.match(block.bullets.join(' '), /Browserbase Yes/);
    assert.match(block.bullets.join(' '), /Browserless Yes/);
    assert.doesNotMatch(copyBlockText(block), /Stealth routes/);
  });
});

describe('compare structured data', () => {
  it('builds hub CollectionPage, ItemList, breadcrumb, organization and feature dataset', () => {
    const data = compareIndexStructuredData({
      title: 'Compare Cloud Browser Providers | Cloud Browser Benchmark',
      description: 'Head-to-head comparisons.',
      pairs: [
        {
          name: pairTitle('browserbase', 'browserless'),
          url: 'https://example.com/compare/browserbase-vs-browserless/',
        },
      ],
      featureChecked: '2026-12-23',
    });
    const parsed = JSON.parse(JSON.stringify(data)) as { '@graph': { '@type': string }[] };
    const types = parsed['@graph'].map((node) => node['@type']);
    assert.deepEqual(types, ['CollectionPage', 'BreadcrumbList', 'Organization', 'Dataset']);
    const page = parsed['@graph'][0] as unknown as {
      mainEntity: { '@type': string; itemListElement: { name: string }[] };
      publisher: { name: string };
    };
    assert.equal(page.mainEntity['@type'], 'ItemList');
    assert.equal(page.mainEntity.itemListElement[0].name, 'Browserbase vs Browserless');
    assert.equal(page.publisher.name, 'Browserless');
    const dataset = parsed['@graph'][3] as unknown as { dateModified: string; measurementTechnique: string };
    assert.equal(dataset.dateModified, '2026-12-23');
    assert.match(dataset.measurementTechnique, /checked/);
  });

  it('builds pair FAQ, software, dataset and organization nodes from the visible answers', () => {
    const data = comparePairStructuredData({
      title: 'Browserbase vs Browserless | Cloud Browser Benchmark',
      description: 'Browserbase vs Browserless.',
      pageUrl: 'https://example.com/compare/browserbase-vs-browserless/',
      pairTitle: 'Browserbase vs Browserless',
      faqs: [
        {
          question: 'Is Browserbase faster than Browserless?',
          answer: 'On baseline sites at 1 session, Browserbase measured 1,604 ms.',
        },
      ],
      providers: [
        { name: 'Browserbase', url: 'https://example.com/providers/browserbase/', price: 0.12 },
        { name: 'Browserless', url: 'https://example.com/providers/browserless/', price: null },
      ],
      runDate: '2026-10-20',
    });
    const parsed = JSON.parse(JSON.stringify(data)) as {
      '@graph': Array<{
        '@type': string;
        name?: string;
        datePublished?: string;
        offers?: { price: number };
        mainEntity?: { name: string; acceptedAnswer: { text: string } }[];
      }>;
    };
    const types = parsed['@graph'].map((node) => node['@type']);
    assert.deepEqual(types, [
      'WebPage',
      'BreadcrumbList',
      'FAQPage',
      'Organization',
      'SoftwareApplication',
      'SoftwareApplication',
      'Dataset',
    ]);
    const faq = parsed['@graph'][2];
    assert.equal(
      faq.mainEntity?.[0]?.acceptedAnswer.text,
      'On baseline sites at 1 session, Browserbase measured 1,604 ms.',
    );
    assert.equal(parsed['@graph'][4].offers?.price, 0.12);
    assert.equal(parsed['@graph'][5].offers, undefined);
    assert.equal(parsed['@graph'][6].datePublished, '2026-10-20');
  });
});
