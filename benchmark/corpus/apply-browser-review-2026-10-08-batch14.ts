import { applyBrowserReviewBatch, type BrowserPromotion } from './apply-browser-review-batch.js';

const promotions: BrowserPromotion[] = [
  {
    targetId: 'crawlora-b592b9c8f737f774',
    finalUrl: 'https://sicnoticias.pt/',
    assertion: {
      type: 'contains-text',
      value: 'SIC Notícias | tv • web • app',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-0c665affb3',
    finalUrl: 'https://famashow.pt/',
    assertion: {
      type: 'contains-text',
      value: 'Notícias de Famosos, Realeza, Lifestyle e Atualidades',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-dff902e72178fdf5',
    finalUrl: 'https://www.tah.de/',
    assertion: { type: 'contains-text', value: 'Täglicher Anzeiger Holzminden', source: 'document-title' },
  },
  {
    targetId: 'crawlora-8c513859b987eb0a',
    finalUrl: 'https://travelhost.com/',
    assertion: { type: 'contains-text', value: 'TravelHost', source: 'document-title' },
  },
  {
    targetId: 'crawlora-8cbb405ab5322b24',
    finalUrl: 'https://elementaryschools.org/',
    assertion: {
      type: 'contains-text',
      value: 'Elementary Schools .org - list of private elementary schools and public elementary schools',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-fc107402dd',
    finalUrl: 'https://www.allareacodes.com/',
    assertion: {
      type: 'contains-text',
      value: 'Area codes locator - Area code lookup by number or city',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-68201fa7031501fb',
    finalUrl: 'https://www.epj.org/',
    assertion: { type: 'contains-text', value: 'About EPJ', source: 'heading' },
  },
  {
    targetId: 'crawlora-fd666cb3c7f58f39',
    finalUrl: 'https://www.epj-conferences.org/',
    assertion: { type: 'contains-text', value: 'EPJ Web of Conferences', source: 'document-title' },
  },
  {
    targetId: 'crawlora-2ec579d4cd753ab2',
    finalUrl: 'https://www.anyplaceamerica.com/',
    assertion: {
      type: 'contains-text',
      value: 'Topo Maps, Points of Interests and Places to Visit',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-d05507f742',
    finalUrl: 'https://www.displays2go.com/',
    assertion: {
      type: 'contains-text',
      value: 'Signage, Trade Show Displays & Retail Fixtures | Displays2Go',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-a4aecb1bda',
    finalUrl: 'https://www.scuba.com/',
    assertion: {
      type: 'contains-text',
      value: 'Scuba Gear, Snorkeling & Underwater Gear & Equipment | Scuba',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-bdc20a6a61',
    finalUrl: 'https://www.editus.lu/fr',
    assertion: {
      type: 'contains-text',
      value: 'Editus | Annuaire & Pages Jaunes Luxembourg',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-3185f056f807d6fa',
    finalUrl: 'https://www.spectrumchemical.com/',
    assertion: { type: 'contains-text', value: 'Spectrum Chemical Home', source: 'document-title' },
  },
  {
    targetId: 'crawlora-5d98d2fac24fd797',
    finalUrl: 'https://www.educationalinsights.com/',
    assertion: {
      type: 'contains-text',
      value: 'Educational Insights® | Educational Games and Toys for All Ages',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-cb471121b9afb747',
    finalUrl: 'https://www.extendedstayamerica.com/',
    assertion: {
      type: 'contains-text',
      value: 'Affordable Short & Long-Term Hotels & Suites | Extended Stay America',
      source: 'document-title',
    },
  },
];

await applyBrowserReviewBatch({
  reviewedAt: new Date('2026-10-08T05:30:00.000Z'),
  actor: 'codex-browser-review-2026-10-08',
  validatorVersion: 'manual-browser-review-v15',
  promotions,
  quarantines: [],
});
