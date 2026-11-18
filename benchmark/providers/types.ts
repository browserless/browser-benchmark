// Shared Track 1 types: the stealth binary and the Provider contract every adapter implements.
import type { Target } from './targets.js';
import type { IterationResult } from './runner.js';

export type StealthTier = 'none' | 'full';

// `client`: a client-timed call from the benchmark host, comparable across providers. `provider`: legacy
// value from when browserless timed navigation server-side and excluded the host's network path.
// No adapter produces `provider` anymore; kept so already-published rows still typecheck.
export type NavigationModel = 'client' | 'provider';

// The viewport every Track 1 page renders at: puppeteer-core's default, which the shared CDP path applies to
// each page by emulation unless the provider owns the viewport (see Provider.ownsViewport).
export const SHARED_VIEWPORT = { width: 800, height: 600 } as const;

export interface ProviderSession {
  browserWSEndpoint: string;
  stealthTier: StealthTier;
  [key: string]: unknown;
}

export interface Provider {
  name: string;
  envKeys: string[];
  // Explicit provider-side browser compute region, when this adapter supports selecting one. This is
  // separate from BENCHMARK_REGION (runner origin) and proxy geography. Undefined means provider default.
  providerRegion?: () => string | undefined;
  // false when `none`/`full` are identical for this provider — run-infrastructure.ts skips the redundant
  // `full` cell. Defaults to true.
  stealthTogglable?: boolean;
  // Plan's concurrency ceiling; cells above it are skipped so rejections don't inflate failureRate as if
  // they were infrastructure unreliability.
  maxConcurrent?: number;
  // true when the provider sizes the viewport itself at session creation and rejects CDP viewport emulation
  // (Emulation.setDeviceMetricsOverride). The runner then connects with no default viewport, and the adapter
  // must request SHARED_VIEWPORT from its own API so pages stay the size every other provider gets.
  ownsViewport?: boolean;
  // `target` lets a provider whose unblock flow needs the destination up front (e.g. browserless's BQL
  // mutation) use it; client-side navigators ignore it.
  setup: (opts: { stealth: StealthTier; target: Target }) => Promise<ProviderSession>;
  teardown?: (session: ProviderSession) => Promise<void>;
  // Overrides the shared CDP measurement path — only browserless's full-stealth tier uses this, since its
  // BQL/BAP transport is GraphQL-over-WebSocket, not CDP.
  runIteration?: (opts: { stealth: StealthTier; target: Target }) => Promise<IterationResult>;
}
