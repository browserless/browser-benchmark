// Track 2 autonomous-hosted harness for Firecrawl's agent endpoint — its own model reasons internally.
import { pollUntilDone } from './poll.js';
import { taskPrompt } from './_shared.js';
import { fetchWithRateLimitRetry } from './rate-limit.js';
import { elapsed } from './timing.js';
import type { Harness } from './types.js';

export const firecrawlAgentHarness: Harness = {
  name: 'firecrawl-agent',
  envKeys: ['FIRECRAWL_API_KEY'],
  pricingProvider: 'firecrawl',
  category: 'autonomous-hosted',
  // Aborting fetch stops local polling, but Firecrawl exposes no cancellation endpoint for the created agent job.
  timeoutSafety: 'uncancellable',
  runTask: async (task, signal) => {
    // Timed from before creation, so a rate-limited create counts toward the measured time as well as the deadline.
    const start = Date.now();
    const headers = { Authorization: `Bearer ${process.env.FIRECRAWL_API_KEY}`, 'Content-Type': 'application/json' };
    const res = await fetchWithRateLimitRetry(fetch, 'https://api.firecrawl.dev/v2/agent', {
      method: 'POST',
      headers,
      body: JSON.stringify({ prompt: taskPrompt(task), urls: [task.startingUrl], model: 'spark-1-pro' }),
      signal,
    });
    const result = await pollUntilDone(res, {
      statusUrl: (id) => `https://api.firecrawl.dev/v2/agent/${id}`,
      headers,
      signal,
    });
    return { ...result, executionTimeS: elapsed(start) };
  },
};
