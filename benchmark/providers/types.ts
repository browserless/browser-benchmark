// Shared Track 1 types: the stealth binary and the Provider contract every adapter implements.
import type { Target } from './targets.js';
import type { IterationResult } from './runner.js';

export type StealthTier = 'none' | 'full';

// `client`: a client-timed call from the benchmark host, comparable across providers. `provider`: a navigation
// time the provider reports itself, which excludes the host's network path. No current adapter reports one.
export type NavigationModel = 'client' | 'provider';

export interface ProviderSession {
  browserWSEndpoint: string;
  stealthTier: StealthTier;
  // Time setup spent on benchmark-only configuration that other providers get for free in their create request,
  // such as a separate call to turn a default feature off. The runner leaves it out of the reported timings.
  setupOverheadMs?: number;
  [key: string]: unknown;
}

export interface ProviderSetupOptions {
  stealth: StealthTier;
  target: Target;
  // Raw Chromium flags for the opt-in custom-launch capability probe. Default Track 1 runs omit this, so
  // session create stays identical to the historical no-stealth and full-stealth baselines.
  launchArgs?: readonly string[];
}

export interface Provider {
  name: string;
  envKeys: string[];
  // Explicit provider-side browser compute region, when this adapter supports selecting one. This is
  // separate from BENCHMARK_REGION (runner origin) and proxy geography. Undefined means provider default.
  providerRegion?: () => string | undefined;
  // false when `none`/`full` are identical for this provider. run-infrastructure.ts skips the redundant
  // `full` cell. Defaults to true.
  stealthTogglable?: boolean;
  // Plan's concurrency ceiling; cells above it are skipped so rejections don't inflate failureRate as if
  // they were infrastructure unreliability.
  maxConcurrent?: number;
  // Documented session-API field that forwards raw Chromium flags. Undefined means the capability probe
  // records `unsupported` without opening a session. Viewport or window-size product settings are not
  // treated as raw launch-arg support.
  launchArgsParameter?: string;
  // `target` lets a provider whose unblock flow needs the destination up front (e.g. browserless's BQL
  // mutation) use it; client-side navigators ignore it.
  setup: (opts: ProviderSetupOptions) => Promise<ProviderSession>;
  teardown?: (session: ProviderSession) => Promise<void>;
  // Overrides the shared CDP measurement path. Only browserless's full-stealth tier uses this, since its
  // BQL/BAP transport is GraphQL-over-WebSocket, not CDP.
  runIteration?: (opts: { stealth: StealthTier; target: Target }) => Promise<IterationResult>;
}
