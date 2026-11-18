import { applyBrowserReviewBatch, type BrowserPromotion } from './apply-browser-review-batch.js';

const promotions: BrowserPromotion[] = [
  {
    targetId: 'crawlora-datadome-f6d217537c',
    finalUrl: 'https://www.kurtgeiger.us/',
    assertion: {
      type: 'contains-text',
      value: 'Kurt Geiger | Designed In London',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-ec206db3837a624d',
    finalUrl: 'https://www.roadtechmarine.com.au/',
    assertion: {
      type: 'contains-text',
      value: 'Road Tech Marine | For the Boating, Caravanning & 4WD Enthusiast',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-f5762714db9e88fc',
    finalUrl: 'https://www.amway.com.mx/',
    assertion: {
      type: 'contains-text',
      value: 'Amway México | Compra Productos de Nutrición, Belleza y Hogar',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-fa3b6948f3',
    finalUrl: 'https://splashthat.com/',
    assertion: {
      type: 'contains-text',
      value: 'Event Marketing Platform | Splash',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-9aefee84607f935d',
    finalUrl: 'https://www.emedco.com/',
    assertion: {
      type: 'contains-text',
      value: 'Emedco: The World Leading Health and Safety Manufacturers | Emedco',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-b5dd3aadaa737032',
    finalUrl: 'https://www.beckersasc.com/',
    assertion: {
      type: 'contains-text',
      value: "Becker's ASC",
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-284f881f76',
    finalUrl: 'https://www.securimed.fr/',
    assertion: {
      type: 'contains-text',
      value: 'Securimed - Trousses de secours, matériel médical et secourisme',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-8992129afc',
    finalUrl: 'https://www.oogarden.de/de/de/',
    assertion: {
      type: 'contains-text',
      value: 'OOGarden : Gartenmöbel - Garten - Gartengestaltung - Terrasse',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-044865fbe319b844',
    finalUrl: 'https://www.tracteurpool.fr/',
    assertion: {
      type: 'contains-text',
      value: 'Le site internet français de matériel agricole - tracteurpool.fr',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-4c65804c48',
    finalUrl: 'https://exchangecelebration.com.au/',
    assertion: {
      type: 'contains-text',
      value: 'Home | Celebration',
      source: 'document-title',
    },
  },
];

await applyBrowserReviewBatch({
  reviewedAt: new Date('2026-10-07T21:15:00.000Z'),
  actor: 'codex-browser-review-2026-10-07',
  validatorVersion: 'manual-browser-review-v10',
  promotions,
  quarantines: [],
});
