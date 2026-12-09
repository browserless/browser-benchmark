// Track 1 adapter for Notte — raw session create/teardown via notte-sdk. Notte turns its residential proxy and
// CAPTCHA solver on by default, so both tiers set them explicitly: `none` switches them off, `full` on.
import type { Provider, StealthTier } from './types.js';

const SESSION_OPTIONS: Record<StealthTier, { proxies: boolean; solve_captchas: boolean }> = {
  none: { proxies: false, solve_captchas: false },
  full: { proxies: true, solve_captchas: true },
};

export const notte: Provider = {
  name: 'notte',
  envKeys: ['NOTTE_API_KEY'],
  setup: async ({ stealth }) => {
    const { NotteClient } = await import('notte-sdk');
    const client = new NotteClient({ apiKey: process.env.NOTTE_API_KEY! });
    const session = client.Session({ ...SESSION_OPTIONS[stealth] });
    // Notte's "200/hour" session quota is ridden out by the runner's shared rate-limit retry, which is
    // sized for it.
    await session.start();
    const cdpUrl = session.getResponse()?.cdp_url;
    if (!cdpUrl) throw new Error('notte session started but returned no cdp_url');
    return { browserWSEndpoint: cdpUrl, stealthTier: stealth, session };
  },
  teardown: async (providerSession) => {
    const session = providerSession.session as { stop: () => Promise<void> };
    await session.stop();
  },
};
