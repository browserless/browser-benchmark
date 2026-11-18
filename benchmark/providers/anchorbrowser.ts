// Track 1 adapter for Anchor Browser — raw session create/teardown, no-stealth vs full-stealth.
import { fetchJsonOrThrow, fetchOrThrow } from './_shared.js';
import type { Provider, StealthTier } from './types.js';

const SESSION_BODY: Record<StealthTier, object> = {
  none: {},
  full: {
    session: { proxy: { active: true, type: 'anchor_residential' } },
    browser: { captcha_solver: { active: true }, extra_stealth: { active: true } },
  },
};

export const anchorbrowser: Provider = {
  name: 'anchorbrowser',
  envKeys: ['ANCHORBROWSER_API_KEY'],
  // Matches pricing.json's assumed_plan (Starter); ceiling is above Track 1's concurrency levels so this
  // never actually gates a cell.
  maxConcurrent: 25,
  // Session-creation 429s (distinct from maxConcurrent above) are real here — a short burst reliably
  // triggers one; the runner's shared rate-limit retry covers them, as it does for every provider.
  setup: async ({ stealth }) => {
    const { data } = await fetchJsonOrThrow<{ data: { id: string; cdp_url: string } }>(
      'https://api.anchorbrowser.io/v1/sessions',
      {
        method: 'POST',
        headers: {
          'anchor-api-key': process.env.ANCHORBROWSER_API_KEY!,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(SESSION_BODY[stealth]),
      },
      'anchorbrowser',
    );
    return { browserWSEndpoint: data.cdp_url, stealthTier: stealth, sessionId: data.id };
  },
  teardown: async (session) => {
    await fetchOrThrow(
      `https://api.anchorbrowser.io/v1/sessions/${session.sessionId}`,
      { method: 'DELETE', headers: { 'anchor-api-key': process.env.ANCHORBROWSER_API_KEY! } },
      'anchorbrowser',
    );
  },
};
