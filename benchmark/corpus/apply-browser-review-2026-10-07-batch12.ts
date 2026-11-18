import { applyBrowserReviewBatch, type BrowserPromotion } from './apply-browser-review-batch.js';

const promotions: BrowserPromotion[] = [
  {
    targetId: 'crawlora-cloudflare-16e8cc1d1b',
    finalUrl: 'https://www.we-wealth.com/',
    assertion: {
      type: 'contains-text',
      value: 'We Wealth | Notizie, eventi e consulenti del wealth management',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-cloudflare-1cc03710f5',
    finalUrl: 'https://bsnleu.in/',
    assertion: {
      type: 'contains-text',
      value: 'Home | BSNL Employees Union',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-cloudflare-fe87093dce',
    finalUrl: 'https://www.merit-times.com/',
    assertion: { type: 'contains-text', value: '人間福報', source: 'curated' },
  },
  {
    targetId: 'crawlora-cloudflare-ad98ff82b7',
    finalUrl: 'https://radiantmmr.net/',
    assertion: { type: 'contains-text', value: 'Radiant', source: 'document-title' },
  },
  {
    targetId: 'crawlora-eef2d88ac3ce45e2',
    finalUrl: 'https://www.domain.com/',
    assertion: {
      type: 'contains-text',
      value: 'Domain Names, Site Builder, Hosting, and More | Domain.com',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-2189ee2fa6ee24a2',
    finalUrl: 'https://www.vn.nl/',
    assertion: { type: 'contains-text', value: 'Vrij Nederland', source: 'document-title' },
  },
  {
    targetId: 'crawlora-e0c26f9e53b88814',
    finalUrl: 'https://mariupolski.info/uk/',
    assertion: { type: 'contains-text', value: 'Mariupolski', source: 'heading' },
  },
  {
    targetId: 'crawlora-8f66835d810b05f9',
    finalUrl: 'https://discover.hubpages.com/',
    assertion: { type: 'contains-text', value: 'Discover HubPages', source: 'curated' },
  },
  {
    targetId: 'crawlora-datadome-d6500bee51',
    finalUrl: 'https://pethelpful.com/',
    assertion: {
      type: 'contains-text',
      value: 'PetHelpful - Helping You in Your Pet Journey',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-b0756a4566b1d9fd',
    finalUrl: 'https://pawnation.com/',
    assertion: { type: 'contains-text', value: 'PawNation', source: 'document-title' },
  },
  {
    targetId: 'crawlora-datadome-f4fd8eb774',
    finalUrl: 'https://tvsquad.com/',
    assertion: { type: 'contains-text', value: 'TV Squad', source: 'document-title' },
  },
  {
    targetId: 'crawlora-d410df21ae744179',
    finalUrl: 'https://gamedaily.com/',
    assertion: {
      type: 'contains-text',
      value: 'GameDaily - Video Game News, Reviews, Gaming Events',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-67879c154802e4b3',
    finalUrl: 'https://dealbreaker.com/',
    assertion: { type: 'contains-text', value: 'Dealbreaker', source: 'document-title' },
  },
  {
    targetId: 'crawlora-datadome-eb5b14c20c',
    finalUrl: 'https://www.basketballnetwork.net/',
    assertion: { type: 'contains-text', value: 'Basketball Network', source: 'document-title' },
  },
  {
    targetId: 'crawlora-ff3b9c20a1c200c6',
    finalUrl: 'https://www.snowboarder.com/',
    assertion: {
      type: 'contains-text',
      value: 'SNOWBOARDER Magazine | Snowboarding Videos, Photos and More',
      source: 'document-title',
    },
  },
];

await applyBrowserReviewBatch({
  reviewedAt: new Date('2026-10-08T04:30:00.000Z'),
  actor: 'codex-browser-review-2026-10-07',
  validatorVersion: 'manual-browser-review-v13',
  promotions,
  quarantines: [],
});
