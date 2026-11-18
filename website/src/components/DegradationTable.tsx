'use client';

import type { Summary, TargetSet } from '@/lib/aggregate';
import { computeDegradation } from '@/lib/aggregate';
import { fmtSignedPct, fmtSignedPts } from '@/lib/format';
import { ProviderLabel, ProviderTableRow } from './ui';

/**
 * Degradation under load (§4.10): how much worse each provider gets from
 * concurrency 1 (isolated) to 5 (under load). Ranked by round-trip change.
 */
export function DegradationTable({
  summary,
  targetSet,
  antibot,
  comparableOnly,
}: {
  summary: Summary;
  targetSet: TargetSet;
  antibot: string | null;
  comparableOnly: boolean;
}) {
  const ab = targetSet === 'protected' ? antibot : null;
  const all = computeDegradation(summary.cells, summary.providers, targetSet, ab);
  const rows = all
    .filter((d) => !(comparableOnly && d.provisional))
    .filter((d) => d.fullRoundTripPct != null || d.failureRateDelta != null || d.bypassRateDelta != null)
    .sort((a, b) => (b.fullRoundTripPct ?? -Infinity) - (a.fullRoundTripPct ?? -Infinity));
  const excluded = all.filter(
    (d) =>
      (comparableOnly && d.provisional) ||
      (d.fullRoundTripPct == null && d.failureRateDelta == null && d.bypassRateDelta == null),
  );

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[36rem] text-sm">
        <caption className="sr-only">
          Change per provider from concurrency 1 to concurrency 5 on {targetSet} targets.
        </caption>
        <thead>
          <tr className="border-b border-line text-left text-xs text-ink-3">
            <th scope="col" className="py-2 pr-3 font-normal">
              Provider
            </th>
            <th scope="col" className="py-2 pr-3 font-normal">
              Round trip Δ (%)
            </th>
            <th scope="col" className="py-2 pr-3 font-normal">
              Failure rate Δ (pts)
            </th>
            <th scope="col" className="py-2 font-normal">
              Bypass rate Δ (pts)
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => {
            // Bad = degraded under load: slower round trip, more failures, more
            // blocks. A meaningful threshold avoids flagging near-zero noise.
            // The signed number stays, so colour is never the only cue.
            const cell = (value: number | null, bad: boolean, text: string) =>
              d.provisional ? (
                <td className="num py-2 pr-3 text-ink-4">{text}</td>
              ) : (
                <td
                  className="num py-2 pr-3"
                  style={{ color: value != null && bad ? 'var(--danger)' : 'var(--text-primary)' }}
                >
                  {text}
                </td>
              );
            return (
              <ProviderTableRow key={d.provider} slug={d.provider} className="border-b border-line">
                <th scope="row" className="py-2 pr-3 text-left font-normal">
                  <ProviderLabel
                    slug={d.provider}
                    href={`/providers/${d.provider}/`}
                    className={d.provisional ? '!text-ink-4' : ''}
                  />
                  {d.provisional ? <span className="text-ink-4">*</span> : null}
                </th>
                {cell(d.fullRoundTripPct, (d.fullRoundTripPct ?? 0) > 1, fmtSignedPct(d.fullRoundTripPct))}
                {cell(d.failureRateDelta, (d.failureRateDelta ?? 0) > 0.05, fmtSignedPts(d.failureRateDelta))}
                {cell(d.bypassRateDelta, (d.bypassRateDelta ?? 0) < -0.05, fmtSignedPts(d.bypassRateDelta))}
              </ProviderTableRow>
            );
          })}
        </tbody>
      </table>
      {rows.length === 0 && (
        <p className="mt-2 rounded-md border border-line bg-sunken px-4 py-6 text-center text-sm text-ink-2">
          No provider has measurements at both concurrency levels under the current filters.
        </p>
      )}
      <p className="mt-2 text-xs text-ink-3">
        Positive round-trip Δ = slower under load; positive failure Δ = more failures; negative bypass Δ = more sessions
        blocked under load. Values in <span style={{ color: 'var(--danger)' }}>red</span> degraded under load.
        {excluded.length > 0 && (
          <>
            {' '}
            Not shown: {excluded.map((d) => d.provider).join(', ')}; single-sample data or no measurement at one of the
            two levels.
          </>
        )}
      </p>
    </div>
  );
}
