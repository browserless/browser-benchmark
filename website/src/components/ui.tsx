'use client';

import { providerName } from '@/lib/format';
import { ChevronDown, Info } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useId, useState, type ComponentPropsWithoutRef, type MouseEvent, type ReactNode } from 'react';

/**
 * Shared primitives. One visual treatment everywhere; density works only
 * when every card behaves identically (§5.4).
 */

/**
 * Uniform provider wordmark: identical treatment for all eight (§5.4).
 * Logos are the providers' own favicons rendered monochrome at equal size so
 * no vendor's brand colour carries extra visual weight.
 */
export function ProviderLabel({
  slug,
  className = '',
  href,
}: {
  slug: string;
  className?: string;
  /** Link to the provider profile when the label is not already inside another interactive element. */
  href?: string;
}) {
  const content = (
    <>
      <img
        src={`/logos/${slug}.png`}
        alt=""
        width={16}
        height={16}
        loading="lazy"
        className="logo-mono inline-block h-4 w-4 shrink-0 rounded-[3px]"
      />
      {providerName(slug)}
    </>
  );
  const classes = `inline-flex items-center gap-1.5 font-medium text-ink ${className}`;
  return href ? (
    <a href={href} className={`${classes} hover:underline`}>
      {content}
    </a>
  ) : (
    <span className={classes}>{content}</span>
  );
}

function useProviderRowNavigation(slug: string) {
  const router = useRouter();
  return (event: MouseEvent<HTMLElement>) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('a, button, input, select, textarea, summary, [role="button"], [role="link"]')) return;
    if (window.getSelection()?.toString()) return;

    const href = `/providers/${slug}/`;
    if (event.metaKey || event.ctrlKey) window.open(href, '_blank', 'noopener,noreferrer');
    else router.push(href);
  };
}

/** A provider-backed list row whose non-interactive surface opens its provider profile. */
export function ProviderListRow({
  slug,
  className = '',
  ...props
}: { slug: string } & Omit<ComponentPropsWithoutRef<'li'>, 'onClick'>) {
  const navigate = useProviderRowNavigation(slug);
  return <li {...props} onClick={navigate} className={`cursor-pointer ${className}`} />;
}

/** A provider-backed table row whose non-interactive surface opens its provider profile. */
export function ProviderTableRow({
  slug,
  className = '',
  ...props
}: { slug: string } & Omit<ComponentPropsWithoutRef<'tr'>, 'onClick'>) {
  const navigate = useProviderRowNavigation(slug);
  return <tr {...props} onClick={navigate} className={`cursor-pointer ${className}`} />;
}

/** Section heading with anchor. Fraunces is display-only and rare (§5.2). */
export function SectionHeading({ id, title, children }: { id: string; title: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
      <h2 id={id} className="scroll-mt-28 font-display text-2xl text-ink">
        {title}
      </h2>
      {children}
    </div>
  );
}

/** Tabs; visibly tabs (accent underline), distinct from segment chips. */
export function TabRow<T extends string>({
  tabs,
  active,
  onChange,
  label,
}: {
  tabs: { id: T; label: string }[];
  active: T;
  onChange: (id: T) => void;
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-1 border-b border-line">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={t.id === active}
          onClick={() => onChange(t.id)}
          className={`-mb-px border-b-2 px-3 py-2 text-sm transition-colors ${
            t.id === active ? 'border-accent font-medium text-ink' : 'border-transparent text-ink-2 hover:text-ink'
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** Segment button group; fused buttons with hairline dividers, clearly not tabs. */
export function ChipRow<T extends string>({
  options,
  active,
  onChange,
  label,
}: {
  options: { id: T; label: string; disabled?: boolean; title?: string }[];
  active: T;
  onChange: (id: T) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex min-w-0 max-w-full items-start gap-2">
      <span className="shrink-0 pt-1.5 text-xs leading-4 text-ink-3">{label}</span>
      {/* Hairlines are the 1px gaps showing the line-coloured backdrop, so they also divide wrapped rows;
          buttons grow so a short last row leaves no backdrop showing, and the last button takes most of that row. */}
      <div className="isolate inline-flex min-w-0 flex-wrap gap-px overflow-hidden rounded-[10px] border border-line-strong bg-line shadow-[0_1px_2px_0_rgba(0,0,0,0.05)]">
        {options.map((o) => {
          const on = o.id === active;
          return (
            <button
              key={o.id}
              disabled={o.disabled}
              aria-pressed={o.id === active}
              title={o.title}
              onClick={() => onChange(o.id)}
              className={`h-7 grow px-3 last:grow-[100] text-xs font-medium whitespace-nowrap transition-colors outline-none focus-visible:relative focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset disabled:cursor-not-allowed disabled:text-ink-4 ${
                on
                  ? 'bg-[color-mix(in_srgb,var(--accent)_16%,var(--surface))] text-accent shadow-[inset_0_-2px_0_var(--accent)]'
                  : 'bg-surface text-ink-2 enabled:hover:bg-[color-mix(in_srgb,var(--surface-sunken)_60%,var(--surface))] enabled:hover:text-ink'
              }`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Labeled dropdown showing its current value inline (table filter row style). */
export function LabeledSelect({
  label,
  value,
  options,
  onChange,
  disabled = false,
  title,
  icon,
}: {
  label: string;
  value: string;
  options: { value: string; label: string; disabled?: boolean }[];
  onChange: (v: string) => void;
  disabled?: boolean;
  title?: string;
  /** Optional leading icon rendered inside the control, next to the selected value. */
  icon?: ReactNode;
}) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      title={title}
      className={`relative inline-flex items-center gap-1.5 rounded-md border border-line bg-sunken px-2.5 py-1.5 text-sm focus-within:border-line-strong ${
        disabled ? 'opacity-40' : 'hover:border-line-strong'
      }`}
    >
      <span className="text-ink-3">{label}:</span>
      {icon}
      <span aria-hidden className="text-ink">
        {options.find((o) => o.value === value)?.label ?? value}
      </span>
      <ChevronDown aria-hidden size={12} strokeWidth={1.75} className="text-ink-3" />
      {/* Invisible select stretched over the control so the whole thing; label,
          icon, and arrow; opens the native menu. */}
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0 disabled:cursor-not-allowed"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled} className="bg-sunken text-ink">
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Toggle switch used for "comparable samples only". */
export function Toggle({
  label,
  checked,
  onChange,
  title,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  title?: string;
}) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      title={title}
      onClick={() => onChange(!checked)}
      className="inline-flex items-center gap-2 text-sm text-ink-2 hover:text-ink"
    >
      <span
        aria-hidden
        className={`relative h-4.5 w-8 shrink-0 rounded-full border transition-colors ${
          checked ? 'border-accent/60 bg-accent/40' : 'border-line-strong bg-sunken'
        }`}
      >
        <span
          className={`absolute top-1/2 h-3 w-3 -translate-y-1/2 rounded-full bg-white/90 transition-all ${
            checked ? 'left-[calc(100%-0.75rem-3px)]' : 'left-[3px]'
          }`}
        />
      </span>
      {label}
    </button>
  );
}

/** Collapsible notes ("2 more notes" expander in the definition block). */
export function MoreNotes({ notes }: { notes: string[] }) {
  const [open, setOpen] = useState(false);
  if (notes.length === 0) return null;
  return (
    <div className="mt-1">
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="text-xs text-ink-3 underline decoration-dotted underline-offset-2 hover:text-ink-2"
      >
        {open ? 'Hide notes' : `${notes.length} more note${notes.length === 1 ? '' : 's'}`}
      </button>
      {open && (
        <ul className="mt-1.5 space-y-1 text-xs text-ink-3">
          {notes.map((n, i) => (
            <li key={i} className="flex gap-1.5">
              <span aria-hidden>·</span>
              {n}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Empty/error state: says what is missing and what would fill it. */
const TOOLTIP_CLASS =
  'pointer-events-none absolute bottom-full z-20 mb-1.5 w-64 max-w-[calc(100vw-2rem)] rounded-md border border-line-strong bg-ground px-2.5 py-1.5 text-left text-xs font-normal leading-snug text-ink opacity-0 shadow-lg transition-opacity group-focus-within:opacity-100 group-hover:opacity-100';

/**
 * Shows `text` in a tooltip while `children` is hovered or keyboard-focused. The tooltip anchors to the nearest
 * positioned ancestor (`relative`): `align="start"` opens rightwards from its left edge, `"end"` leftwards from
 * its right edge, for content near the right of the page.
 */
export function HoverNote({
  text,
  align = 'start',
  children,
}: {
  text: string;
  align?: 'start' | 'end';
  children: ReactNode;
}) {
  return (
    <span className="group inline-flex align-middle">
      <span tabIndex={0} aria-label={text} className="cursor-help outline-none">
        {children}
      </span>
      <span role="tooltip" className={`${TOOLTIP_CLASS} ${align === 'end' ? 'right-0' : 'left-0'}`}>
        {text}
      </span>
    </span>
  );
}

/**
 * An "i" icon that explains a field on hover or keyboard focus. The tooltip anchors to the nearest positioned
 * ancestor, so put `relative` on the field's label to keep it from running off the right edge.
 */
export function InfoTip({ text }: { text: string }) {
  return (
    <HoverNote text={text}>
      <span role="img" aria-hidden className="text-ink-3 hover:text-ink-2">
        <Info className="h-3.5 w-3.5" aria-hidden />
      </span>
    </HoverNote>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-md border border-line bg-sunken px-4 py-6 text-center text-sm text-ink-2">{children}</div>
  );
}
