import { applyBrowserReviewBatch, type BrowserPromotion } from './apply-browser-review-batch.js';

const promotions: BrowserPromotion[] = [
  {
    targetId: 'crawlora-akamai-fc85532da0',
    finalUrl: 'https://www.dollartree.com/',
    assertion: {
      type: 'contains-text',
      value: 'Glass Vases, Party Supplies, Cleaning & More | DollarTree.com',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-df57f39ff4c1364f',
    finalUrl: 'https://www.newfoundlandgrocerystores.ca/en',
    assertion: {
      type: 'contains-text',
      value: 'Dominion | Canadian Grocery Store - Shop Online for Pickup & Delivery',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-f396d323bf9697a6',
    finalUrl: 'https://www.sisal.it/',
    assertion: {
      type: 'contains-text',
      value: 'Sisal.it: Scommesse, Slots, Poker Room e tanti giochi da casino',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-3a8e53a66c3635bb',
    finalUrl: 'https://www.ketk.com/',
    assertion: {
      type: 'contains-text',
      value: 'KETK & FOX51 | East Texas News & Weather | Tyler, TX | KETK.com | FOX51.com',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-a1759dfde108f19b',
    finalUrl: 'https://www.klfy.com/',
    assertion: {
      type: 'contains-text',
      value: 'Acadiana News & Weather | Lafayette, LA | klfy.com',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-perimeterx-12c1f65366',
    finalUrl: 'https://www.snntv.com/',
    assertion: {
      type: 'contains-text',
      value: 'SNN News – SNN, The Suncoast News Network',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-perimeterx-26d89c9152',
    finalUrl: 'https://www.news10.com/',
    assertion: {
      type: 'contains-text',
      value: 'Albany, New York News, Weather, Sports | NEWS10 ABC',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-perimeterx-39840f43be',
    finalUrl: 'https://www.mytwintiers.com/',
    assertion: {
      type: 'contains-text',
      value: 'WETM 18 News | Elmira, NY News & Weather | MyTwinTiers.com',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-perimeterx-3c052f6696',
    finalUrl: 'https://www.wearegreenbay.com/',
    assertion: { type: 'contains-text', value: 'Wisconsin News, Weather, and Sports', source: 'document-title' },
  },
  {
    targetId: 'crawlora-perimeterx-492d381e4d',
    finalUrl: 'https://www.wtaj.com/',
    assertion: {
      type: 'contains-text',
      value: 'WTAJ | Your News Leader – Central Pa. News, Weather & Sports',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-perimeterx-4d5c0cdb9a',
    finalUrl: 'https://www.wlns.com/',
    assertion: {
      type: 'contains-text',
      value: 'News, Weather & Sports for Mid-Michigan - Lansing, Jackson | WLNS 6 News',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-perimeterx-5bbac6be8a',
    finalUrl: 'https://www.mypanhandle.com/',
    assertion: {
      type: 'contains-text',
      value: 'Panama City News & Weather | Panama City, FL | mypanhandle.com',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-perimeterx-69d16df0c6',
    finalUrl: 'https://www.bigcountryhomepage.com/',
    assertion: {
      type: 'contains-text',
      value: 'Abilene News & Weather | Abilene, TX | KTAB & KRBC | BigCountryHomepage.com',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-perimeterx-6fdbb7141c',
    finalUrl: 'https://www.wfxrtv.com/',
    assertion: {
      type: 'contains-text',
      value: 'WFXR News | Roanoke News, Virginia News, Local Breaking News',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-perimeterx-7e09879e6b',
    finalUrl: 'https://fox56news.com/',
    assertion: {
      type: 'contains-text',
      value: 'Lexington KY News, Weather, Sports, Breaking News | WDKY-TV | FOX56News.com',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-perimeterx-ba475e6ffb',
    finalUrl: 'https://www.kron4.com/',
    assertion: {
      type: 'contains-text',
      value: 'San Francisco Bay Area News & Weather | KRON4',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-perimeterx-c4d862ed4d',
    finalUrl: 'https://www.yourcentralvalley.com/',
    assertion: {
      type: 'contains-text',
      value: 'CBS47 and KSEE24 news in Fresno | YourCentralValley.com',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-perimeterx-ca2120fa13',
    finalUrl: 'https://www.informnny.com/',
    assertion: {
      type: 'contains-text',
      value: 'Watertown News & Weather | Watertown, NY | WWTI - InformNNY.com',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-perimeterx-dbf18c93e2',
    finalUrl: 'https://www.nwahomepage.com/',
    assertion: {
      type: 'contains-text',
      value: 'Northwest Arkansas & River Valley News KNWA and FOX24 | KNWA FOX24',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-perimeterx-e9dd8c4edd',
    finalUrl: 'https://www.nbc4i.com/',
    assertion: {
      type: 'contains-text',
      value: 'NBC4 WCMH-TV | Columbus News, Weather & Sports |',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-perimeterx-f724af5f9f',
    finalUrl: 'https://www.koin.com/',
    assertion: {
      type: 'contains-text',
      value: 'Portland OR News & Weather | Portland, OR | KOIN.com',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-perimeterx-fb15af4f49',
    finalUrl: 'https://www.mystateline.com/',
    assertion: {
      type: 'contains-text',
      value: 'Rockford News & Weather | Rockford, IL | MyStateline | WTVO WQRF News, Weather and Sports',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-perimeterx-457086fd8a',
    finalUrl: 'https://www.xmos.com/',
    assertion: {
      type: 'contains-text',
      value: 'XMOS - The home of Generative System-on-Chips',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-perimeterx-de478dfca9',
    finalUrl: 'https://www.nxsmediawire.com/',
    assertion: { type: 'contains-text', value: 'Nexstar Media Wire', source: 'heading' },
  },
];

await applyBrowserReviewBatch({
  reviewedAt: new Date('2026-10-08T08:00:00.000Z'),
  actor: 'codex-browser-review-2026-10-08',
  validatorVersion: 'manual-browser-review-v18',
  promotions,
  quarantines: [],
});
