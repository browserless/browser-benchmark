// Tests hn-ground-truth.ts's live HN fetch, with a mocked global.fetch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchHnTopStoryTitle } from '../../harnesses/hn-ground-truth.js';

function fakeJsonResponse(body: unknown): Response {
  return { ok: true, json: async () => body } as Response;
}

test('fetchHnTopStoryTitle resolves the top story id then reads its title', async () => {
  const originalFetch = global.fetch;
  const calledUrls: string[] = [];
  global.fetch = (async (url: string) => {
    calledUrls.push(url);
    if (url.includes('topstories')) return fakeJsonResponse([42, 43, 44]);
    return fakeJsonResponse({ title: 'Show HN: A benchmark' });
  }) as typeof fetch;

  try {
    const title = await fetchHnTopStoryTitle();
    assert.equal(title, 'Show HN: A benchmark');
    assert.ok(calledUrls[0].includes('topstories.json'));
    assert.ok(calledUrls[1].includes('/item/42.json'));
  } finally {
    global.fetch = originalFetch;
  }
});

test('fetchHnTopStoryTitle returns undefined instead of throwing on a network failure', async () => {
  const originalFetch = global.fetch;
  global.fetch = (async () => {
    throw new Error('network down');
  }) as typeof fetch;

  try {
    const title = await fetchHnTopStoryTitle();
    assert.equal(title, undefined);
  } finally {
    global.fetch = originalFetch;
  }
});
