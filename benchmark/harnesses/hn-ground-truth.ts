// Fetches HN's live #1 story title so judge.ts has a real, non-stale ground truth for the hn-top-story-title task.
const TOP_STORIES_URL = 'https://hacker-news.firebaseio.com/v0/topstories.json';
const itemUrl = (id: number) => `https://hacker-news.firebaseio.com/v0/item/${id}.json`;
const FETCH_TIMEOUT_MS = 10_000;

export async function fetchHnTopStoryTitle(): Promise<string | undefined> {
  try {
    const topStoriesRes = await fetch(TOP_STORIES_URL, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!topStoriesRes.ok) return undefined;
    const topStories = (await topStoriesRes.json()) as unknown;
    if (!Array.isArray(topStories) || typeof topStories[0] !== 'number') return undefined;
    const topId = topStories[0];
    const itemRes = await fetch(itemUrl(topId), { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!itemRes.ok) return undefined;
    const item = (await itemRes.json()) as { title?: string };
    return typeof item.title === 'string' && item.title.trim() ? item.title : undefined;
  } catch {
    return undefined;
  }
}
