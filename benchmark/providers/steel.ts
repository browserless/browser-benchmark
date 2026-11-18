// Track 1 adapter for Steel — raw session create, no-stealth vs full-stealth+proxy+CAPTCHA.
import { resolveProviderRegion } from '../provider-region.js';
import { fetchJsonOrThrow } from './_shared.js';
import type { Provider, StealthTier } from './types.js';

const TIER_PAYLOAD: Record<StealthTier, object> = {
  none: { useProxy: false, solveCaptcha: false },
  full: { useProxy: true, solveCaptcha: true },
};

export const steel: Provider = {
  name: 'steel',
  envKeys: ['STEEL_API_KEY'],
  providerRegion: () => resolveProviderRegion('steel'),
  setup: async ({ stealth }) => {
    const region = resolveProviderRegion('steel');
    // Status checked before the body is parsed, so a 429 with a non-JSON body still reaches the runner's
    // shared retry with its status in the message.
    const body = await fetchJsonOrThrow<{ id?: string; websocketUrl?: string }>(
      'https://api.steel.dev/v1/sessions',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'steel-api-key': process.env.STEEL_API_KEY! },
        body: JSON.stringify({ ...TIER_PAYLOAD[stealth], ...(region ? { region } : {}) }),
      },
      'steel',
    );
    if (!body.id || !body.websocketUrl) throw new Error('Steel session create returned no id or websocketUrl');
    return { browserWSEndpoint: body.websocketUrl, stealthTier: stealth, sessionId: body.id };
  },
};
