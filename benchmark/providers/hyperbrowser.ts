// Track 1 adapter for Hyperbrowser — raw session create/teardown, no-stealth vs full-stealth+proxy+CAPTCHA.
import { Hyperbrowser } from '@hyperbrowser/sdk';
import { resolveProviderRegion } from '../provider-region.js';
import type { Provider } from './types.js';

let client: Hyperbrowser | undefined;
function getClient(): Hyperbrowser {
  if (!client) client = new Hyperbrowser({ apiKey: process.env.HYPERBROWSER_API_KEY });
  return client;
}

export const hyperbrowser: Provider = {
  name: 'hyperbrowser',
  envKeys: ['HYPERBROWSER_API_KEY'],
  providerRegion: () => resolveProviderRegion('hyperbrowser'),
  setup: async ({ stealth }) => {
    const region = resolveProviderRegion('hyperbrowser') as
      'us-central' | 'asia-south' | 'us-dev' | 'europe-west' | 'us-west' | 'us-east' | undefined;
    const session = await getClient().sessions.create(
      stealth === 'full'
        ? { useStealth: true, useProxy: true, solveCaptchas: true, ...(region ? { region } : {}) }
        : { ...(region ? { region } : {}) },
    );
    return { browserWSEndpoint: session.wsEndpoint, stealthTier: stealth, sessionId: session.id };
  },
  teardown: async (session) => {
    await getClient().sessions.stop(session.sessionId as string);
  },
};
