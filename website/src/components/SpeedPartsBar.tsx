'use client';

import { useId, useLayoutEffect, useRef, useState } from 'react';
import { fmtDurationMs, providerName } from '@/lib/format';
import {
  speedHighlightDetail,
  speedHighlightParts,
  speedSegmentAriaLabel,
  speedSegmentTooltip,
  speedSegmentWidths,
  type SpeedSegmentKind,
} from '@/lib/speed-highlight';

export const STARTUP_FILL = 'color-mix(in srgb, var(--accent) 46%, white)';
export const NAV_FILL = 'color-mix(in srgb, var(--accent) 72%, white)';
export const TEARDOWN_FILL = 'var(--accent)';
export const REST_FILL = 'color-mix(in srgb, var(--accent) 42%, var(--surface))';

export function SpeedPartsLegend({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-x-2 whitespace-nowrap ${className}`}>
      <span className="inline-flex items-center gap-1">
        <span aria-hidden className="h-2 w-3 rounded-sm" style={{ background: STARTUP_FILL }} />
        Startup
      </span>
      <span className="inline-flex items-center gap-1">
        <span aria-hidden className="h-2 w-3 rounded-sm" style={{ background: NAV_FILL }} />
        Navigation
      </span>
      <span className="inline-flex items-center gap-1">
        <span aria-hidden className="h-2 w-3 rounded-sm" style={{ background: TEARDOWN_FILL }} />
        Teardown
      </span>
    </span>
  );
}

export function SpeedPartsBar({
  provider,
  fullMs,
  startupMs,
  navMs,
  max,
  provisional,
  provisionalOpacity = 0.4,
  bandLo,
  bandHi,
  className = 'h-3',
  minBarPct = 2,
}: {
  provider: string;
  fullMs: number;
  startupMs: number | null;
  navMs: number | null;
  max: number;
  provisional: boolean;
  provisionalOpacity?: number;
  bandLo?: number | null;
  bandHi?: number | null;
  className?: string;
  minBarPct?: number;
}) {
  const tipId = useId();
  const tipRef = useRef<HTMLSpanElement>(null);
  const [active, setActive] = useState<SpeedSegmentKind | null>(null);
  const [pinned, setPinned] = useState<SpeedSegmentKind | null>(null);
  const [tipShift, setTipShift] = useState(0);
  const [tipBelow, setTipBelow] = useState(false);
  const parts = speedHighlightParts(fullMs, startupMs, navMs);
  const widths = speedSegmentWidths(parts);
  const summary = speedHighlightDetail(parts, fmtDurationMs);
  const barPct = Math.max(minBarPct, (fullMs / max) * 100);
  const segmented = parts.startupMs != null || parts.navMs != null;
  const shown = pinned ?? active;
  const tipText =
    shown === 'startup' && parts.startupMs != null
      ? speedSegmentTooltip('startup', parts.startupMs, fmtDurationMs)
      : shown === 'navigation' && parts.navMs != null
        ? speedSegmentTooltip('navigation', parts.navMs, fmtDurationMs)
        : shown === 'teardown' && parts.teardownMs != null
          ? speedSegmentTooltip('teardown', parts.teardownMs, fmtDurationMs)
          : null;

  useLayoutEffect(() => {
    if (!tipText) {
      setTipShift(0);
      setTipBelow(false);
      return;
    }
    const tip = tipRef.current;
    if (!tip) return;
    tip.style.transform = 'none';
    const rect = tip.getBoundingClientRect();
    let shift = 0;
    if (rect.right > window.innerWidth - 8) shift = window.innerWidth - 8 - rect.right;
    if (rect.left + shift < 8) shift += 8 - (rect.left + shift);
    setTipShift(shift);
    const legend = tip.closest('figure')?.querySelector('[data-speed-legend]');
    const legendBottom = legend?.getBoundingClientRect().bottom;
    setTipBelow(legendBottom != null && rect.top < legendBottom + 4);
  }, [tipText]);

  const segments: { kind: SpeedSegmentKind; pct: number; ms: number; fill: string }[] = [];
  if (widths.startupPct > 0 && parts.startupMs != null) {
    segments.push({ kind: 'startup', pct: widths.startupPct, ms: parts.startupMs, fill: STARTUP_FILL });
  }
  if (widths.navPct > 0 && parts.navMs != null) {
    segments.push({ kind: 'navigation', pct: widths.navPct, ms: parts.navMs, fill: NAV_FILL });
  }
  if (widths.teardownPct > 0 && parts.teardownMs != null) {
    segments.push({ kind: 'teardown', pct: widths.teardownPct, ms: parts.teardownMs, fill: TEARDOWN_FILL });
  }

  return (
    <span className={`relative block min-w-0 ${className}`}>
      <span className="sr-only">{summary}</span>
      <span className={`relative block w-full rounded-sm bg-sunken ${className}`}>
        <span
          className="flex h-full overflow-hidden rounded-sm"
          style={{ width: `${barPct}%`, opacity: provisional ? provisionalOpacity : 1 }}
        >
          {segments.map((segment) => (
            <button
              key={segment.kind}
              type="button"
              aria-label={speedSegmentAriaLabel(providerName(provider), segment.kind, segment.ms, fmtDurationMs)}
              aria-describedby={shown === segment.kind ? tipId : undefined}
              className="h-full shrink-0 appearance-none border-0 p-0 outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset"
              style={{
                width: `${segment.pct}%`,
                background: segment.fill,
                filter: shown === segment.kind ? 'brightness(1.18)' : undefined,
              }}
              onMouseEnter={() => setActive(segment.kind)}
              onMouseLeave={() => setActive((current) => (current === segment.kind ? null : current))}
              onFocus={() => setActive(segment.kind)}
              onBlur={() => {
                setActive((current) => (current === segment.kind ? null : current));
                setPinned((current) => (current === segment.kind ? null : current));
              }}
              onClick={(event) => {
                event.stopPropagation();
                setPinned((current) => (current === segment.kind ? null : segment.kind));
              }}
            />
          ))}
          {widths.restPct > 0 || !segmented ? (
            <span
              aria-hidden
              className="h-full min-w-0 flex-1"
              style={{ background: segmented ? REST_FILL : 'var(--accent)' }}
            />
          ) : null}
        </span>
        {bandLo != null && bandHi != null && bandHi > bandLo ? (
          <span
            aria-hidden
            className="absolute top-1/2 h-px -translate-y-1/2 bg-white/60"
            style={{
              left: `${Math.min(100, (bandLo / max) * 100)}%`,
              width: `${Math.min(100, ((bandHi - bandLo) / max) * 100)}%`,
            }}
          >
            <span className="absolute left-0 top-1/2 h-1.5 w-px -translate-y-1/2 bg-white/60" />
            <span className="absolute right-0 top-1/2 h-1.5 w-px -translate-y-1/2 bg-white/60" />
          </span>
        ) : null}
      </span>
      {tipText ? (
        <span
          ref={tipRef}
          id={tipId}
          role="tooltip"
          className={`pointer-events-none absolute left-0 z-20 w-max max-w-[min(22rem,calc(100vw-1rem))] whitespace-normal rounded-md border border-line-strong bg-ground px-2.5 py-1.5 text-left text-xs font-normal leading-snug text-ink shadow-lg ${
            tipBelow ? 'top-full mt-1.5' : 'bottom-full mb-1.5'
          }`}
          style={{ transform: tipShift ? `translateX(${tipShift}px)` : undefined }}
        >
          {tipText}
        </span>
      ) : null}
    </span>
  );
}
