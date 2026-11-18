import { applyBrowserReviewBatch, type BrowserPromotion } from './apply-browser-review-batch.js';

const promotions: BrowserPromotion[] = [
  {
    targetId: 'crawlora-3ae90fa287ab63b8',
    finalUrl: 'https://www.matec-conferences.org/',
    assertion: {
      type: 'contains-text',
      value: 'MATEC Web of Conferences',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-02a72086b8eba0ea',
    finalUrl: 'https://www.trovaprezzi.it/',
    assertion: {
      type: 'contains-text',
      value: 'Il motore di ricerca per risparmiare sui tuoi acquisti | Trovaprezzi.it',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-1ed0f98fe79be1cf',
    finalUrl: 'https://www.lepoint.fr/',
    assertion: {
      type: 'contains-text',
      value: 'Le Point – Actualités en France et dans le monde',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-20e6c194b1762d95',
    finalUrl: 'https://www.amway.mn/',
    assertion: {
      type: 'contains-text',
      value: 'Amway Mongolia – Amway компанийн Монгол дахь албан ёсны вэбсайт',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-29077adc86e0d1bd',
    finalUrl: 'https://www.thefork.co.uk/',
    assertion: {
      type: 'contains-text',
      value: 'TheFork – Book the best restaurants in the United Kingdom',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-2c5449af2ac60c62',
    finalUrl: 'https://www.shs-conferences.org/',
    assertion: {
      type: 'contains-text',
      value: 'SHS Web of Conferences',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-38330dbb2019f5b5',
    finalUrl: 'https://www.agriaffaires.cz/',
    assertion: {
      type: 'contains-text',
      value: 'Použitá zemědělská technika - inzeráty Agriaffaires',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-39f5f3c82ffd37a7',
    finalUrl: 'https://www.octobre-editions.com/us-en',
    assertion: {
      type: 'contains-text',
      value: "New Arrivals & Restocks | Men's Collection | Octobre Éditions",
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-4121876651457dba',
    finalUrl: 'https://www.saythankyou.co.uk/',
    assertion: { type: 'contains-text', value: 'Home | Select', source: 'document-title' },
  },
  {
    targetId: 'crawlora-4873def3bdb57ee8',
    finalUrl: 'https://www.tripadvisor.cl/',
    assertion: {
      type: 'contains-text',
      value: 'Tripadvisor: más de mil millones de opiniones y aportes sobre hoteles, atracciones, restaurantes y más',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-6095d20d6692ae02',
    finalUrl: 'https://www.fdj.fr/',
    assertion: {
      type: 'contains-text',
      value: "Jeux d'Argent et de Hasard en ligne : Française des Jeux | FDJ®",
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-65787ac3f401d095',
    finalUrl: 'https://www.clublloyds.com/',
    assertion: {
      type: 'contains-text',
      value: 'Explore your Lifestyle Benefit',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-74ef81c943ee9375',
    finalUrl: 'https://www.dieharke.de/',
    assertion: { type: 'contains-text', value: 'DIE HARKE', source: 'document-title' },
  },
  {
    targetId: 'crawlora-78d2272690afde6f',
    finalUrl: 'https://www.tripadvisor.ch/',
    assertion: {
      type: 'contains-text',
      value:
        'Tripadvisor: über eine Milliarde Bewertungen und Beiträge zu Hotels, Sehenswürdigkeiten, Restaurants und mehr',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-7f6a1f8fe0f1cbb1',
    finalUrl: 'https://www.al.com/',
    assertion: {
      type: 'contains-text',
      value: 'Alabama Local News, Breaking News, Sports & Weather',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-a16116a936a14386',
    finalUrl: 'https://www.rnd.de/',
    assertion: {
      type: 'contains-text',
      value: 'RND - Aktuelle Nachrichten, News, Hintergründe & Videos',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-94aed812a9ef02b2',
    finalUrl: 'https://www.turbosquid.com/',
    assertion: {
      type: 'contains-text',
      value: 'Free & Premium 3D Models for Download | TurboSquid',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-b76f97e7a7b2fd34',
    finalUrl: 'https://www.tripadvisor.co.uk/',
    assertion: {
      type: 'contains-text',
      value: 'Tripadvisor: Over a billion reviews & contributions for Hotels, Attractions, Restaurants, and more',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-bbc722eb7b1c4642',
    finalUrl: 'https://www.wineenthusiast.com/',
    assertion: {
      type: 'contains-text',
      value: 'Wine Enthusiast | We Bring Wine to Life',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-bfe711bcdb408da2',
    finalUrl: 'https://www.agriaffaires.com/',
    assertion: {
      type: 'contains-text',
      value: 'Materiel agricole - tracteur et autres annonces agricoles',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-d4a00f465943ad7a',
    finalUrl: 'https://www.maz-online.de/',
    assertion: {
      type: 'contains-text',
      value: 'MAZ - Märkische Allgemeine Zeitung',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-01e9b1da09',
    finalUrl: 'https://www.one4allgiftcards.it/',
    assertion: {
      type: 'contains-text',
      value: 'Utilizza la tua carta | One4all',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-02ab91c9b2',
    finalUrl: 'https://events.reutersevents.com/reutersevents',
    assertion: { type: 'contains-text', value: 'Reuters Events', source: 'document-title' },
  },
  {
    targetId: 'crawlora-datadome-192afd3d46',
    finalUrl: 'https://www.segugio.it/',
    assertion: {
      type: 'contains-text',
      value: 'Confronta assicurazioni online, luce, gas e telefono con Segugio.it',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-2549b58abe',
    finalUrl: 'https://www.onthebeach.co.uk/',
    assertion: {
      type: 'contains-text',
      value: 'On The Beach | Holidays 2026 / 2027 | Low £19pp Deposits',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-39634f44ce',
    finalUrl: 'https://www.machineryzone.it/',
    assertion: {
      type: 'contains-text',
      value: 'MachineryZone: Vendita Escavatori usati e nuovi, Miniescavatori, Camion e altre MMT',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-40c69ed528',
    finalUrl: 'https://www.immobiliare.it/',
    assertion: {
      type: 'contains-text',
      value: 'Case in vendita - Immobiliare.it',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-587a26517c',
    finalUrl: 'https://www.masslive.com/',
    assertion: {
      type: 'contains-text',
      value: 'Massachusetts Local News, Breaking News, Sports and Weather',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-692eb713d4',
    finalUrl: 'https://www.sncf-voyageurs.com/fr/',
    assertion: {
      type: 'contains-text',
      value: 'Accueil | SNCF Voyageurs',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-6fe0560793',
    finalUrl: 'https://www.machineryzone.es/',
    assertion: {
      type: 'contains-text',
      value: 'Venta de Maquinaria de construcción, equipos de manutención en España - Machineryzone',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-7928ff8a4b',
    finalUrl: 'https://www.pennlive.com/',
    assertion: {
      type: 'contains-text',
      value: 'Central PA Local News, Breaking News, Sports & Weather',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-datadome-7ac74cb25d',
    finalUrl: 'https://www.saechsische.de/',
    assertion: {
      type: 'contains-text',
      value: 'Sächsische Zeitung - Aktuelle Nachrichten aus Sachsen & Dresden',
      source: 'document-title',
    },
  },
];

await applyBrowserReviewBatch({
  reviewedAt: new Date('2026-10-07T19:30:00.000Z'),
  actor: 'codex-browser-review-2026-10-07',
  validatorVersion: 'manual-browser-review-v6',
  promotions,
  quarantines: [],
});
