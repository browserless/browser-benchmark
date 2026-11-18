import { applyBrowserReviewBatch, type BrowserPromotion } from './apply-browser-review-batch.js';

const promotions: BrowserPromotion[] = [
  {
    targetId: 'crawlora-b66a293309daacbe',
    finalUrl: 'https://www.bergdorfgoodman.com/',
    assertion: {
      type: 'contains-text',
      value: 'Bergdorf Goodman | The Iconic Luxury Department Store',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-469c33120f3dba7d',
    finalUrl: 'https://www.machineryzone.com.tr/',
    assertion: {
      type: 'contains-text',
      value: 'Machineryzone, yeni ve ikinci el iş donanımı ilanları',
      source: 'heading',
    },
  },
  {
    targetId: 'crawlora-785005126caefa47',
    finalUrl: 'https://www.giftcardstore.nl/',
    assertion: {
      type: 'contains-text',
      value: 'De Perfecte Cadeaukaart voor Elke Gelegenheid - Fysiek of Digitaal!',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-6215c4757d',
    finalUrl: 'https://www.one4all.ie/',
    assertion: {
      type: 'contains-text',
      value: 'One4all Multi-store Gift Cards | Spend with 1000s of Brands | One4all',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-a5df4534ea',
    finalUrl: 'https://www.select-your-reward.ie/',
    assertion: { type: 'contains-text', value: 'Home | Select', source: 'document-title' },
  },
  {
    targetId: 'crawlora-datadome-decf333375',
    finalUrl: 'https://www.fashioncadeau.nl/',
    assertion: { type: 'contains-text', value: 'Home | FashionCadeau', source: 'document-title' },
  },
  {
    targetId: 'crawlora-datadome-b0b4b9fbfb',
    finalUrl: 'https://cgappliances.com/',
    assertion: { type: 'contains-text', value: 'CG Appliance', source: 'document-title' },
  },
  {
    targetId: 'crawlora-datadome-c3f7d350f5',
    finalUrl: 'https://www.promoneuve.fr/',
    assertion: {
      type: 'contains-text',
      value: "Voiture neuve jusqu'à -50 % moins chère sur Promoneuve",
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-a773878e5f',
    finalUrl: 'https://rubix.com/',
    assertion: {
      type: 'contains-text',
      value: 'RUBIX Industrial Supply: Europe’s MRO suppliers & distribution network',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-5ad6d3bac8',
    finalUrl: 'https://myaeon2go.com/',
    assertion: { type: 'contains-text', value: 'myAEON2go', source: 'document-title' },
  },
  {
    targetId: 'crawlora-datadome-d29b0a23be',
    finalUrl: 'https://www.viajanet.com.br/',
    assertion: {
      type: 'contains-text',
      value: 'ViajaNet - Agência de viagens líder no Brasil',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-77aec589fd',
    finalUrl: 'https://www.bestday.com.mx/',
    assertion: {
      type: 'contains-text',
      value: 'Best Day - Agencia de Viajes: Vuelos, hoteles, paquetes',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-7b3d0138d1',
    finalUrl: 'https://www.viajesfalabella.com.co/',
    assertion: { type: 'contains-text', value: 'Viajes Falabella', source: 'document-title' },
  },
  {
    targetId: 'crawlora-3af454d794bf4aeb',
    finalUrl: 'https://www.rewards-screwfix.com/',
    assertion: {
      type: 'contains-text',
      value: 'Turn your Select Codes into big-name eGifts and gift cards',
      source: 'heading',
    },
  },
  {
    targetId: 'crawlora-datadome-59fec99220',
    finalUrl: 'https://www.natwestgroupovations-redeem.co.uk/',
    assertion: { type: 'contains-text', value: 'Welcome to Ovations Redeem Online', source: 'heading' },
  },
  {
    targetId: 'crawlora-c84c2d1c9cb639e4',
    finalUrl: 'https://www.lacentrale.fr/',
    assertion: {
      type: 'contains-text',
      value: 'La Centrale - Voiture occasion - Annonces auto',
      source: 'document-title',
    },
  },
];

await applyBrowserReviewBatch({
  reviewedAt: new Date('2026-10-08T07:00:00.000Z'),
  actor: 'codex-browser-review-2026-10-08',
  validatorVersion: 'manual-browser-review-v17',
  promotions,
  quarantines: [],
});
