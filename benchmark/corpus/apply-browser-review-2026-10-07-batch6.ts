import {
  applyBrowserReviewBatch,
  type BrowserPromotion,
  type BrowserQuarantine,
} from './apply-browser-review-batch.js';

const promotions: BrowserPromotion[] = [
  {
    targetId: 'crawlora-1dd9b65fac69d002',
    finalUrl: 'https://kfor.com/',
    assertion: {
      type: 'contains-text',
      value: 'KFOR.com | Oklahoma News & Weather | Oklahoma City, OK',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-033d0598cc60e73c',
    finalUrl: 'https://www.fox16.com/',
    assertion: {
      type: 'contains-text',
      value: 'Little Rock News & Weather | Little Rock, AR | KLRT - FOX16.com',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-077daaef067dd9a4',
    finalUrl: 'https://www.channel4000.com/',
    assertion: {
      type: 'contains-text',
      value: 'Channel4000 - US, World, Entertainment and Lifestyle News',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-3d7e0650c72fded3',
    finalUrl: 'https://www.conchovalleyhomepage.com/',
    assertion: {
      type: 'contains-text',
      value: 'San Angelo News & Weather | San Angelo, TX | KLST, KSAN - ConchoValleyHomepage.com',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-3e13e036cbe3af69',
    finalUrl: 'https://www.wkbn.com/',
    assertion: { type: 'contains-text', value: 'WKBN.com', source: 'document-title' },
  },
  {
    targetId: 'crawlora-4a402dbcfe19e7c9',
    finalUrl: 'https://www.abc27.com/',
    assertion: {
      type: 'contains-text',
      value: 'Harrisburg, Pa. News & Weather | WHTM | ABC27',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-51c6dacd9d3620a0',
    finalUrl: 'https://www.ktalnews.com/',
    assertion: {
      type: 'contains-text',
      value: 'Shreveport, Marshall, Texarkana News & Weather | KTALnews.com',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-94b9170497622b83',
    finalUrl: 'https://fox2now.com/',
    assertion: {
      type: 'contains-text',
      value: 'News, Weather & Sports in St. Louis | FOX 2',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-98cab6968c6acad6',
    finalUrl: 'https://www.wwlp.com/',
    assertion: {
      type: 'contains-text',
      value: 'Springfield News & Weather | Springfield, MA | WWLP',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-9db1252cddcb2d16',
    finalUrl: 'https://wgnradio.com/',
    assertion: {
      type: 'contains-text',
      value: 'WGN Radio 720 | Chicago News and Talk | wgnradio.com',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-9e8e7f80bcbd5e4a',
    finalUrl: 'https://www.kget.com/',
    assertion: {
      type: 'contains-text',
      value: 'Bakersfield News & Weather | Kern County, CA | KGET.com',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-a0b22f2394ebaf86',
    finalUrl: 'https://www.wfla.com/',
    assertion: {
      type: 'contains-text',
      value: 'WFLA – WFLA News Channel 8 On Your Side in Tampa Bay Florida',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-a28040b13af3c837',
    finalUrl: 'https://www.wbtw.com/',
    assertion: {
      type: 'contains-text',
      value: 'Myrtle Beach News & Weather | WBTW',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-a3c218166a4389ba',
    finalUrl: 'https://wreg.com/',
    assertion: {
      type: 'contains-text',
      value: 'WREG.com | News Channel 3 | Memphis News and Weather | Memphis, TN',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-ac690e6391e3094b',
    finalUrl: 'https://www.myhighplains.com/',
    assertion: {
      type: 'contains-text',
      value: 'Amarillo News & Weather | Amarillo, TX | KAMR - MyHighPlains.com',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-b790d48d2a9c26da',
    finalUrl: 'https://www.fourstateshomepage.com/',
    assertion: {
      type: 'contains-text',
      value: 'Joplin, MO News & Weather | KSNF/KODE | FourStatesHomepage.com',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-bf70a74124aa5224',
    finalUrl: 'https://www.counton2.com/',
    assertion: {
      type: 'contains-text',
      value: 'Charleston News & Weather | Charleston, SC | WCBD - WCBD News 2',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-c09cfb718970990a',
    finalUrl: 'https://www.wtrf.com/',
    assertion: {
      type: 'contains-text',
      value: 'Wheeling News & Weather | Wheeling, WV | WTRF',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-c88cd0c955c0c4b6',
    finalUrl: 'https://www.everythinglubbock.com/',
    assertion: {
      type: 'contains-text',
      value: 'Lubbock local news & weather | Lubbock, TX | KLBK | KAMC | EverythingLubbock.com',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-ce8606b3fb203250',
    finalUrl: 'https://www.yourerie.com/',
    assertion: {
      type: 'contains-text',
      value: 'Erie News & Weather | Erie, PA | WJET/WFXP/YourErie.com',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-dd36d66c46db4bc4',
    finalUrl: 'https://www.wane.com/',
    assertion: {
      type: 'contains-text',
      value: 'Fort Wayne News & Weather | Fort Wayne, IN | WANE 15',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-f053b4d7d534004c',
    finalUrl: 'https://www.binghamtonhomepage.com/',
    assertion: {
      type: 'contains-text',
      value: 'Binghamton News & Weather | Binghamton, NY | WIVT NewsChannel 34',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-perimeterx-00104f8147',
    finalUrl: 'https://www.wivb.com/',
    assertion: {
      type: 'contains-text',
      value: 'Buffalo News, Weather & Sports | WIVB News 4',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-perimeterx-0dca018ca2',
    finalUrl: 'https://pix11.com/',
    assertion: {
      type: 'contains-text',
      value: 'NYC News Weather Sports and Traffic | PIX11',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-perimeterx-50dc449243',
    finalUrl: 'https://fox4kc.com/',
    assertion: {
      type: 'contains-text',
      value: 'FOX4KC.com | Kansas City News, Weather, Sports | WDAF Kansas City, MO',
      source: 'document-title',
    },
  },
];

const quarantines: BrowserQuarantine[] = [
  {
    targetId: 'crawlora-deb6dbe1f809f637',
    finalUrl: 'https://www.2822news.com/',
    reasonCode: 'redirect-drift',
    detail: 'Browser review redirected across registrable domains from pahomepage.com to 2822news.com.',
  },
];

await applyBrowserReviewBatch({
  reviewedAt: new Date('2026-10-07T20:00:00.000Z'),
  actor: 'codex-browser-review-2026-10-07',
  validatorVersion: 'manual-browser-review-v7',
  promotions,
  quarantines,
});
