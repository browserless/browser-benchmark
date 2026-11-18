import { applyBrowserReviewBatch, type BrowserPromotion } from './apply-browser-review-batch.js';

const promotions: BrowserPromotion[] = [
  {
    targetId: 'crawlora-500dadc95c289553',
    finalUrl: 'https://www.traktorpool.gr/',
    assertion: {
      type: 'contains-text',
      value: 'μεταχειρισμένα γεωργικά μηχανήματα - traktorpool.gr',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-564821555cc944cb',
    finalUrl: 'https://www.tractorpool.co.uk/',
    assertion: {
      type: 'contains-text',
      value: 'Used farm machinery - tractorpool.co.uk',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-f67181b6a3',
    finalUrl: 'https://www.traktorpool.hu/',
    assertion: {
      type: 'contains-text',
      value: 'használt mezőgazdasági gépek - traktorpool.hu',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-43d20bd145',
    finalUrl: 'https://www.mouser.com.tr/en/',
    assertion: {
      type: 'contains-text',
      value: 'Mouser Electronics - Electronic Components Distributor',
      source: 'heading',
    },
  },
  {
    targetId: 'crawlora-datadome-de7985cee4',
    finalUrl: 'https://www.mouser.ch/en/',
    assertion: {
      type: 'contains-text',
      value: 'Mouser Electronics - Electronic Components Distributor',
      source: 'heading',
    },
  },
  {
    targetId: 'crawlora-c445f4b373c4f775',
    finalUrl: 'https://exchangeyourcard.com.au/',
    assertion: {
      type: 'contains-text',
      value: 'Home | One4all Ultimate Gift Cards Exchange',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-0eebcf1d16',
    finalUrl: 'https://www.supercard.ch/de.html',
    assertion: {
      type: 'contains-text',
      value: 'Vorteile, Bons & Prämien – Supercard',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-e0e3b74fc49dd2b4',
    finalUrl: 'https://www.monarc.ca/hotel-reviews/',
    assertion: {
      type: 'contains-text',
      value: 'Search | Monarc.ca - hotel reviews for Canadian travellers',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-5d86c94cf2',
    finalUrl: 'https://busfor.by/',
    assertion: {
      type: 'contains-text',
      value: 'Купить билет на автобус онлайн в Беларуси',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-eb62349c478ef63c',
    finalUrl: 'https://busfor.ru/',
    assertion: {
      type: 'contains-text',
      value: 'Купить билет на автобус онлайн',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-2b0c99eec5',
    finalUrl: 'https://www.seloger.com/',
    assertion: {
      type: 'contains-text',
      value: 'Petites annonces immobilières | N°1 des sites 100% immo',
      source: 'document-title',
    },
  },
];

await applyBrowserReviewBatch({
  reviewedAt: new Date('2026-10-07T21:45:00.000Z'),
  actor: 'codex-browser-review-2026-10-07',
  validatorVersion: 'manual-browser-review-v11',
  promotions,
  quarantines: [],
});
