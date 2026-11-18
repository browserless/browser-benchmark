// Track 2 autonomous-hosted harness for Firecrawl's agent endpoint — its own model reasons internally.
import { pollUntilDone } from './poll.js';
import { taskPrompt } from './_shared.js';
import type { Harness } from './types.js';

export const firecrawlAgentHarness: Harness = {
  name: 'firecrawl-agent',
  envKeys: ['FIRECRAWL_API_KEY'],
  pricingProvider: 'firecrawl',
  category: 'autonomous-hosted',
  // Aborting fetch stops local polling, but Firecrawl exposes no cancellation endpoint for the created agent job.
  timeoutSafety: 'uncancellable',
  runTask: async (task, signal) => {
    const headers = { Authorization: `Bearer ${process.env.FIRECRAWL_API_KEY}`, 'Content-Type': 'application/json' };
    const res = await fetch('https://api.firecrawl.dev/v2/agent', {
      method: 'POST',
      headers,
      body: JSON.stringify({ prompt: taskPrompt(task), urls: [task.startingUrl], model: 'spark-1-pro' }),
      signal,
    });
    return pollUntilDone(res, { statusUrl: (id) => `https://api.firecrawl.dev/v2/agent/${id}`, headers, signal });
  },
};
