import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sectionSlug, uniqueSectionIds } from './section-id';

describe('section ids', () => {
  it('builds a readable slug from heading text', () => {
    assert.equal(sectionSlug('What gets a session past bot detection'), 'what-gets-a-session-past-bot-detection');
    assert.equal(sectionSlug('Which should you pick?'), 'which-should-you-pick');
    assert.equal(sectionSlug('FAQ'), 'faq');
    assert.equal(sectionSlug('!!!'), 'section');
  });

  it('keeps ids unique when headings repeat', () => {
    assert.deepEqual(uniqueSectionIds(['Results', 'Results', 'Notes']), ['results', 'results-2', 'notes']);
    assert.equal(new Set(uniqueSectionIds(['Speed', 'Speed', 'Speed'])).size, 3);
  });
});
