// Normalizes runner-region identifiers for storage and formats them for human-facing output.

const REGION_ACRONYMS = new Set(['ap', 'eu', 'uk', 'us']);

/** Converts a declared runner region to the canonical lowercase kebab-case identifier. */
export function normalizeRunnerRegion(region: string): string {
  return region
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Converts a canonical runner-region identifier to a reader-facing label. */
export function formatRunnerRegion(region: string): string {
  return normalizeRunnerRegion(region)
    .split('-')
    .map((part) => (REGION_ACRONYMS.has(part) ? part.toUpperCase() : `${part.charAt(0).toUpperCase()}${part.slice(1)}`))
    .join(' ');
}
