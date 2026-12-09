// Track 1 adapter for Browserbase — raw session create, no-stealth vs full-stealth via the proxies flag.
import { Browserbase } from '@browserbasehq/sdk';
import { resolveProviderRegion } from '../provider-region.js';
import type { Provider } from './types.js';

export const browserbase: Provider = {
  name: 'browserbase',
  envKeys: ['BROWSERBASE_API_KEY', 'BROWSERBASE_PROJECT_ID'],
  providerRegion: () => resolveProviderRegion('browserbase'),
  setup: async ({ stealth }) => {
    // SDK retries off: the runner's shared rate-limit retry is the only one, as for every provider.
    const bb = new Browserbase({ apiKey: process.env.BROWSERBASE_API_KEY!, maxRetries: 0 });
    const region = resolveProviderRegion('browserbase');
    const session = await bb.sessions.create({
      projectId: process.env.BROWSERBASE_PROJECT_ID!,
      ...(region ? { region: region as 'us-west-2' | 'us-east-1' | 'eu-central-1' | 'ap-southeast-1' } : {}),
      // Browserbase solves CAPTCHAs by default, so `none` turns that off to stay a no-stealth baseline.
      ...(stealth === 'full' ? { proxies: true } : { browserSettings: { solveCaptchas: false } }),
    });
    return { browserWSEndpoint: session.connectUrl, stealthTier: stealth, sessionId: session.id };
  },
};
