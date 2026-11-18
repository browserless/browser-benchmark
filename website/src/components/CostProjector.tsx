'use client';

import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import {
  COST_MIN_SESSION_S,
  PROJECTOR_CONCURRENCY_OPTIONS,
  PROJECTOR_DEFAULT_CONCURRENT,
  PROJECTOR_DEFAULT_SESSIONS,
} from '@/config';
import type { Summary, TargetSet } from '@/lib/aggregate';
import { findCell } from '@/lib/aggregate';
import { fmtUsd, providerName } from '@/lib/format';
import { cheapestPlanBill, PREPAYMENT_MONTHS } from '@/lib/projection';
import { ChipRow, HoverNote, InfoTip, ProviderLabel, ProviderListRow } from './ui';

/**
 * Monthly spend projector (§4.9). Shows the arithmetic, not just the result.
 * Providers without pricing data render "Not measured"; never $0 (rule 3.1).
 *
 * Concurrency enters twice, both from real data:
 *  - the measured per-session cost basis (sessions cost differently at
 *    concurrency 5 because durations change under load), and
 *  - the cheapest published plan whose concurrency ceiling covers the target,
 *    from the harness's pricing.json plan tables.
 * That plan is also the cheapest for the volume: its fee pays for its included
 * usage, and only usage beyond that is added, at the plan's overage rate.
 */
export function CostProjector({ summary, targetSet }: { summary: Summary; targetSet: TargetSet }) {
  const [sessions, setSessions] = useState(PROJECTOR_DEFAULT_SESSIONS);
  const [concurrent, setConcurrent] = useState(PROJECTOR_DEFAULT_CONCURRENT);
  // Standard (baseline) vs stealth (protected) per-session basis; stealth folds
  // in the measured proxy/CAPTCHA add-ons on protected targets.
  const [set, setSet] = useState<TargetSet>(targetSet);
  const basis: 1 | 5 = concurrent >= 2 ? 5 : 1;

  const rows = summary.providers.map((provider) => {
    const cell = findCell(summary.cells, provider, set, basis, null);
    const plans = summary.pricing?.plans[provider] ?? [];
    const billing = summary.pricing?.sessionBilling[provider] ?? null;
    const bill = cell
      ? cheapestPlanBill(plans, cell.costPerSessionByPlanUsd, sessions, concurrent, COST_MIN_SESSION_S, billing)
      : null;
    // A provider with a plan table but no qualifying published plan (concurrency or volume past every listed
    // plan, leaving only custom pricing or nothing) has an unknown monthly total, never usage alone.
    const noPublishedPlan = !bill && plans.length > 0;
    return {
      provider,
      status: cell?.status ?? 'no_data',
      perSession: bill?.perSessionUsd ?? cell?.costPerSessionUsd ?? null,
      bill,
      provisional: cell?.sampleProvisional ?? true,
      estimated: cell?.costEstimated ?? false,
      note: summary.pricing?.projectionNotes?.[provider]?.[set] ?? null,
      noPublishedPlan,
    };
  });
  const priceable = rows.filter((r) => r.perSession != null && r.status === 'benchmarked');
  // Providers no published plan covers have an unknown plan fee, so their total is unknowable — they can't
  // be ranked against known totals and are all equal (unranked) here.
  const custom = priceable.filter((r) => r.noPublishedPlan).sort((a, b) => a.provider.localeCompare(b.provider));
  const rankable = priceable
    .filter((r) => !r.noPublishedPlan)
    .map((r) => ({ ...r, total: r.bill?.totalUsd ?? r.perSession! * sessions }))
    .sort((a, b) => a.total - b.total);
  // Competition ranking: equal totals share a rank (=N).
  const ranks = new Map<string, { rank: number; tied: boolean }>();
  rankable.forEach((r, i) => {
    const firstSame = rankable.findIndex((o) => o.total === r.total);
    const tied = rankable.filter((o) => o.total === r.total).length > 1;
    ranks.set(r.provider, { rank: firstSame + 1, tied });
    void i;
  });
  const estimatedNames = rankable.filter((r) => r.estimated).map((r) => providerName(r.provider));
  const notes = rankable.flatMap((r) => (r.note ? [r.note] : []));
  const unmeasured = rows.filter((r) => r.perSession == null || r.status !== 'benchmarked');

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <label className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
          <span className="relative inline-flex items-center gap-1.5">
            Monthly sessions
            <InfoTip text="Browser sessions you start in a month." />
          </span>
          <input
            type="number"
            min={1}
            step={1000}
            value={sessions}
            onChange={(e) => setSessions(Math.max(1, Number(e.target.value) || 1))}
            className="num w-32 rounded-md border border-line bg-sunken px-2 py-1 text-ink outline-none focus:border-line-strong"
          />
        </label>
        <label className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
          <span className="relative inline-flex items-center gap-1.5">
            Concurrent sessions
            <InfoTip
              text={`The most running at once. Each provider gets its cheapest plan that allows this many; at ${PROJECTOR_DEFAULT_CONCURRENT}, no provider is on a free tier.`}
            />
          </span>
          <span className="relative inline-flex">
            <select
              value={concurrent}
              onChange={(e) => setConcurrent(Number(e.target.value))}
              className="num cursor-pointer appearance-none rounded-md border border-line bg-sunken py-1 pr-7 pl-2 text-ink outline-none hover:border-line-strong focus:border-line-strong"
            >
              {PROJECTOR_CONCURRENCY_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <ChevronDown
              aria-hidden
              size={12}
              strokeWidth={1.75}
              className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-ink-3"
            />
          </span>
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2">
        <ChipRow
          label="Sessions"
          active={set}
          onChange={(id) => setSet(id as TargetSet)}
          options={[
            { id: 'baseline', label: 'Standard' },
            { id: 'protected', label: 'Stealth' },
          ]}
        />
        <span className="text-xs text-ink-3">
          Priced from {set === 'protected' ? 'protected (stealth)' : 'baseline (standard)'} sessions measured at
          concurrency {basis}
          {basis === 5 ? ' (under load)' : ' (isolated)'}.
        </span>
      </div>

      <ul className="mt-4 space-y-3">
        {rankable.map((r) => {
          const usage = r.perSession! * sessions;
          const rk = ranks.get(r.provider)!;
          // * marks an estimated cost here; single-sample rows say so in words and render greyed.
          const qualifiers = r.estimated || r.note ? '*' : '';
          // The starred total shows its footnote on hover, like the per-1,000 charts.
          const starNote =
            r.note ??
            (r.estimated
              ? `Estimated: ${providerName(r.provider)} didn't record proxy bandwidth this run, so its proxy cost uses the other providers' median on the same targets.`
              : null);
          const plan = r.bill?.plan;
          const included = !plan
            ? ''
            : plan.includedTimeUsd > 0 || plan.includedAddOnUsd > 0
              ? `${fmtUsd(plan.includedTimeUsd, 2)} of browser time and ${fmtUsd(plan.includedAddOnUsd, 2)} of proxy`
              : plan.includedUsageUsd > 0
                ? `${fmtUsd(plan.includedUsageUsd, 2)} of usage`
                : '';
          return (
            <ProviderListRow key={r.provider} slug={r.provider} className="rounded-sm border-b border-line pb-3">
              <div className="grid grid-cols-[2.25rem_10rem_1fr_auto] items-baseline gap-x-2 gap-y-1 max-sm:grid-cols-[2.25rem_1fr]">
                <span className="num pr-2 text-right text-sm text-ink-3">
                  {rk.tied ? '=' : ''}
                  {rk.rank}
                </span>
                <ProviderLabel
                  slug={r.provider}
                  href={`/providers/${r.provider}/`}
                  className={r.provisional ? '!text-ink-4' : ''}
                />
                <span className="num text-xs text-ink-3 max-sm:col-span-2">
                  {sessions.toLocaleString('en-US')} × {fmtUsd(r.perSession, 5)}
                  {r.estimated || r.note ? '*' : ''}
                  {r.provisional ? ' (single-sample)' : ''} = {fmtUsd(usage, 2)} usage
                  {r.bill
                    ? ` · ${r.bill.plan.name} plan ${fmtUsd(r.bill.plan.monthlyUsd, 0)}/mo${r.bill.plan.billedAnnually ? ' billed annually' : ''} (up to ${r.bill.plan.maxConcurrent} concurrent)${included ? `, includes ${included}${r.bill.overageUsd > 0 ? ` + ${fmtUsd(r.bill.overageUsd, 2)} overage` : ''}` : ''}${r.bill.plan.prepaymentUsd > 0 ? ` · unlocks after $${r.bill.plan.prepaymentUsd.toLocaleString('en-US')} paid to date${r.bill.prepaymentBound ? `, counted as ${fmtUsd(r.bill.plan.prepaymentUsd / PREPAYMENT_MONTHS, 2)}/mo over ${PREPAYMENT_MONTHS} months` : ''}` : ''}`
                    : ' · concurrency limits not published; plan fee not added'}
                </span>
                <span className={`num relative text-sm max-sm:col-span-2 ${r.provisional ? 'text-ink-4' : 'text-ink'}`}>
                  {starNote ? (
                    <HoverNote text={starNote} align="end">
                      <span>
                        {r.bill
                          ? `≈ ${fmtUsd(r.total, 2)} / month${qualifiers}`
                          : `${fmtUsd(usage, 2)} / month + plan${qualifiers}`}
                      </span>
                    </HoverNote>
                  ) : r.bill ? (
                    `≈ ${fmtUsd(r.total, 2)} / month${qualifiers}`
                  ) : (
                    `${fmtUsd(usage, 2)} / month + plan${qualifiers}`
                  )}
                </span>
              </div>
            </ProviderListRow>
          );
        })}
      </ul>
      {custom.length > 0 && (
        <div className="mt-3 rounded-md border border-line bg-sunken px-3 py-2">
          <p className="text-xs font-medium text-ink-2">
            No published plan at {concurrent} concurrent for this volume — not ranked
          </p>
          <p className="mt-1 text-xs text-ink-3">
            {custom.map((r) => providerName(r.provider)).join(', ')}: no published plan covers {concurrent} concurrent
            sessions at {sessions.toLocaleString('en-US')} a month (only custom or enterprise pricing, if any), so the
            plan fee and therefore the monthly total are unknown. They rank equally here: unquantifiable, not zero.
          </p>
        </div>
      )}
      {estimatedNames.length > 0 && (
        <p className="mt-3 text-xs text-ink-3">
          * Estimated: {estimatedNames.join(', ')} didn't record proxy bandwidth this run, so its proxy cost uses the
          other providers' median on the same targets.
        </p>
      )}
      {notes.map((note) => (
        <p key={note} className="mt-1 text-xs text-ink-3">
          * {note}
        </p>
      ))}
      {unmeasured.length > 0 && (
        <p className="mt-3 text-xs text-ink-3">
          Not measured:{' '}
          {unmeasured.map((r) => (
            <span key={r.provider} className="mr-2 inline-block">
              <ProviderLabel slug={r.provider} href={`/providers/${r.provider}/`} className="!text-ink-3" /> --
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
