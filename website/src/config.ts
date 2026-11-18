/** Figures backed by fewer samples than this render as provisional (rule 3.2). */
export const MIN_SAMPLES = 5;

/** Antibot cells backed by fewer targets than this render as provisional (rule 3.6). */
export const MIN_TARGETS = 5;

/** Default volume for the cost projector, sessions per month. */
export const PROJECTOR_DEFAULT_SESSIONS = 10_000;

/**
 * Default concurrency for the cost projector: the lowest setting at which every provider with a free tier is
 * on a paid plan (free tiers top out at 5 concurrent), so the default compares paid plans.
 */
export const PROJECTOR_DEFAULT_CONCURRENT = 10;

/**
 * Concurrency choices in the cost projector. Each sits at a plan ceiling that changes which plans qualify:
 * free tiers top out at 5, entry paid plans at 10, mid tiers at 25 and 50, and Scale plans at 100.
 */
export const PROJECTOR_CONCURRENCY_OPTIONS = [5, 10, 25, 50, 100] as const;

/**
 * Minimum session length the spend projector and per-1,000-session charts price, in seconds. Benchmark
 * sessions are a single page load (about 2-8 s); a minute is closer to a real automation, and it's past every
 * provider's billing minimum.
 */
export const COST_MIN_SESSION_S = 60;

export const HARNESS_REPO_URL = 'https://github.com/browserless/browser-benchmark';
export const SITE_REPO_URL = HARNESS_REPO_URL;
export const CORRECTIONS_URL = `${HARNESS_REPO_URL}/issues/new?template=correction.yml`;
