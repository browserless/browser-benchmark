'use client';

import type { ReactNode } from 'react';
import { PageHeading } from './PageHeading';
import { MoreNotes, TabRow } from './ui';

/**
 * The metric card (§4.0); every chart on the page is an instance of this
 * one component. Top to bottom: tab row, title + one-line descriptor with
 * direction, coverage line, optional segment chips, the chart, and an inline
 * definition block. All standing elements, never exception states.
 */
export interface MetricCardProps<T extends string> {
  /** Omit for a standalone card with no sibling metrics to switch between — no tab row is rendered. */
  tabs?: { id: T; label: string }[];
  activeTab?: T;
  onTabChange?: (id: T) => void;
  tabsLabel?: string;
  /** Anchor id for the sidebar's sub-heading scrollspy/links; omit for a card no nav entry points at. */
  id?: string;
  title: string;
  descriptor: string;
  /** e.g. "6 of 8 providers shown". Omit when the card has no hidden providers. */
  coverage?: string;
  coverageDetail?: string;
  chips?: ReactNode;
  children: ReactNode;
  definitionTitle: string;
  definition: string;
  /** Buyer-framed context: why this metric moves a provider decision. */
  whyItMatters?: string;
  moreNotes?: string[];
}

export function MetricCard<T extends string>({
  tabs,
  activeTab,
  onTabChange,
  tabsLabel,
  id,
  title,
  descriptor,
  coverage,
  coverageDetail,
  chips,
  children,
  definitionTitle,
  definition,
  whyItMatters,
  moreNotes = [],
}: MetricCardProps<T>) {
  return (
    <section className="rounded-lg border border-line bg-surface">
      {tabs && activeTab && onTabChange && (
        <div className="px-5 pt-3 sm:px-6">
          <TabRow tabs={tabs} active={activeTab} onChange={onTabChange} label={tabsLabel ?? ''} />
        </div>
      )}
      <div className="px-5 py-6 sm:px-6">
        <PageHeading as="h3" id={id} label={title} className="text-lg font-medium text-ink" />
        <p className="mt-1 text-sm text-ink-2">{descriptor}</p>
        {whyItMatters && (
          <p className="mt-2 max-w-3xl text-xs leading-relaxed text-ink-3">
            <span className="font-medium tracking-wide text-ink-2 uppercase">Why this matters: </span>
            {whyItMatters}
          </p>
        )}
        {coverage ? (
          <div className="relative mt-2 text-xs text-ink-3">
            {coverage}
            {coverageDetail ? (
              <details className="group ml-1 inline-block">
                <summary className="cursor-pointer list-none underline decoration-dotted underline-offset-2">
                  why?
                </summary>
                <span className="absolute top-full left-0 z-20 mt-2 block max-w-md rounded-md border border-line bg-surface p-3 leading-relaxed text-ink-2 shadow-lg">
                  {coverageDetail}
                </span>
              </details>
            ) : null}
          </div>
        ) : null}
        {chips ? <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2.5">{chips}</div> : null}
        <div className="mt-6">{children}</div>
        <div className="mt-6 border-t border-line pt-4">
          <h4 className="text-xs font-medium tracking-wide text-ink-2 uppercase">{definitionTitle}</h4>
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-ink-3">{definition}</p>
          <MoreNotes notes={moreNotes} />
        </div>
      </div>
    </section>
  );
}
