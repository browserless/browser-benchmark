import { applyBrowserReviewBatch, type BrowserPromotion } from './apply-browser-review-batch.js';

const promotions: BrowserPromotion[] = [
  {
    targetId: 'crawlora-12bd5b59d74e1eb0',
    finalUrl: 'https://www.kasikornbank.com/en/personal',
    assertion: {
      type: 'contains-text',
      value: 'Welcome to Personal Banking - KASIKORNBANK',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-852cfb752b2a334c',
    finalUrl: 'https://www.zoro.com/',
    assertion: {
      type: 'contains-text',
      value: 'Zoro.com: Tools, Parts, and Supplies for Your Business',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-akamai-44b7eeaf75',
    finalUrl: 'https://4f.com.pl/',
    assertion: {
      type: 'contains-text',
      value: '4F - Sklep sportowy. Odzież, obuwie i akcesoria dla sportowców',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-bff32d041da8c210',
    finalUrl: 'https://www.mouser.lt/en/',
    assertion: {
      type: 'contains-text',
      value: 'Electronic Components Distributor - Mouser Electronics Lithuania',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-db2c328a1b9a513c',
    finalUrl: 'https://www.businesswire.com/',
    assertion: {
      type: 'contains-text',
      value: 'Press Release Distribution & Investor Relations Services | Business Wire',
      source: 'document-title',
    },
  },
];

await applyBrowserReviewBatch({
  reviewedAt: new Date('2026-10-07T20:45:00.000Z'),
  actor: 'codex-browser-review-2026-10-07',
  validatorVersion: 'manual-browser-review-v9',
  promotions,
  quarantines: [],
});
