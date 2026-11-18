import { applyBrowserReviewBatch, type BrowserPromotion } from './apply-browser-review-batch.js';

const promotions: BrowserPromotion[] = [
  {
    targetId: 'crawlora-datadome-69a0c661ff',
    finalUrl: 'https://www.jbl.com.br/',
    assertion: {
      type: 'contains-text',
      value: 'JBL Original | Frete Grátis',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-20072142e1',
    finalUrl: 'https://www.jbl.com.gt/',
    assertion: {
      type: 'contains-text',
      value: 'Tienda online oficial de JBL | ¡Altavoces, auriculares y más!',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-bae4967883',
    finalUrl: 'https://www.jbl.es/',
    assertion: {
      type: 'contains-text',
      value: 'Tienda oficial de JBL | ¡Altavoces, auriculares y más!',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-59b38765ba',
    finalUrl: 'https://www.sugarfina.com/',
    assertion: {
      type: 'contains-text',
      value: 'Sugarfina Online Candy Store | The Best Gourmet Candy',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-9fcf2066ed',
    finalUrl: 'https://shop.infinityspeakers.com/home',
    assertion: {
      type: 'contains-text',
      value: 'Official Infinity US store',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-95b9d09acb',
    finalUrl: 'https://www.kurtgeiger.mx/',
    assertion: {
      type: 'contains-text',
      value: 'Shoes, Heels, Sandals, Boots & Bags | Kurt Geiger',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-b6c753378f',
    finalUrl: 'https://www.interdiscount.ch/de',
    assertion: {
      type: 'contains-text',
      value: 'Interdiscount - Der Elektronik-Shop Nr. 1',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-b75ee8f8a8',
    finalUrl: 'https://www.ascp.org/',
    assertion: {
      type: 'contains-text',
      value: 'ASCP - American Society for Clinical Pathology',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-48ea5a7eb8dd3fdc',
    finalUrl: 'https://www.kelkoo.de/',
    assertion: {
      type: 'contains-text',
      value: 'Kelkoo - Preissuchmaschine, Onlineshopping, Preisvergleich',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-6e31fc3c339dedd0',
    finalUrl: 'https://www.sostariffe.it/',
    assertion: {
      type: 'contains-text',
      value: 'SOStariffe.it ti aiuta in un mare di offerte',
      source: 'heading',
    },
  },
  {
    targetId: 'crawlora-a1976cd6d2069fc7',
    finalUrl: 'https://www.intersport-rent.fr/fr',
    assertion: {
      type: 'contains-text',
      value: 'Location ski et snowboard en ligne - Intersport-rent',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-a659b3f6dad791d1',
    finalUrl: 'https://www.thefork.at/',
    assertion: {
      type: 'contains-text',
      value: 'Reserviere bei den besten Restaurants in Europa',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-b3562f3d6ca44476',
    finalUrl: 'https://www.musto.com/',
    assertion: {
      type: 'contains-text',
      value: 'Sailing & Outdoor Clothing | Musto Official Site',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-dc808a5b2e',
    finalUrl: 'https://www.jobagent.ch/',
    assertion: {
      type: 'contains-text',
      value: 'Alle Jobs der Schweiz auf einen Blick - jobagent.ch',
      source: 'document-title',
    },
  },
];

await applyBrowserReviewBatch({
  reviewedAt: new Date('2026-10-07T20:30:00.000Z'),
  actor: 'codex-browser-review-2026-10-07',
  validatorVersion: 'manual-browser-review-v8',
  promotions,
  quarantines: [],
});
