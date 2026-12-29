'use client';

import { HARNESS_REPO_URL } from '@/config';
import type { Summary } from '@/lib/aggregate';
import { antibotName, formatRunnerRegion, providerLogoAlt, providerName } from '@/lib/format';
import { generateFaq, leaderSummaries, type LeaderContext } from '@/lib/leaders';
import { githubResultFile, monthlyRunHistory } from '@/lib/run-history';
import { Check, ChevronDown, Copy } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { LabeledSelect, SectionHeading } from './ui';

/**
 * Sticky anchor nav (§4.3). Methodology lives on the About page. Sections with more than one standalone
 * chart (Reliability, Speed, Cost — see FamilyCards.tsx) carry a `children` entry per chart, one level
 * deep only; the desktop sidebar expands a parent's children while any of them (or the parent itself) is
 * the active scroll target, collapsed otherwise, so the list stays short except around your current
 * position on the page.
 */
interface Anchor {
  href: string;
  label: string;
  children?: { href: string; label: string }[];
}

const ANCHORS: Anchor[] = [
  {
    href: '#speed',
    label: 'Speed',
    children: [
      { href: '#speed-sessionReady', label: 'Session ready' },
      { href: '#speed-navigation', label: 'Navigation' },
      { href: '#speed-fullRoundTrip', label: 'Full round trip' },
      { href: '#speed-consistency', label: 'Consistency' },
    ],
  },
  {
    href: '#reliability',
    label: 'Reliability',
    children: [
      { href: '#reliability-bypass', label: 'Bypass rate' },
      { href: '#reliability-failures', label: 'Infrastructure failures' },
      { href: '#reliability-completion', label: 'Session completion' },
    ],
  },
  { href: '#antibot', label: 'Antibot' },
  {
    href: '#cost',
    label: 'Cost',
    children: [
      { href: '#cost-atScale', label: 'Per browser hour' },
      { href: '#cost-standard', label: 'Per 1,000 (standard)' },
      { href: '#cost-stealth', label: 'Per 1,000 (stealth)' },
      { href: '#cost-projector', label: 'Monthly projector' },
    ],
  },
  { href: '#concurrency', label: 'Concurrency' },
  { href: '#head-to-head', label: 'Head-to-head' },
  { href: '#table', label: 'Full results' },
  { href: '#failures', label: 'Failures' },
  { href: '#faq', label: 'FAQ' },
  { href: '#history', label: 'Run history' },
];

/** Every observable id, parents and children flattened — the scrollspy tracks all of them at once. */
const ALL_ANCHOR_HREFS = ANCHORS.flatMap((a) => [a.href, ...(a.children?.map((c) => c.href) ?? [])]);

/** Shared scrollspy: the heading (parent- or chart-level) currently sitting in the upper band of the viewport. */
function useActiveAnchor(): string | null {
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    const sections = ALL_ANCHOR_HREFS.map((h) => document.getElementById(h.slice(1))).filter(
      (el): el is HTMLElement => el != null,
    );
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActive(`#${entry.target.id}`);
        }
      },
      { rootMargin: '-15% 0px -75% 0px' },
    );
    sections.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  return active;
}

/**
 * Page-section nav (§4.3): a sticky left sidebar from lg upward, where there's room for a legible list
 * of labels rather than a cramped, truncated horizontal strip. Below lg it falls back to a
 * sticky horizontal bar (top level only — no sub-charts, to stay compact), since a permanent sidebar
 * column would eat too much width on a narrow screen. Both share one scrollspy so they never disagree on
 * which section is active.
 */
export function AnchorNav() {
  const active = useActiveAnchor();

  return (
    <>
      <nav
        aria-label="Page sections"
        className="sticky top-0 z-20 -mx-4 overflow-x-auto border-t border-b border-line bg-ground/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6 lg:hidden"
      >
        <div className="mx-auto flex max-w-6xl gap-1 whitespace-nowrap">
          {ANCHORS.map(({ href, label, children }) => {
            const isActive = active === href || (children?.some((c) => c.href === active) ?? false);
            return (
              <a
                key={href}
                href={href}
                aria-current={isActive ? 'true' : undefined}
                className={`rounded px-2 py-1 text-xs ${
                  isActive
                    ? 'bg-surface font-medium text-[var(--accent)]'
                    : 'text-ink-2 hover:bg-surface hover:text-ink'
                }`}
              >
                {label}
              </a>
            );
          })}
        </div>
      </nav>
      <nav
        aria-label="Page sections"
        className="sticky top-8 hidden h-fit w-52 shrink-0 space-y-0.5 self-start lg:block"
      >
        {ANCHORS.map(({ href, label, children }) => {
          const childActive = children?.some((c) => c.href === active) ?? false;
          const isActive = active === href || childActive;
          // Expanded only while this parent (or one of its own children) is the active scroll target —
          // collapsed for every other section, so the list stays short except around the current position.
          const expanded = children && isActive;
          return (
            <div key={href}>
              <a
                href={href}
                aria-current={isActive ? 'true' : undefined}
                aria-expanded={children ? expanded : undefined}
                className={`flex items-center justify-between gap-1 rounded px-3 py-1.5 text-sm ${
                  isActive
                    ? 'bg-surface font-medium text-[var(--accent)]'
                    : 'text-ink-2 hover:bg-surface hover:text-ink'
                }`}
              >
                {label}
                {children && (
                  <ChevronDown
                    aria-hidden
                    size={14}
                    strokeWidth={1.75}
                    className={`shrink-0 transition-transform ${expanded ? '' : '-rotate-90'}`}
                  />
                )}
              </a>
              {expanded && (
                <div className="ml-3 space-y-0.5 border-l border-line pl-2">
                  {children.map((c) => (
                    <a
                      key={c.href}
                      href={c.href}
                      aria-current={active === c.href ? 'true' : undefined}
                      className={`block rounded px-2 py-1 text-xs ${
                        active === c.href ? 'font-medium text-[var(--accent)]' : 'text-ink-3 hover:text-ink'
                      }`}
                    >
                      {c.label}
                    </a>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </nav>
    </>
  );
}

/** Scope statement (§4.4): what was measured and what is excluded, up front. */
export function ScopeStatement() {
  return (
    <div className="max-w-4xl space-y-3">
      <p className="text-sm leading-relaxed text-ink-2">
        Compare headless managed browser providers on real-world performance. Our open browser automation benchmark
        measures reliability, anti-bot bypass, speed, concurrency, and cost across live websites, with transparent
        methodology and raw results.
      </p>
    </div>
  );
}

/**
 * Copy-page split button (§4.2): copies a markdown summary of the current
 * view, with a toggle listing "Open in <LLM>" actions that hand the same
 * summary to an assistant.
 */
const LLM_TARGETS: { label: string; url: (prompt: string) => string }[] = [
  { label: 'Open in Claude', url: (p) => `https://claude.ai/new?q=${encodeURIComponent(p)}` },
  { label: 'Open in ChatGPT', url: (p) => `https://chatgpt.com/?q=${encodeURIComponent(p)}` },
  {
    label: 'Open in Perplexity',
    url: (p) => `https://www.perplexity.ai/search?q=${encodeURIComponent(p)}`,
  },
];

export function CopyPageButton({
  getMarkdown,
  disabled = false,
  markdownHref,
  extraItems = [],
}: {
  getMarkdown: () => string;
  /** Set while the page shows another view's data, so the copy can't pair it with the selected view's URL. */
  disabled?: boolean;
  /** When set, View markdown opens this static file instead of a temporary blob. */
  markdownHref?: string;
  /** Extra markdown destinations shown in the same dropdown. */
  extraItems?: { label: string; href: string }[];
}) {
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);

  const llmPrompt = () =>
    `Here is the current view of the Cloud Browser Benchmark leaderboard (an open comparison of browser automation tools). Help me interpret it, and keep the stated caveats; sample sizes, provisional figures, and not-benchmarked providers; intact in any comparison.\n\n${getMarkdown()}`;

  return (
    <div className="relative inline-flex text-sm">
      <button
        disabled={disabled}
        title={disabled ? 'Available once the selected view has loaded' : undefined}
        onClick={async () => {
          await navigator.clipboard.writeText(getMarkdown());
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        }}
        className="flex items-center gap-1.5 rounded-l-md border border-line bg-surface px-3 py-1.5 text-ink-2 hover:border-line-strong hover:text-ink disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-line disabled:hover:text-ink-2"
      >
        {copied ? <Check aria-hidden size={14} strokeWidth={2} /> : <Copy aria-hidden size={14} strokeWidth={1.75} />}
        {copied ? 'Copied' : 'Copy page'}
      </button>
      <button
        aria-label="More ways to use this page"
        aria-expanded={open && !disabled}
        aria-haspopup="menu"
        disabled={disabled}
        onClick={() => setOpen(!open)}
        className="rounded-r-md border border-l-0 border-line bg-surface px-2 py-1.5 text-ink-2 hover:border-line-strong hover:text-ink disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-line disabled:hover:text-ink-2"
      >
        <ChevronDown aria-hidden size={14} strokeWidth={1.75} className={open && !disabled ? 'rotate-180' : ''} />
      </button>
      {open && !disabled && (
        <div
          role="menu"
          className={`absolute top-full right-0 z-40 mt-1 rounded-md border border-line bg-surface py-1 shadow-lg ${
            extraItems.length > 0 ? 'w-72' : 'w-48'
          }`}
        >
          <button
            role="menuitem"
            onClick={async () => {
              await navigator.clipboard.writeText(getMarkdown());
              setOpen(false);
              setCopied(true);
              setTimeout(() => setCopied(false), 1600);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-ink-2 hover:bg-sunken hover:text-ink"
          >
            <Copy aria-hidden size={13} strokeWidth={1.75} />
            Copy markdown
          </button>
          {markdownHref ? (
            <a
              role="menuitem"
              href={markdownHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOpen(false)}
              className="block w-full px-3 py-1.5 text-left text-ink-2 hover:bg-sunken hover:text-ink"
            >
              View markdown ↗
            </a>
          ) : (
            <button
              role="menuitem"
              onClick={() => {
                const blob = new Blob([getMarkdown()], { type: 'text/plain;charset=utf-8' });
                window.open(URL.createObjectURL(blob), '_blank', 'noopener');
                setOpen(false);
              }}
              className="block w-full px-3 py-1.5 text-left text-ink-2 hover:bg-sunken hover:text-ink"
            >
              View markdown ↗
            </button>
          )}
          {extraItems.map((item) => (
            <a
              key={item.href}
              role="menuitem"
              href={item.href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOpen(false)}
              className="block w-full px-3 py-1.5 text-left text-ink-2 hover:bg-sunken hover:text-ink"
            >
              {item.label}
            </a>
          ))}
          <div role="separator" className="my-1 border-t border-line" />
          {LLM_TARGETS.map((t) => (
            <a
              key={t.label}
              role="menuitem"
              href={t.url(llmPrompt())}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOpen(false)}
              className="block px-3 py-1.5 text-ink-2 hover:bg-sunken hover:text-ink"
            >
              {t.label} ↗
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

/** Same Copy page control, for a server page that already built the markdown string. */
export function CopyPageMarkdownButton({
  markdown,
  markdownHref,
  extraItems,
}: {
  markdown: string;
  markdownHref?: string;
  extraItems?: { label: string; href: string }[];
}) {
  return <CopyPageButton getMarkdown={() => markdown} markdownHref={markdownHref} extraItems={extraItems} />;
}

/** Leader summaries (§4.14); generated from the aggregation layer, never hand-written. */
export function LeaderSummaries({ summary, ctx }: { summary: Summary; ctx: LeaderContext }) {
  const lines = useMemo(() => leaderSummaries(summary, ctx), [summary, ctx]);
  return (
    <div className="rounded-lg border border-line bg-surface px-4 py-3">
      <h3 className="text-xs font-medium tracking-wide text-ink-3 uppercase">
        Current leaders; generated from this run’s data
      </h3>
      <ul className="mt-2 space-y-1.5">
        {lines.map((line, i) => (
          <li key={i} className="text-sm text-ink-2">
            {line}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** FAQ (§4.15); answers regenerated from the parsed data every run. */
export function FaqSection({ summary }: { summary: Summary }) {
  const faq = useMemo(() => generateFaq(summary), [summary]);
  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faq.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })),
  };
  return (
    <section>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, '\\u003c') }}
      />
      <SectionHeading id="faq" title="FAQ" />
      <div className="space-y-2">
        {faq.map((item) => (
          <details key={item.question} className="rounded-lg border border-line bg-surface px-4 py-3">
            <summary className="cursor-pointer text-sm font-medium text-ink">{item.question}</summary>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-2">{item.answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

/** Failure explorer (§4.16): every non-passing row, grouped by classification, filterable by provider. */
export function FailureExplorer({
  summary,
  rowsReady = true,
  rowsFailed = false,
  onNeedRows,
}: {
  summary: Summary;
  /** False until the per-target rows have been fetched. */
  rowsReady?: boolean;
  rowsFailed?: boolean;
  /** Called when the section nears the viewport, so the rows load before anyone reaches it. */
  onNeedRows?: () => void;
}) {
  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = sectionRef.current;
    if (rowsReady || !onNeedRows || !el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onNeedRows();
      },
      { rootMargin: '800px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [rowsReady, onNeedRows]);
  const [group, setGroup] = useState<'harness_error' | 'infra_failure' | 'blocked'>('blocked');
  const [provider, setProvider] = useState<string>('all');
  const scoped = summary.rows.filter((r) => provider === 'all' || r.provider === provider);
  const failing = scoped.filter((r) => r.status === group);
  // Counts come from the precomputed per-provider stats so they're right before the rows arrive.
  const stats = (provider === 'all' ? summary.providers : [provider]).map((p) => summary.providerRowStats[p]);
  const sum = (key: 'blocked' | 'infraFailure' | 'harnessError') =>
    stats.reduce((total, s) => total + (s?.[key] ?? 0), 0);
  const counts = {
    blocked: sum('blocked'),
    infra_failure: sum('infraFailure'),
    harness_error: sum('harnessError'),
  };
  const labels = {
    blocked: `Blocked by antibot (${counts.blocked})`,
    infra_failure: `Infrastructure failures (${counts.infra_failure})`,
    harness_error: `Not benchmarked; config/billing errors (${counts.harness_error})`,
  } as const;
  return (
    <section ref={sectionRef}>
      <SectionHeading id="failures" title="Failure explorer" />
      <p className="mb-3 max-w-3xl text-sm text-ink-2">
        Every non-passing row in the current run, with its raw error text. Blocked (the antibot won), infrastructure
        failure (timeout, 5xx), and config/billing error (the provider never really ran) are different facts and are
        never merged.
      </p>
      <div className="mb-4 overflow-x-auto rounded-lg border border-line">
        <table className="w-full min-w-[32rem] text-xs">
          <caption className="sr-only">Failure counts by provider and failure type for the current run</caption>
          <thead className="bg-sunken text-left text-ink-3">
            <tr>
              <th scope="col" className="p-2 font-normal">
                Provider
              </th>
              <th scope="col" className="p-2 font-normal">
                Blocked by antibot
              </th>
              <th scope="col" className="p-2 font-normal">
                Infrastructure failures
              </th>
              <th scope="col" className="p-2 font-normal">
                Not benchmarked
              </th>
            </tr>
          </thead>
          <tbody>
            {summary.providers.map((p) => {
              const stats = summary.providerRowStats[p];
              return (
                <tr key={p} className="border-t border-line">
                  <th scope="row" className="p-2 text-left font-normal text-ink">
                    {providerName(p)}
                  </th>
                  <td className="num p-2 text-ink-2">{stats?.blocked ?? 0}</td>
                  <td className="num p-2 text-ink-2">{stats?.infraFailure ?? 0}</td>
                  <td className="num p-2 text-ink-2">{stats?.harnessError ?? 0}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Failure class" className="flex flex-wrap gap-1">
          {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
            <button
              key={k}
              aria-pressed={group === k}
              onClick={() => setGroup(k)}
              className={`rounded-full border px-3 py-1 text-xs ${
                group === k
                  ? 'border-accent/60 bg-accent/15 text-ink'
                  : 'border-line text-ink-2 hover:border-line-strong'
              }`}
            >
              {labels[k]}
            </button>
          ))}
        </div>
        <LabeledSelect
          label="Provider"
          value={provider}
          onChange={setProvider}
          options={[
            { value: 'all', label: 'All' },
            ...summary.providers.map((p) => ({ value: p, label: providerName(p) })),
          ]}
          icon={
            provider !== 'all' ? (
              <img
                src={`/logos/${provider}.png`}
                alt={providerLogoAlt(provider)}
                width={16}
                height={16}
                className="logo-mono h-4 w-4 rounded-[3px]"
              />
            ) : undefined
          }
        />
      </div>
      <div className="max-h-96 overflow-auto rounded-lg border border-line">
        <table className="w-full min-w-[44rem] text-xs">
          <thead className="sticky top-0 bg-sunken text-left text-ink-3">
            <tr>
              <th scope="col" className="p-2 font-normal">
                Provider
              </th>
              <th scope="col" className="p-2 font-normal">
                Target URL
              </th>
              <th scope="col" className="p-2 font-normal">
                Set / antibot
              </th>
              <th scope="col" className="p-2 font-normal">
                Conc.
              </th>
              <th scope="col" className="p-2 font-normal">
                Raw error
              </th>
            </tr>
          </thead>
          <tbody>
            {failing.map((r, i) => (
              <tr key={`${r.provider}-${r.target}-${r.concurrency}-${i}`} className="border-t border-line align-top">
                <td className="p-2">{providerName(r.provider)}</td>
                <td className="max-w-[26rem] p-2 text-ink-2">
                  <a
                    href={r.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="break-all hover:text-[var(--accent)] hover:underline"
                  >
                    {r.url}
                  </a>
                </td>
                <td className="p-2 text-ink-3">
                  {r.targetSet}
                  {r.antibot ? ` / ${antibotName(r.antibot)}` : ''}
                </td>
                <td className="num p-2 text-ink-3">{r.concurrency}</td>
                <td className="p-2 break-all text-ink-3">
                  {r.errorMessages.length > 0
                    ? r.errorMessages.join(' · ')
                    : '(no error text; content assertion failed)'}
                </td>
              </tr>
            ))}
            {!rowsReady && (
              <tr>
                <td colSpan={5} className="p-4 text-center text-ink-3" aria-busy={!rowsFailed}>
                  {rowsFailed ? "Couldn't load the rows. Reload the page to try again." : 'Loading rows…'}
                </td>
              </tr>
            )}
            {rowsReady && failing.length === 0 && (
              <tr>
                <td colSpan={5} className="p-4 text-center text-ink-3">
                  No rows in this class for the current run.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** The fields the methodology copy reads; the about page passes only these so its HTML stays small. */
export type MethodologySummary = Pick<Summary, 'meta' | 'protectedMeasuredFrom' | 'providers' | 'targetCounts'>;

/** A concise, project-wide methodology for the public About page. */
export function MethodologySection({ summary }: { summary: MethodologySummary }) {
  const m = summary.meta;
  const toc: [string, string][] = [
    ['why', 'Why it exists'],
    ['tracks', 'The two tracks'],
    ['run', 'How a run works'],
    ['scoring', 'How results are scored'],
    ['trust', 'Fairness & reproducibility'],
    ['limits', 'Limits'],
  ];

  return (
    <section className="space-y-12">
      <nav
        aria-label="Methodology contents"
        className="flex flex-wrap gap-x-3 gap-y-1 rounded-lg border border-line bg-surface px-4 py-3 text-xs"
      >
        {toc.map(([id, label]) => (
          <a key={id} href={`#${id}`} className="text-ink-2 hover:text-[var(--accent)]">
            {label}
          </a>
        ))}
      </nav>

      <div id="why" className="scroll-mt-24 space-y-3">
        <h2 className="font-display text-xl text-ink">Why this benchmark exists</h2>
        <div className="max-w-3xl space-y-3 text-sm leading-relaxed text-ink-2">
          <p>
            Browser providers are difficult to compare from feature lists alone. A fast session may struggle on a
            protected site, a strong stealth product may slow down under load, and an agent that completes a simple
            lookup may fail on a form or cart flow.
          </p>
          <p>
            The Cloud Browser Benchmark turns those trade-offs into repeatable tests. It asks two separate questions:
            how well does the browser infrastructure perform, and how reliably can a hosted browser agent finish real
            web tasks? The tracks stay separate because speed and task completion are different product decisions.
          </p>
        </div>
      </div>

      <div id="tracks" className="scroll-mt-24 space-y-4">
        <div>
          <h2 className="font-display text-xl text-ink">The two tracks</h2>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-2">
            Both tracks use versioned inputs and preserve the raw results. They differ in what they run and what counts
            as success.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <article className="rounded-lg border border-line bg-surface p-5 sm:p-6">
            <p className="text-xs font-medium tracking-wide text-[var(--accent)] uppercase">Track 1 · Infrastructure</p>
            <h3 className="mt-2 font-display text-lg text-ink">Can the browser start, load, and get through?</h3>
            <p className="mt-2 text-sm leading-relaxed text-ink-2">
              {summary.providers.length} managed browser providers are tested on {summary.targetCounts.baseline} open
              pages and {summary.targetCounts.protected} pages protected by real bot defenses. Each target is sampled{' '}
              {m.sampleSize} times at one session and five concurrent sessions.
            </p>
            <ul className="mt-4 space-y-2 text-xs leading-relaxed text-ink-3">
              <li>
                <span className="font-medium text-ink-2">Reliability:</span> bypass, block, failure, and completion
                rates
              </li>
              <li>
                <span className="font-medium text-ink-2">Speed:</span> session ready, navigation, full round trip, and
                consistency
              </li>
              <li>
                <span className="font-medium text-ink-2">Cost:</span> published browser time plus measurable stealth
                add-ons
              </li>
            </ul>
            <a href="/" className="mt-4 inline-block text-xs text-[var(--accent)] hover:underline">
              View infrastructure results
            </a>
          </article>

          <article className="rounded-lg border border-line bg-surface p-5 sm:p-6">
            <p className="text-xs font-medium tracking-wide text-[var(--accent)] uppercase">Track 2 · Agents</p>
            <h3 className="mt-2 font-display text-lg text-ink">Can the agent finish the job correctly?</h3>
            <p className="mt-2 text-sm leading-relaxed text-ink-2">
              Six hosted agent products run a 15-task default core drawn from a 50-task inventory, one trial per task.
              The default core covers reading and form submission. Search, cart, and artifact tasks stay in the
              inventory until they have an independent verifier.
            </p>
            <ul className="mt-4 space-y-2 text-xs leading-relaxed text-ink-3">
              <li>
                <span className="font-medium text-ink-2">Outcome:</span> judged task completion, not the agent&apos;s
                own success claim
              </li>
              <li>
                <span className="font-medium text-ink-2">Performance:</span> successful-task time, p95 latency, and
                timeout rate
              </li>
              <li>
                <span className="font-medium text-ink-2">Breakdown:</span> results by task and interaction shape
              </li>
            </ul>
          </article>
        </div>
      </div>

      <div id="run" className="scroll-mt-24 space-y-4">
        <div>
          <h2 className="font-display text-xl text-ink">How a run works</h2>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-2">
            Provider-specific code connects to each product. Shared code controls the inputs, timing, classification,
            and output format.
          </p>
        </div>
        <ol role="list" className="max-w-3xl">
          {[
            [
              '1',
              'Choose fixed inputs',
              'A run uses checked-in target or task files, a declared region, and recorded provider settings.',
            ],
            [
              '2',
              'Run each provider',
              'Every provider receives the same applicable workload. One provider failing does not stop the others.',
            ],
            [
              '3',
              'Record the raw outcome',
              'Timings, success state, errors, sample counts, and available costs are written before the site aggregates anything.',
            ],
            [
              '4',
              'Validate and publish',
              'Schemas reject malformed output. Published files record the commit, runtime, input versions, region, and pricing snapshot.',
            ],
          ].map(([number, title, body], index, steps) => (
            <li key={number} className="relative flex gap-4 pb-6 last:pb-0">
              {index < steps.length - 1 && (
                <span aria-hidden className="absolute top-8 bottom-0 left-[15px] w-px bg-line" />
              )}
              <span className="num relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full border border-[var(--accent)] bg-surface text-xs text-[var(--accent)]">
                {number}
              </span>
              <div className="min-w-0 pt-1">
                <h3 className="text-sm font-medium text-ink">{title}</h3>
                <p className="mt-1 max-w-2xl text-xs leading-relaxed text-ink-3">{body}</p>
              </div>
            </li>
          ))}
        </ol>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-line bg-surface p-5">
            <h3 className="text-sm font-medium text-ink">Inside a Track 1 test</h3>
            <p className="mt-2 text-xs leading-relaxed text-ink-3">
              The runner requests a fresh browser, connects, loads a page, and checks for content that should be on the
              real page. That last check matters: a challenge page can still return HTTP 200. A protected visit only
              counts as a bypass when the expected content appears.
            </p>
            <p className="mt-2 text-xs leading-relaxed text-ink-3">
              Baseline pages isolate normal browser performance. Protected pages exercise full stealth. Concurrency 1
              shows an isolated cold start; concurrency 5 includes queueing and contention.
            </p>
          </div>
          <div className="rounded-lg border border-line bg-surface p-5">
            <h3 className="text-sm font-medium text-ink">Inside a Track 2 test</h3>
            <p className="mt-2 text-xs leading-relaxed text-ink-3">
              The vendor&apos;s hosted agent receives a starting URL and a plain-language task. It reasons with its own
              model and tools, then returns an output or artifact. A five-minute limit prevents a stuck task from
              holding a run open forever.
            </p>
            <p className="mt-2 text-xs leading-relaxed text-ink-3">
              The default run uses one trial per task. Additional trials can be requested when plan allocations allow.
              Results are grouped by interaction shape so simple reading cannot hide weaker form work.
            </p>
          </div>
        </div>
      </div>

      <div id="scoring" className="scroll-mt-24 space-y-4">
        <div>
          <h2 className="font-display text-xl text-ink">How results are scored</h2>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-2">
            There is no single “best browser” score. Reliability, speed, and cost remain separate, and the two tracks
            never share a ranking. Start with the workload that resembles yours, then compare the metrics that matter.
          </p>
        </div>
        <div className="overflow-x-auto rounded-lg border border-line bg-surface">
          <table className="w-full min-w-[42rem] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-ink-3">
                <th className="p-3 font-normal">Result</th>
                <th className="p-3 font-normal">What counts</th>
                <th className="p-3 font-normal">What does not count</th>
              </tr>
            </thead>
            <tbody>
              <tr className="align-top">
                <th scope="row" className="p-3 text-left font-medium text-ink">
                  Track 1 bypass
                </th>
                <td className="p-3 text-xs leading-relaxed text-ink-2">The expected real-page content is present.</td>
                <td className="p-3 text-xs leading-relaxed text-ink-3">
                  A request that only reached a challenge or block page.
                </td>
              </tr>
              <tr className="border-t border-line align-top">
                <th scope="row" className="p-3 text-left font-medium text-ink">
                  Track 1 latency
                </th>
                <td className="p-3 text-xs leading-relaxed text-ink-2">
                  Recorded session, navigation, and end-to-end timings from successful work.
                </td>
                <td className="p-3 text-xs leading-relaxed text-ink-3">
                  Failed or blocked attempts treated as fast measurements.
                </td>
              </tr>
              <tr className="border-t border-line align-top">
                <th scope="row" className="p-3 text-left font-medium text-ink">
                  Track 2 success
                </th>
                <td className="p-3 text-xs leading-relaxed text-ink-2">
                  Verified ground truth against the task's independent scoring rule.
                </td>
                <td className="p-3 text-xs leading-relaxed text-ink-3">
                  The agent saying it succeeded, or a run that ended with an error.
                </td>
              </tr>
              <tr className="border-t border-line align-top">
                <th scope="row" className="p-3 text-left font-medium text-ink">
                  Missing data
                </th>
                <td className="p-3 text-xs leading-relaxed text-ink-2">
                  A dash or “not benchmarked,” with the reason preserved.
                </td>
                <td className="p-3 text-xs leading-relaxed text-ink-3">
                  A made-up zero that would unfairly change a ranking.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="max-w-3xl text-xs leading-relaxed text-ink-3">
          Track 2 uses deterministic checks: fact answers match versioned or live ground truth. There is no
          plausibility-only judge. Inventory tasks without an independent verifier stay out of the default core.
        </p>
      </div>

      <div id="trust" className="scroll-mt-24 space-y-4">
        <div>
          <h2 className="font-display text-xl text-ink">Fairness and reproducibility</h2>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-2">
            A benchmark is useful only when its assumptions are visible. These rules are built into the runner and
            published result format.
          </p>
        </div>
        <dl className="grid gap-x-8 gap-y-4 rounded-lg border border-line bg-surface p-5 sm:grid-cols-2 sm:p-6">
          <div>
            <dt className="text-sm font-medium text-ink">Same workload</dt>
            <dd className="mt-1 text-xs leading-relaxed text-ink-3">
              Providers in a track receive the same versioned inputs and trial settings.
            </dd>
          </div>
          <div>
            <dt className="text-sm font-medium text-ink">Region is part of the result</dt>
            <dd className="mt-1 text-xs leading-relaxed text-ink-3">
              Each measurement is labeled with its origin, and runs from different origins are never averaged together.
              This view&apos;s primary run is from {formatRunnerRegion(m.region)}.
              {summary.protectedMeasuredFrom
                ? ` Protected-site results come from the ${formatRunnerRegion(summary.protectedMeasuredFrom)} run in the same benchmark version.`
                : ' Protected-site results use the same origin.'}
            </dd>
          </div>
          <div>
            <dt className="text-sm font-medium text-ink">No silent imputation</dt>
            <dd className="mt-1 text-xs leading-relaxed text-ink-3">
              Unknown cost, tokens, steps, or failed measurements stay unknown instead of becoming zero.
            </dd>
          </div>
          <div>
            <dt className="text-sm font-medium text-ink">Versioned evidence</dt>
            <dd className="mt-1 text-xs leading-relaxed text-ink-3">
              This run records target schemas v{m.targetSetSchemaVersions.baseline}/v
              {m.targetSetSchemaVersions.protected}, pricing schema v{m.pricingSchemaVersion}, Node {m.nodeVersion}, and
              the producing commit.
            </dd>
          </div>
          <div>
            <dt className="text-sm font-medium text-ink">Spend safeguards</dt>
            <dd className="mt-1 text-xs leading-relaxed text-ink-3">
              Paid schedules require an explicit enable flag, and Track 2 checks projected plan usage before starting.
            </dd>
          </div>
          <div>
            <dt className="text-sm font-medium text-ink">Author disclosure</dt>
            <dd className="mt-1 text-xs leading-relaxed text-ink-3">
              Browserless maintains the benchmark and is also measured. Code, raw data, caveats, and corrections stay
              public.
            </dd>
          </div>
        </dl>

        <div className="rounded-lg border border-line bg-surface p-5 sm:p-6">
          <h3 className="text-sm font-medium text-ink">Reproduce a run</h3>
          <p className="mt-2 max-w-3xl text-xs leading-relaxed text-ink-3">
            Check out the commit recorded with a result, use the pinned Node and npm versions, add keys for the
            providers you want, and declare the same region. Live benchmark commands can create billable usage.
          </p>
          <pre className="mt-3 overflow-x-auto rounded bg-sunken px-3 py-3 text-xs leading-relaxed text-ink-2">
            {`git clone ${HARNESS_REPO_URL}
cd browser-benchmark
nvm install "$(cat .nvmrc)" && nvm use "$(cat .nvmrc)"
npm ci
cp .env.example .env
export BENCHMARK_REGION=${m.region}
npm run benchmark:infrastructure   # Track 1 · billable
npm run benchmark:agentic          # Track 2 · billable`}
          </pre>
          <p className="mt-3 text-xs leading-relaxed text-ink-3">
            The{' '}
            <a
              href={`${HARNESS_REPO_URL}/blob/main/benchmark/METHODOLOGY.md`}
              className="text-[var(--accent)] hover:underline"
              rel="noopener noreferrer"
            >
              detailed methodology
            </a>{' '}
            explains measurement and scoring. The{' '}
            <a
              href={`${HARNESS_REPO_URL}/blob/main/benchmark/README.md`}
              className="text-[var(--accent)] hover:underline"
              rel="noopener noreferrer"
            >
              operator guide
            </a>{' '}
            covers setup and commands, and the{' '}
            <a
              href={`${HARNESS_REPO_URL}/tree/main/official_results`}
              className="text-[var(--accent)] hover:underline"
              rel="noopener noreferrer"
            >
              official results
            </a>{' '}
            directory contains the files this site reads.
          </p>
        </div>
      </div>

      <div id="limits" className="scroll-mt-24 space-y-3">
        <h2 className="font-display text-xl text-ink">What this benchmark cannot tell you</h2>
        <ul className="max-w-3xl space-y-2 rounded-lg border border-line bg-surface p-5 text-xs leading-relaxed text-ink-3">
          <li>Live websites change. A target, defense, or assertion can become stale even when the runner does not.</li>
          <li>
            Protected-site coverage is uneven across bot-defense vendors, so thin categories are supporting evidence,
            not universal rates.
          </li>
          <li>
            Track 1 latency is regional. A provider can rank differently when the runner or provider-side browser moves.
          </li>
          <li>
            Pricing is a versioned snapshot, not a quote. Some vendors do not expose enough data for a defensible cost.
          </li>
          <li>
            Track 2 is implemented but has no official published run yet. The Agents page stays empty until one is
            available.
          </li>
          <li>
            No benchmark reproduces every production workload. Narrow a shortlist here, then test your own sites and
            tasks.
          </li>
        </ul>
        <p className="max-w-3xl text-xs leading-relaxed text-ink-3">
          Found a stale target, unfair assumption, or parsing error?{' '}
          <a
            href={`${HARNESS_REPO_URL}/issues/new?template=correction.yml`}
            className="text-[var(--accent)] hover:underline"
            rel="noopener noreferrer"
          >
            Open a correction
          </a>
          . Methodology changes are recorded in the changelog and do not rewrite older results.
        </p>
      </div>
    </section>
  );
}

/** One entry per month, with direct GitHub links to each retained results file. */
export function RunHistorySection({ summary }: { summary: Summary }) {
  const entries = monthlyRunHistory(summary.history);
  return (
    <section>
      <SectionHeading id="history" title="Run history" />
      <ol className="space-y-2">
        {entries.map((month) => (
          <li key={month.id} className="rounded-lg border border-line bg-surface px-4 py-3 text-sm">
            <details>
              <summary className="cursor-pointer text-ink">
                {month.label} <span className="ml-2 text-xs text-ink-3">Results files on GitHub</span>
              </summary>
              <ul className="mt-3 space-y-2">
                {month.files.map((run) => (
                  <li key={run.fileName}>
                    <a href={githubResultFile(run.fileName)} className="text-[var(--accent)] hover:underline">
                      {run.fileName}
                    </a>
                    <span className="ml-2 text-xs text-ink-3">{formatRunnerRegion(run.region)}</span>
                  </li>
                ))}
              </ul>
            </details>
          </li>
        ))}
      </ol>
    </section>
  );
}
