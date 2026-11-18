import {
  applyBrowserReviewBatch,
  type BrowserPromotion,
  type BrowserQuarantine,
} from './apply-browser-review-batch.js';

const promotions: BrowserPromotion[] = [
  {
    targetId: 'crawlora-1a60db1d2ac781a5',
    finalUrl: 'https://www.newdirectionsaromatics.com/',
    assertion: {
      type: 'contains-text',
      value: 'New Directions Aromatics',
      source: 'curated',
    },
  },
  {
    targetId: 'crawlora-cloudflare-4162546155',
    finalUrl: 'https://www.beautylaunchpad.com/',
    assertion: { type: 'contains-text', value: 'Beauty Launchpad', source: 'document-title' },
  },
  {
    targetId: 'crawlora-cloudflare-193293faf1',
    finalUrl: 'https://www.eastwoodhomes.com/',
    assertion: {
      type: 'contains-text',
      value: 'Award-Winning New Construction Home Builder | Eastwood Homes',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-cloudflare-3870a3e19d',
    finalUrl: 'https://tica.org/',
    assertion: {
      type: 'contains-text',
      value: 'The International Cat Association',
      source: 'heading',
    },
  },
  {
    targetId: 'crawlora-cloudflare-51ed5ede3a',
    finalUrl: 'https://www.appliancefactoryparts.com/',
    assertion: { type: 'contains-text', value: 'Find Quality Grill Parts', source: 'heading' },
  },
  {
    targetId: 'crawlora-cloudflare-7b1eb55e14',
    finalUrl: 'https://kevinmd.com/',
    assertion: {
      type: 'contains-text',
      value: "KevinMD.com | Social media's leading physician voice",
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-cloudflare-e291fb8808',
    finalUrl: 'https://www.americamakes.us/',
    assertion: { type: 'contains-text', value: 'Home - America Makes', source: 'document-title' },
  },
  {
    targetId: 'crawlora-cloudflare-f28111276b',
    finalUrl: 'https://europeanlung.org/en/',
    assertion: { type: 'contains-text', value: 'European Lung Foundation', source: 'heading' },
  },
  {
    targetId: 'crawlora-cloudflare-94e42cf393',
    finalUrl: 'https://www.gwcca.org/',
    assertion: {
      type: 'contains-text',
      value: 'GWCCA-Georgia World Congress Center Authority',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-cloudflare-881f8ecd7d',
    finalUrl: 'https://www.berlin-hotel.pl/',
    assertion: {
      type: 'contains-text',
      value: 'Hotels, Apartments, Guesthouses - Germany',
      source: 'heading',
    },
  },
  {
    targetId: 'crawlora-cloudflare-d4bdeeac6f',
    finalUrl: 'https://www.used-line.com/',
    assertion: {
      type: 'contains-text',
      value: 'Discover the Global Marketplace for Used Test Equipment',
      source: 'heading',
    },
  },
  {
    targetId: 'crawlora-cloudflare-b01f740542',
    finalUrl: 'https://www.petswelcome.com/',
    assertion: {
      type: 'contains-text',
      value: 'Pet Friendly Road Trip Planner',
      source: 'heading',
    },
  },
  {
    targetId: 'crawlora-cloudflare-3bc80f6cad',
    finalUrl: 'https://www.coulterpartscenter.com/',
    assertion: {
      type: 'contains-text',
      value: 'Buy Discount Nissan Parts & Accessories | Coulter Nissan Parts',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-4ea71c376e52c09c',
    finalUrl: 'https://www.allegramarketingprint.com/',
    assertion: {
      type: 'contains-text',
      value: 'Print & Marketing Services | Allegra',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-9b0130181ca01d55',
    finalUrl: 'https://techpp.com/',
    assertion: {
      type: 'contains-text',
      value: 'TechPP - Technology Personalized',
      source: 'heading',
    },
  },
];

const quarantines: BrowserQuarantine[] = [
  {
    targetId: 'crawlora-e7b6d342d677a7af',
    finalUrl: 'https://www.gasworld.com/h2-view/',
    reasonCode: 'redirect-drift',
    detail: 'Browser review redirected across registrable domains from h2-view.com to gasworld.com.',
  },
  {
    targetId: 'crawlora-ec89c66eeae6ef3f',
    finalUrl: 'https://aupetitjardinet.com/',
    reasonCode: 'unsafe-content',
    detail: 'Browser review reached a Cloudflare interstitial warning that the target is suspected phishing.',
  },
];

await applyBrowserReviewBatch({
  reviewedAt: new Date('2026-10-07T22:15:00.000Z'),
  actor: 'codex-browser-review-2026-10-07',
  validatorVersion: 'manual-browser-review-v12',
  promotions,
  quarantines,
});
