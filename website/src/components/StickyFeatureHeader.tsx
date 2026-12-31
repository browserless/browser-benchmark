'use client';

import { useEffect, useRef, useState, useCallback, type ReactNode } from 'react';
import { ProviderColumnHeader } from './ProviderColumnHeader';

export function StickyFeatureTableWrapper({ providers, children }: { providers: string[]; children: ReactNode }) {
  const sentinelRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const [colWidths, setColWidths] = useState<number[]>([]);
  const navHeightRef = useRef(0);

  const measure = useCallback(() => {
    const sentinel = sentinelRef.current;
    const wrapper = wrapperRef.current;
    if (!sentinel || !wrapper) return;

    const stickyNav = document.querySelector<HTMLElement>('nav[aria-label*="page sections" i]');
    navHeightRef.current = stickyNav?.getBoundingClientRect().height ?? 0;

    const headerEl = wrapper.querySelector<HTMLElement>('thead');
    const HEADER_H = headerEl?.getBoundingClientRect().height || 40;
    const top = navHeightRef.current;
    const sRect = sentinel.getBoundingClientRect();

    const scrollContainer = wrapper.querySelector<HTMLElement>('.overflow-x-auto');
    const tableEl = wrapper.querySelector<HTMLTableElement>('table');
    const containerEl = scrollContainer ?? wrapper;
    const cRect = containerEl.getBoundingClientRect();

    const headerScrolledAway = sRect.bottom < top;
    const tableStillVisible = cRect.bottom > top + HEADER_H;
    const next = headerScrolledAway && tableStillVisible;

    setShow(next);
    if (next) {
      setPos({ top, left: cRect.left, width: cRect.width });

      if (tableEl) {
        const headerRow = tableEl.querySelector('thead tr');
        if (headerRow) {
          const cells = headerRow.querySelectorAll('th');
          const widths: number[] = [];
          cells.forEach((cell) => {
            const cellRect = cell.getBoundingClientRect();
            widths.push(cellRect.width);
          });
          setColWidths(widths);
          setPos({ top, left: cRect.left, width: cRect.width });
        }
      }
    }
  }, []);

  useEffect(() => {
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        measure();
        ticking = false;
      });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);

    const scrollContainer = wrapperRef.current?.querySelector('.overflow-x-auto');
    scrollContainer?.addEventListener('scroll', onScroll, { passive: true });

    measure();

    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      scrollContainer?.removeEventListener('scroll', onScroll);
    };
  }, [measure]);

  const compact = providers.length > 2;
  const featureColWidth = compact ? 'var(--feature-col)' : providers.length > 4 ? '15%' : '20%';
  const providerShare = providers.length > 4 ? 85 : 80;
  const colWidth = compact ? 'var(--provider-col)' : `${providerShare / Math.max(providers.length, 1)}%`;

  return (
    <>
      <div ref={sentinelRef} className="h-0 w-0" aria-hidden="true" />

      <div
        ref={wrapperRef}
        className={compact ? 'feature-matrix-compact' : undefined}
        style={compact ? ({ ['--provider-count']: String(providers.length) } as React.CSSProperties) : undefined}
      >
        {children}
      </div>

      <div
        role="presentation"
        aria-hidden="true"
        className={`pointer-events-none fixed inset-x-0 z-50 border-b border-line bg-sunken/95 backdrop-blur transition-all duration-200 ${
          show && pos ? 'translate-y-0 opacity-100' : '-translate-y-full opacity-0'
        }`}
        style={{ top: pos?.top ?? 0 }}
      >
        <div
          className={`relative overflow-hidden ${show && pos ? 'pointer-events-auto' : ''}`}
          style={{
            left: pos?.left ?? 0,
            width: pos?.width ?? '100%',
          }}
        >
          <StickyHeaderContent
            providers={providers}
            wrapperRef={wrapperRef}
            colWidths={colWidths}
            featureColWidth={featureColWidth}
            colWidth={colWidth}
            compact={compact}
          />
        </div>
      </div>
    </>
  );
}

function StickyHeaderContent({
  providers,
  wrapperRef,
  colWidths,
  featureColWidth,
  colWidth,
  compact,
}: {
  providers: string[];
  wrapperRef: React.RefObject<HTMLDivElement | null>;
  colWidths: number[];
  featureColWidth: string;
  colWidth: string;
  compact: boolean;
}) {
  const [scrollLeft, setScrollLeft] = useState(0);

  useEffect(() => {
    const scrollContainer = wrapperRef.current?.querySelector('.overflow-x-auto');
    if (!scrollContainer) return;

    const onScroll = () => setScrollLeft(scrollContainer.scrollLeft);
    scrollContainer.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => scrollContainer.removeEventListener('scroll', onScroll);
  }, [wrapperRef]);

  const hasWidths = colWidths.length === providers.length + 1;

  const featureWidth = hasWidths ? colWidths[0] : undefined;

  return (
    <div className="relative text-left text-xs text-ink-3">
      <div
        className="flex"
        style={{
          transform: `translateX(${-scrollLeft}px)`,
          width: hasWidths ? colWidths.reduce((a, b) => a + b, 0) : undefined,
          paddingLeft: featureWidth,
        }}
      >
        {providers.map((provider, i) => (
          <div
            key={provider}
            className={`shrink-0 overflow-hidden font-normal ${
              compact ? (i === 0 ? 'py-1.5 pr-1.5 pl-3 sm:py-2 sm:pr-2 sm:pl-4' : 'p-1.5 sm:p-2') : 'p-2'
            }`}
            style={{ width: hasWidths ? colWidths[i + 1] : colWidth }}
          >
            <ProviderColumnHeader provider={provider} compact={compact} tabIndex={-1} />
          </div>
        ))}
      </div>
      <div
        className={`absolute inset-y-0 left-0 z-10 flex items-center border-r border-line bg-sunken font-normal ${
          compact ? 'p-1.5 sm:p-2' : 'p-2'
        }`}
        style={{ width: featureWidth ?? featureColWidth }}
      >
        Feature
      </div>
    </div>
  );
}
