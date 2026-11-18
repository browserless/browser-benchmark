// Provider compute regions are distinct from BENCHMARK_REGION (the runner's physical origin) and from
// residential-proxy geography. Only expose controls supported by the pinned provider SDKs and APIs.

const PROVIDER_REGION_CONFIG = {
  browserbase: {
    envKey: 'BROWSERBASE_REGION',
    supported: ['us-west-2', 'us-east-1', 'eu-central-1', 'ap-southeast-1'],
  },
  hyperbrowser: {
    envKey: 'HYPERBROWSER_REGION',
    supported: ['us-central', 'asia-south', 'us-dev', 'europe-west', 'us-west', 'us-east'],
  },
  // Region selection requires Kernel's Start-Up or Enterprise plan; the API defaults to us-east when unset.
  kernel: {
    envKey: 'KERNEL_REGION',
    supported: ['us-east', 'eu-west', 'ap-southeast'],
  },
  // Driver picks machines by country only (no region or datacenter); unset is its default, US. Listed values
  // are the destinations the regional matrix uses; widen the list before pointing a runner at another country.
  driver: {
    envKey: 'DRIVER_COUNTRY',
    supported: ['us', 'nl'],
  },
  // Steel offers US datacenters only; unset lets Steel pick the datacenter nearest the caller.
  steel: {
    envKey: 'STEEL_REGION',
    supported: ['iad'],
  },
} as const;

export type RegionConfigurableProvider = keyof typeof PROVIDER_REGION_CONFIG;

/** Reads, normalizes, and validates a provider's optional browser-compute region. */
export function resolveProviderRegion(
  provider: RegionConfigurableProvider,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const config = PROVIDER_REGION_CONFIG[provider];
  const raw = env[config.envKey]?.trim();
  if (!raw) return undefined;

  const region = raw.toLowerCase();
  if (!(config.supported as readonly string[]).includes(region)) {
    throw new Error(`${config.envKey} must be one of ${config.supported.join(', ')}, got "${raw}"`);
  }
  return region;
}
