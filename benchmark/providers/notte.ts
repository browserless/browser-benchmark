// Track 1 adapter for Notte — raw session create/teardown via notte-sdk; `none` means "no proxy add-on"
// (Notte has no true no-stealth baseline).
import { SHARED_VIEWPORT, type Provider } from './types.js';

export const notte: Provider = {
  name: 'notte',
  envKeys: ['NOTTE_API_KEY'],
  // Notte rejects Emulation.setDeviceMetricsOverride ("Native desktop viewport"), so the viewport is set at
  // session creation instead of by the runner's CDP emulation.
  ownsViewport: true,
  setup: async ({ stealth }) => {
    const { NotteClient } = await import('notte-sdk');
    const client = new NotteClient({ apiKey: process.env.NOTTE_API_KEY! });
    const session = client.Session({
      viewport_width: SHARED_VIEWPORT.width,
      viewport_height: SHARED_VIEWPORT.height,
      ...(stealth === 'full' ? { proxies: true } : {}),
    });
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
