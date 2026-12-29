/**
 * Compact Speed highlight helpers. The homepage card ranks full round trip and
 * draws startup, navigation, and teardown as scaled shares of that same bar.
 * The published medians stay unchanged; only the bar widths are scaled so the
 * parts fill the bar when those medians do not add up to the median total.
 */

export interface SpeedHighlightParts {
  startupMs: number | null;
  navMs: number | null;
  teardownMs: number | null;
  fullMs: number;
}

export interface SpeedSegmentWidths {
  startupPct: number;
  navPct: number;
  teardownPct: number;
  /** Unlabeled remainder when teardown cannot be derived. */
  restPct: number;
}

function presentMs(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  return Math.max(0, value);
}

/** Teardown from the medians shown. Null when startup or navigation is missing. */
export function teardownFromMedians(
  fullMs: number,
  startupMs: number | null | undefined,
  navMs: number | null | undefined,
): number | null {
  const startup = presentMs(startupMs);
  const nav = presentMs(navMs);
  if (startup == null || nav == null || !Number.isFinite(fullMs)) return null;
  return Math.max(0, fullMs - startup - nav);
}

export function speedHighlightParts(
  fullMs: number,
  startupMs: number | null | undefined,
  navMs: number | null | undefined,
): SpeedHighlightParts {
  return {
    startupMs: presentMs(startupMs),
    navMs: presentMs(navMs),
    teardownMs: teardownFromMedians(fullMs, startupMs, navMs),
    fullMs,
  };
}

/**
 * Segment widths as percentages of the filled bar. Known parts are scaled so
 * they fill the bar. Negatives are already clamped on the input parts.
 */
export function speedSegmentWidths(parts: SpeedHighlightParts): SpeedSegmentWidths {
  const startup = parts.startupMs ?? 0;
  const nav = parts.navMs ?? 0;
  const teardown = parts.teardownMs;
  const known = startup + nav + (teardown ?? 0);
  if (!Number.isFinite(parts.fullMs) || parts.fullMs <= 0 || known <= 0) {
    return { startupPct: 0, navPct: 0, teardownPct: 0, restPct: 100 };
  }
  if (teardown != null) {
    return {
      startupPct: (startup / known) * 100,
      navPct: (nav / known) * 100,
      teardownPct: (teardown / known) * 100,
      restPct: 0,
    };
  }
  const scaleBase = Math.max(parts.fullMs, known);
  const startupPct = parts.startupMs == null ? 0 : (startup / scaleBase) * 100;
  const navPct = parts.navMs == null ? 0 : (nav / scaleBase) * 100;
  return {
    startupPct,
    navPct,
    teardownPct: 0,
    restPct: Math.max(0, 100 - startupPct - navPct),
  };
}

export type SpeedSegmentKind = 'startup' | 'navigation' | 'teardown';

const SEGMENT_LABEL: Record<SpeedSegmentKind, string> = {
  startup: 'Startup',
  navigation: 'Navigation',
  teardown: 'Teardown',
};

/** Visible tooltip for one segment. */
export function speedSegmentTooltip(kind: SpeedSegmentKind, ms: number, format: (v: number) => string): string {
  return `${SEGMENT_LABEL[kind]} ${format(ms)}`;
}

/** Accessible name for one segment, including the provider. */
export function speedSegmentAriaLabel(
  provider: string,
  kind: SpeedSegmentKind,
  ms: number,
  format: (v: number) => string,
): string {
  return `${provider} ${kind} ${format(ms)}`;
}

/** Screen-reader copy for the row. Omits any part that is missing. */
export function speedHighlightDetail(parts: SpeedHighlightParts, format: (v: number) => string): string {
  const bits: string[] = [];
  if (parts.startupMs != null) bits.push(`Startup ${format(parts.startupMs)}`);
  if (parts.navMs != null) bits.push(`Navigation ${format(parts.navMs)}`);
  if (parts.teardownMs != null) bits.push(`Teardown ${format(parts.teardownMs)}`);
  bits.push(`Full round trip ${format(parts.fullMs)}`);
  return bits.join(' · ');
}
