// Opt-in custom Chromium launch-arg capability probe. Separate from the default Track 1 Speed matrix.
import puppeteer from 'puppeteer-core';
import { retryOnRateLimit } from './_shared.js';
import { CLEANUP_TIMEOUT_MS, PROTOCOL_TIMEOUT_MS, withTimeout } from './runner.js';
import type { Provider, ProviderSession } from './types.js';
import type { Target } from './targets.js';

export const CUSTOM_LAUNCH_SCHEMA_VERSION = 1;

export const CUSTOM_LAUNCH_FLAGS = ['--window-size=1366,768', '--force-device-scale-factor=2'] as const;

export const EXPECTED_LAUNCH_STATE = {
  outerWidth: 1366,
  outerHeight: 768,
  devicePixelRatio: 2,
} as const;

export const CUSTOM_LAUNCH_CLASSIFICATIONS = [
  'verified_supported',
  'accepted_not_applied',
  'restricted',
  'unsupported',
] as const;

export type CustomLaunchClassification = (typeof CUSTOM_LAUNCH_CLASSIFICATIONS)[number];

export interface ObservedLaunchState {
  outerWidth: number;
  outerHeight: number;
  devicePixelRatio: number;
}

export interface StartupTiming {
  sessionReadyMs: number;
  fullRoundTripMs: number;
}

export interface CustomLaunchProviderResult {
  provider: string;
  classification: CustomLaunchClassification | null;
  launchArgsExposed: boolean;
  launchArgsParameter: string | null;
  skipped: boolean;
  skipReason?: string;
  defaultStartup: StartupTiming | null;
  customLaunchStartup: StartupTiming | null;
  observed: ObservedLaunchState | null;
  windowSizeApplied: boolean | null;
  deviceScaleFactorApplied: boolean | null;
  errorMessage?: string;
}

export interface LaunchProbePage {
  evaluate: (pageFunction: () => ObservedLaunchState) => Promise<ObservedLaunchState>;
}

export interface LaunchProbeBrowser {
  pages: () => Promise<LaunchProbePage[]>;
  newPage: () => Promise<LaunchProbePage>;
  close: () => Promise<void>;
}

export interface LaunchProbeDeps {
  connect: (browserWSEndpoint: string) => Promise<LaunchProbeBrowser>;
  now?: () => number;
}

const PROBE_TARGET: Target = {
  id: 'custom-launch-probe',
  url: 'about:blank',
  containsText: '',
};

const RESTRICTED_ERROR =
  /\b(allowlist|not allowed|unsupported (?:argument|flag|launch)|unknown (?:argument|flag)|disallowed|invalid (?:argument|flag)|launch.?args?|browserArgs|chrome_args|chrome flags?|command[- ]line flags?)\b/i;

export function readLaunchState(): ObservedLaunchState {
  // Evaluated inside Chromium. Read from globalThis so this module typechecks without DOM libs.
  const view = globalThis as unknown as ObservedLaunchState;
  return {
    outerWidth: view.outerWidth,
    outerHeight: view.outerHeight,
    devicePixelRatio: view.devicePixelRatio,
  };
}

export function windowSizeApplied(observed: ObservedLaunchState): boolean {
  return (
    observed.outerWidth === EXPECTED_LAUNCH_STATE.outerWidth &&
    observed.outerHeight === EXPECTED_LAUNCH_STATE.outerHeight
  );
}

export function deviceScaleFactorApplied(observed: ObservedLaunchState): boolean {
  return observed.devicePixelRatio === EXPECTED_LAUNCH_STATE.devicePixelRatio;
}

export function launchFlagsApplied(observed: ObservedLaunchState): boolean {
  return windowSizeApplied(observed) && deviceScaleFactorApplied(observed);
}

export function classifyLaunchArgsSupport(input: {
  launchArgsExposed: boolean;
  apiAccepted: boolean;
  flagsApplied: boolean;
  restricted: boolean;
}): CustomLaunchClassification {
  if (!input.launchArgsExposed) return 'unsupported';
  if (input.restricted) return 'restricted';
  if (input.apiAccepted && input.flagsApplied) return 'verified_supported';
  if (input.apiAccepted) return 'accepted_not_applied';
  return 'restricted';
}

export function isLaunchArgRejection(err: unknown): boolean {
  const message = errorMessage(err);
  if (
    /\b(401|403|429)\b/.test(message) ||
    /too many requests|rate limit exceeded|unauthorized|forbidden/i.test(message)
  ) {
    return false;
  }
  return RESTRICTED_ERROR.test(message) || (/\b400\b/.test(message) && /flag|arg|launch|allow/i.test(message));
}

export function sanitizeProbeError(message: string): string {
  return message
    .replace(/token=[^&\s]+/gi, 'token=REDACTED')
    .replace(/(api[_-]?key|authorization|bearer)\s*[:=]\s*[^&\s]+/gi, '$1=REDACTED')
    .replace(/wss:\/\/[^\s]+/gi, 'wss://REDACTED');
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === 'object' && 'message' in err) return String((err as { message: unknown }).message);
  return String(err);
}

export function defaultLaunchProbeDeps(): LaunchProbeDeps {
  return {
    connect: async (browserWSEndpoint) => {
      const browser = await puppeteer.connect({
        browserWSEndpoint,
        protocolTimeout: PROTOCOL_TIMEOUT_MS,
        defaultViewport: null,
      });
      return {
        pages: async () => (await browser.pages()) as unknown as LaunchProbePage[],
        newPage: async () => (await browser.newPage()) as unknown as LaunchProbePage,
        close: async () => {
          await browser.close();
        },
      };
    },
  };
}

async function usablePage(browser: LaunchProbeBrowser): Promise<LaunchProbePage> {
  const [existing] = await browser.pages();
  return existing ?? (await browser.newPage());
}

async function closeSession(
  provider: Provider,
  session: ProviderSession | undefined,
  browser: LaunchProbeBrowser | undefined,
): Promise<void> {
  if (browser) {
    try {
      await withTimeout(browser.close(), CLEANUP_TIMEOUT_MS, `browser.close() exceeded ${CLEANUP_TIMEOUT_MS}ms`);
    } catch (err) {
      console.error(`${provider.name}: failed to close CDP connection:`, err instanceof Error ? err.message : err);
    }
  }
  if (provider.teardown && session) {
    const { teardown } = provider;
    try {
      await retryOnRateLimit(() =>
        withTimeout(teardown(session), CLEANUP_TIMEOUT_MS, `teardown exceeded ${CLEANUP_TIMEOUT_MS}ms`),
      );
    } catch (err) {
      console.error(`${provider.name}: failed to tear down session:`, err instanceof Error ? err.message : err);
    }
  }
}

async function openAndMeasure(
  provider: Provider,
  launchArgs: readonly string[] | undefined,
  deps: LaunchProbeDeps,
): Promise<{ timing: StartupTiming; observed: ObservedLaunchState | null }> {
  const now = deps.now ?? Date.now;
  const started = now();
  let session: ProviderSession | undefined;
  let browser: LaunchProbeBrowser | undefined;
  try {
    session = await retryOnRateLimit(() =>
      provider.setup({ stealth: 'none', target: PROBE_TARGET, ...(launchArgs ? { launchArgs } : {}) }),
    );
    browser = await retryOnRateLimit(() => deps.connect(session!.browserWSEndpoint));
    const page = await usablePage(browser);
    const sessionReadyMs = now() - started - (session.setupOverheadMs ?? 0);
    const observed = launchArgs ? await page.evaluate(readLaunchState) : null;
    await closeSession(provider, session, browser);
    browser = undefined;
    session = undefined;
    return {
      timing: {
        sessionReadyMs,
        fullRoundTripMs: now() - started,
      },
      observed,
    };
  } catch (err) {
    await closeSession(provider, session, browser);
    throw err;
  }
}

export async function probeProviderLaunchArgs(
  provider: Provider,
  deps: LaunchProbeDeps = defaultLaunchProbeDeps(),
): Promise<CustomLaunchProviderResult> {
  const launchArgsParameter = provider.launchArgsParameter ?? null;
  const launchArgsExposed = Boolean(launchArgsParameter);
  if (!launchArgsExposed) {
    return {
      provider: provider.name,
      classification: 'unsupported',
      launchArgsExposed: false,
      launchArgsParameter: null,
      skipped: false,
      defaultStartup: null,
      customLaunchStartup: null,
      observed: null,
      windowSizeApplied: null,
      deviceScaleFactorApplied: null,
    };
  }

  let defaultStartup: StartupTiming;
  try {
    defaultStartup = (await openAndMeasure(provider, undefined, deps)).timing;
  } catch (err) {
    return {
      provider: provider.name,
      classification: null,
      launchArgsExposed: true,
      launchArgsParameter,
      skipped: false,
      defaultStartup: null,
      customLaunchStartup: null,
      observed: null,
      windowSizeApplied: null,
      deviceScaleFactorApplied: null,
      errorMessage: sanitizeProbeError(`default startup failed: ${errorMessage(err)}`),
    };
  }

  try {
    const custom = await openAndMeasure(provider, CUSTOM_LAUNCH_FLAGS, deps);
    const observed = custom.observed;
    if (!observed) {
      return {
        provider: provider.name,
        classification: null,
        launchArgsExposed: true,
        launchArgsParameter,
        skipped: false,
        defaultStartup,
        customLaunchStartup: custom.timing,
        observed: null,
        windowSizeApplied: null,
        deviceScaleFactorApplied: null,
        errorMessage: 'custom launch session opened but in-page verification returned no window state',
      };
    }
    const appliedWindow = windowSizeApplied(observed);
    const appliedScale = deviceScaleFactorApplied(observed);
    return {
      provider: provider.name,
      classification: classifyLaunchArgsSupport({
        launchArgsExposed: true,
        apiAccepted: true,
        flagsApplied: appliedWindow && appliedScale,
        restricted: false,
      }),
      launchArgsExposed: true,
      launchArgsParameter,
      skipped: false,
      defaultStartup,
      customLaunchStartup: custom.timing,
      observed,
      windowSizeApplied: appliedWindow,
      deviceScaleFactorApplied: appliedScale,
    };
  } catch (err) {
    const restricted = isLaunchArgRejection(err);
    return {
      provider: provider.name,
      classification: restricted
        ? classifyLaunchArgsSupport({
            launchArgsExposed: true,
            apiAccepted: false,
            flagsApplied: false,
            restricted: true,
          })
        : null,
      launchArgsExposed: true,
      launchArgsParameter,
      skipped: false,
      defaultStartup,
      customLaunchStartup: null,
      observed: null,
      windowSizeApplied: null,
      deviceScaleFactorApplied: null,
      errorMessage: sanitizeProbeError(errorMessage(err)),
    };
  }
}

export function skippedProviderResult(provider: Provider, missing: string[]): CustomLaunchProviderResult {
  return {
    provider: provider.name,
    classification: null,
    launchArgsExposed: Boolean(provider.launchArgsParameter),
    launchArgsParameter: provider.launchArgsParameter ?? null,
    skipped: true,
    skipReason: `missing required env var(s): ${missing.join(', ')}`,
    defaultStartup: null,
    customLaunchStartup: null,
    observed: null,
    windowSizeApplied: null,
    deviceScaleFactorApplied: null,
  };
}

export function formatCustomLaunchSummary(results: CustomLaunchProviderResult[]): string {
  const lines = [
    'Custom launch arguments capability check',
    `Flags: ${CUSTOM_LAUNCH_FLAGS.join(' ')}`,
    'This probe is separate from the Track 1 Speed leaderboard and does not change published rankings.',
    '',
  ];
  for (const result of results) {
    if (result.skipped) {
      lines.push(`${result.provider}: skipped (${result.skipReason})`);
      continue;
    }
    const classification = result.classification ?? 'unclassified';
    const timing =
      result.defaultStartup && result.customLaunchStartup
        ? `; sessionReadyMs default=${result.defaultStartup.sessionReadyMs} custom=${result.customLaunchStartup.sessionReadyMs}`
        : result.defaultStartup
          ? `; sessionReadyMs default=${result.defaultStartup.sessionReadyMs}`
          : '';
    const observed = result.observed
      ? `; observed outer=${result.observed.outerWidth}x${result.observed.outerHeight} dpr=${result.observed.devicePixelRatio}`
      : '';
    const error = result.errorMessage ? `; ${result.errorMessage}` : '';
    lines.push(`${result.provider}: ${classification}${timing}${observed}${error}`);
  }
  return lines.join('\n');
}
