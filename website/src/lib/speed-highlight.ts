/**
 * Compact Speed highlight helpers. The homepage card ranks full round trip and
 * draws in-session navigation as a left-hand share of that same bar.
 */

/** Share of the full round-trip bar that is navigation, as a 0-100 width. Null when nav is missing. */
export function navSegmentPercent(navMs: number | null | undefined, fullMs: number): number | null {
  if (navMs == null || !Number.isFinite(navMs) || navMs < 0) return null;
  if (!Number.isFinite(fullMs) || fullMs <= 0) return null;
  return Math.min(100, (navMs / fullMs) * 100);
}

/** Tooltip and screen-reader copy. Omits navigation when that value is missing. */
export function speedHighlightDetail(fullLabel: string, navLabel: string | null): string {
  if (navLabel == null) return `Full round trip ${fullLabel}`;
  return `Navigation ${navLabel} · Full round trip ${fullLabel}`;
}
