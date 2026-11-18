import {
  applyBrowserReviewBatch,
  type BrowserPromotion,
  type BrowserQuarantine,
} from './apply-browser-review-batch.js';

const promotions: BrowserPromotion[] = [
  {
    targetId: 'crawlora-df89c865bfc4651b',
    finalUrl: 'https://www.realself.com/',
    assertion: {
      type: 'contains-text',
      value: 'RealSelf | Plastic Surgery Reviews, Photos & Verified Doctors',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-perimeterx-2f2874d2de',
    finalUrl: 'https://www.valofe.com/',
    assertion: { type: 'contains-text', value: 'VALOFE Company', source: 'document-title' },
  },
  {
    targetId: 'crawlora-perimeterx-75930e1b5e',
    finalUrl: 'https://www.solvay.com/en/',
    assertion: {
      type: 'contains-text',
      value: 'We are essential chemistry, making progress possible for generations | Solvay',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-20e1fe52efbe0aaa',
    finalUrl: 'https://www.newsnationnow.com/',
    assertion: {
      type: 'contains-text',
      value: 'NewsNation - Unbiased US News, Breaking News, Headlines & Video',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-6d6f02233887513f',
    finalUrl: 'https://www.auspreiser.at/',
    assertion: {
      type: 'contains-text',
      value: "Auspreiser.at - Ihr g'scheiter Preisvergleich für Österreich",
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-9a70eb23c47badb5',
    finalUrl: 'https://www.hosteurope.de/',
    assertion: {
      type: 'contains-text',
      value: 'Von Domains bis Server: Günstige Lösungen für Ihren Erfolg',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-akamai-1d53cdc841',
    finalUrl: 'https://www.fendi.com/us-en/',
    assertion: {
      type: 'contains-text',
      value: 'FENDI US Official Site | Luxury Bags, RTW, Shoes & Accessories',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-akamai-7f05916165',
    finalUrl: 'https://www.lovehoney.com/',
    assertion: {
      type: 'contains-text',
      value: 'Lovehoney™ Official Store | Shop Adult Sex Toys and Lingerie',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-akamai-c3a3403abf',
    finalUrl: 'https://www.cleverdeals.de/de/',
    assertion: {
      type: 'contains-text',
      value: 'cleverdeals - sicher. günstig. kauf ich.',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-bbda12e34dd2244b',
    finalUrl: 'https://www.massimodutti.com/',
    assertion: {
      type: 'contains-text',
      value: 'Massimo Dutti | Select Your Market and Language',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-ee440a11998b94e4',
    finalUrl: 'https://www.bobbibrown.jp/',
    assertion: {
      type: 'contains-text',
      value: 'ボビイ ブラウン Bobbi Brown 公式 オンライン ショップ',
      source: 'document-title',
    },
  },
];

const quarantines: BrowserQuarantine[] = [
  {
    targetId: 'crawlora-akamai-0230951434',
    finalUrl: 'https://www.bmo.com/en-us/main/personal/',
    reasonCode: 'redirect-drift',
    detail: 'Browser review redirected across registrable domains from bmoharris.com to bmo.com.',
  },
  {
    targetId: 'crawlora-akamai-220d9dad56',
    finalUrl: 'https://www.salesforce.com/404/',
    reasonCode: 'redirect-drift',
    detail: 'Browser review redirected across registrable domains from force.com to a Salesforce 404 page.',
  },
  {
    targetId: 'crawlora-akamai-2f0a2ccd31',
    finalUrl: 'https://www.thousandeyes.com/product/connected-devices/',
    reasonCode: 'redirect-drift',
    detail: 'Browser review redirected across registrable domains from samknows.com to thousandeyes.com.',
  },
  {
    targetId: 'crawlora-akamai-2cbfd0438e',
    finalUrl: 'https://www.intitleclosing.com/intitle/',
    reasonCode: 'authentication-required',
    detail: 'Browser review redirected to a sign-in-only Intitle application.',
    authenticationDetected: true,
  },
  {
    targetId: 'crawlora-akamai-48fea01724',
    finalUrl: 'https://www.pearson.com/en-us',
    reasonCode: 'redirect-drift',
    detail: 'Browser review redirected across registrable domains from pearsoned.com to pearson.com.',
  },
  {
    targetId: 'crawlora-akamai-5a6aec3aad',
    finalUrl: 'https://www.skymark.co.jp/ja/',
    reasonCode: 'redirect-drift',
    detail: 'Browser review redirected across registrable domains from skymark.jp to skymark.co.jp.',
  },
  {
    targetId: 'crawlora-akamai-7286fff24d',
    finalUrl: 'https://www.nba.com/timberwolves/',
    reasonCode: 'redirect-drift',
    detail: 'Browser review redirected across registrable domains from timberwolves.com to nba.com.',
  },
  {
    targetId: 'crawlora-akamai-a87d701671',
    finalUrl: 'https://www.etihad.com/en-us/',
    reasonCode: 'redirect-drift',
    detail: 'Browser review redirected across registrable domains from etihadairways.com to etihad.com.',
  },
  {
    targetId: 'crawlora-akamai-ddde5b7636',
    finalUrl: 'https://www.disneystore.com/disney-baby/',
    reasonCode: 'redirect-drift',
    detail: 'Browser review redirected across registrable domains from disneybaby.com to disneystore.com.',
  },
  {
    targetId: 'crawlora-akamai-f6cc233c69',
    finalUrl: 'https://www.sunlifeconnect.com/slconnect/login/',
    reasonCode: 'authentication-required',
    detail: 'Browser review found a login-only page for Sun Life Connect.',
    authenticationDetected: true,
  },
];

await applyBrowserReviewBatch({
  reviewedAt: new Date('2026-10-07T19:00:00.000Z'),
  actor: 'codex-browser-review-2026-10-07',
  validatorVersion: 'manual-browser-review-v5',
  promotions,
  quarantines,
});
