// Track 1 adapter for Kernel — raw session create/teardown, no-stealth vs full-stealth via a single boolean flag.
import { resolveProviderRegion } from '../provider-region.js';
import type { Provider } from './types.js';

let kernel: import('@onkernel/sdk').default | undefined;
async function getKernelClient() {
  if (!kernel) {
    const Kernel = (await import('@onkernel/sdk')).default;
    // SDK retries off: the runner's shared rate-limit retry is the only one, as for every provider.
    kernel = new Kernel({ apiKey: process.env.KERNEL_API_KEY, maxRetries: 0 });
  }
  return kernel;
}

export const kernelProvider: Provider = {
  name: 'kernel',
  envKeys: ['KERNEL_API_KEY'],
  providerRegion: () => resolveProviderRegion('kernel'),
  setup: async ({ stealth }) => {
    const kernel = await getKernelClient();
    const region = resolveProviderRegion('kernel') as 'us-east' | 'eu-west' | 'ap-southeast' | undefined;
    // Headless (the SDK defaults to headful, which Kernel bills 8x higher); pricing.json's browser_type must match.
    const browser = await kernel.browsers.create({
      headless: true,
      ...(region ? { region } : {}),
      ...(stealth === 'full' ? { stealth: true } : {}),
    });
    return { browserWSEndpoint: browser.cdp_ws_url, stealthTier: stealth, sessionId: browser.session_id };
  },
  teardown: async (session) => {
    const kernel = await getKernelClient();
    await kernel.browsers.deleteByID(session.sessionId as string);
  },
};
