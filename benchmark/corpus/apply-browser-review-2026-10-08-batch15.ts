import { applyBrowserReviewBatch, type BrowserPromotion } from './apply-browser-review-batch.js';

const promotions: BrowserPromotion[] = [
  {
    targetId: 'crawlora-c75e49dd591358a4',
    finalUrl: 'https://www.repairablevehicles.com/',
    assertion: {
      type: 'contains-text',
      value: 'RepairableVehicles.com | Harrisburg, SD',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-05af0fe5c3',
    finalUrl: 'https://www.quaytickets.com/',
    assertion: {
      type: 'contains-text',
      value: 'QuayTickets - Buy With Confidence.',
      source: 'heading',
    },
  },
  {
    targetId: 'crawlora-datadome-a8e9718b92',
    finalUrl: 'https://www.telecharge.com/',
    assertion: {
      type: 'contains-text',
      value: 'Broadway Tickets Direct from the Box Office | Telecharge',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-7e4be30310',
    finalUrl: 'https://www.mouser.fr/en/',
    assertion: {
      type: 'contains-text',
      value: 'Electronic Components Distributor - Mouser Electronics France',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-f025a6c23a',
    finalUrl: 'https://www.mouser.li/en/',
    assertion: {
      type: 'contains-text',
      value: 'Electronic Components Distributor - Mouser Electronics Liechtenstein',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-aceda5ae0e',
    finalUrl: 'https://www.agriaffaires.it/',
    assertion: {
      type: 'contains-text',
      value: 'Agriaffaires, annunci di macchine agricole usate e nuove',
      source: 'heading',
    },
  },
  {
    targetId: 'crawlora-datadome-cd485df4c7',
    finalUrl: 'https://www.maisonsdumonde.com/',
    assertion: {
      type: 'contains-text',
      value: 'Meuble, idée déco, canapé et luminaire | Maisons du Monde',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-d25f7815d1',
    finalUrl: 'https://www.amway.ca/',
    assertion: {
      type: 'contains-text',
      value: 'Start Your Own Business | Become an Amway IBO | Amway Canada',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-e6b1132f42',
    finalUrl: 'https://www.mightyape.com.au/ma/',
    assertion: {
      type: 'contains-text',
      value: 'MightyApe.com.au | Buy Games, Books, Toys, Hobbies & more',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-e7f0c8a5ce',
    finalUrl: 'https://www.grainger.com.mx/',
    assertion: {
      type: 'contains-text',
      value: 'Grainger México | Seguridad industrial y suministros MRO',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-fb17031199',
    finalUrl: 'https://www.obramat.es/',
    assertion: {
      type: 'contains-text',
      value: 'Obramat ❘ El Almacén de la Construcción y la Reforma',
      source: 'document-title',
    },
  },
];

await applyBrowserReviewBatch({
  reviewedAt: new Date('2026-10-08T06:15:00.000Z'),
  actor: 'codex-browser-review-2026-10-08',
  validatorVersion: 'manual-browser-review-v16',
  promotions,
  quarantines: [],
});
