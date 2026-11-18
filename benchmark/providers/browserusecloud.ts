// Track 1 adapter for Browser Use Cloud — raw session create/teardown; proxyCountryCode: null disables
// the residential proxy (per the SDK's v2 types; default is `"us"`, proxy on).
import { fetchJsonOrThrow, fetchOrThrow } from './_shared.js';
import type { Provider } from './types.js';

export const browserusecloud: Provider = {
  name: 'browserusecloud',
  envKeys: ['BROWSER_USE_API_KEY'],
  // Matches pricing.json's assumed_plan (Dev, 25 concurrent) — keep the two in sync, they describe the same account.
  maxConcurrent: 25,
  setup: async ({ stealth }) => {
    const data = await fetchJsonOrThrow<{ id: string; cdpUrl: string }>(
      'https://api.browser-use.com/api/v2/browsers',
      {
        method: 'POST',
        headers: { 'X-Browser-Use-API-Key': process.env.BROWSER_USE_API_KEY!, 'Content-Type': 'application/json' },
        body: JSON.stringify(stealth === 'none' ? { proxyCountryCode: null } : {}),
      },
      'browserusecloud',
    );
    return { browserWSEndpoint: data.cdpUrl, stealthTier: stealth, sessionId: data.id };
  },
  teardown: async (session) => {
    await fetchOrThrow(
      `https://api.browser-use.com/api/v2/browsers/${session.sessionId}`,
      {
        method: 'PATCH',
        headers: { 'X-Browser-Use-API-Key': process.env.BROWSER_USE_API_KEY!, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'stop' }),
      },
      'browserusecloud',
    );
  },
};
