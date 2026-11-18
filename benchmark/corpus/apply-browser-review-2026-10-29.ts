import { applyBrowserReviewBatch, type BrowserPromotion } from './apply-browser-review-batch.js';

// AWS WAF targets whose only assertion was the challenge text. Each page passed the silent AWS WAF challenge in a
// browser (aws-waf-token set, no CAPTCHA shown) and rendered real content.
const promotions: BrowserPromotion[] = [
  {
    targetId: 'crawlora-aws-waf-0233f7d3cc',
    finalUrl: 'https://www.setlist.fm/',
    assertion: {
      type: 'contains-text',
      value: 'Find setlists for your favorite artists',
      source: 'heading',
    },
  },
  {
    targetId: 'crawlora-aws-waf-2618e71947',
    finalUrl: 'https://www.howstuffworks.com/',
    assertion: {
      type: 'contains-text',
      value: 'HowStuffWorks - Learn How Everything Works!',
      source: 'document-title',
    },
  },
  {
    targetId: 'crawlora-aws-waf-c0c0c445d9',
    finalUrl: 'https://legislation.govt.nz/',
    assertion: {
      type: 'contains-text',
      value: 'The official home of New Zealand legislation',
      source: 'heading',
    },
  },
];

await applyBrowserReviewBatch({
  reviewedAt: new Date('2026-10-29T20:25:00.000Z'),
  actor: 'claude-browser-review-2026-10-29',
  validatorVersion: 'manual-browser-review-v20',
  promotions,
  quarantines: [],
});
