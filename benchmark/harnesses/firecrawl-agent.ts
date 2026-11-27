// Track 2 autonomous-hosted harness for Firecrawl's agent endpoint — its own model reasons internally.
import { pollUntilDone } from './poll.js';
import { taskPrompt } from './_shared.js';
import { fetchWithRateLimitRetry } from './rate-limit.js';
import { elapsed, sleep } from './timing.js';
import type { Harness } from './types.js';
import pricing from '../pricing.json' with { type: 'json' };

const USD_PER_CREDIT = (
  pricing as unknown as { providers: { firecrawl: { track2_credit_pricing: { usd_per_credit: number } } } }
).providers.firecrawl.track2_credit_pricing.usd_per_credit;

const CREDIT_ATTEMPTS = 3;
const CREDIT_RETRY_MS = 1000;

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
    const executionTimeS = elapsed(start);
    // Firecrawl reports the credits each job used; priced per credit, that is the task's whole charge. The figure
    // can appear a moment after the job completes, so a finished job is re-read briefly, after the task is timed.
    let credits = result.providerCreditsUsed;
    for (let attempt = 0; credits === undefined && result.providerRunId && attempt < CREDIT_ATTEMPTS; attempt++) {
      await sleep(CREDIT_RETRY_MS, signal);
      const status = await fetchWithRateLimitRetry(
        fetch,
        `https://api.firecrawl.dev/v2/agent/${result.providerRunId}`,
        {
          headers,
          signal,
        },
      ).catch(() => undefined);
      const body = status?.ok ? ((await status.json()) as { creditsUsed?: unknown }) : undefined;
      if (typeof body?.creditsUsed === 'number' && Number.isFinite(body.creditsUsed) && body.creditsUsed >= 0) {
        credits = body.creditsUsed;
      }
    }
    return {
      ...result,
      executionTimeS,
      ...(credits === undefined
        ? {}
        : { providerCreditsUsed: credits, providerTotalCostUsd: credits * USD_PER_CREDIT }),
    };
  },
};
