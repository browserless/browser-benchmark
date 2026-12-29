'use client';

import { useEffect, useRef, useState, useCallback, type ReactNode } from 'react';
import { providerLogoAlt, providerName } from '@/lib/format';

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

    const HEADER_H = 40;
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

  const featureColWidth = providers.length > 4 ? '15%' : '20%';
  const providerShare = providers.length > 4 ? 85 : 80;
  const colWidth = `${providerShare / providers.length}%`;

  return (
    <>
      <div ref={sentinelRef} className="h-0 w-0" aria-hidden="true" />

      <div ref={wrapperRef}>{children}</div>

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
}: {
  providers: string[];
  wrapperRef: React.RefObject<HTMLDivElement | null>;
  colWidths: number[];
  featureColWidth: string;
  colWidth: string;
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

  return (
    <div
      className="flex text-left text-xs text-ink-3"
      style={{
        transform: `translateX(${-scrollLeft}px)`,
        width: hasWidths ? colWidths.reduce((a, b) => a + b, 0) : undefined,
      }}
    >
      <div className="shrink-0 p-3 font-normal" style={{ width: hasWidths ? colWidths[0] : featureColWidth }}>
        Feature
      </div>
      {providers.map((provider, i) => (
        <div
          key={provider}
          className="shrink-0 overflow-hidden p-3 font-normal"
          style={{ width: hasWidths ? colWidths[i + 1] : colWidth }}
        >
          <a
            href={`/providers/${provider}/`}
            tabIndex={-1}
            className="inline-flex items-center gap-1.5 whitespace-nowrap hover:text-ink hover:underline"
          >
            <img
              src={`/logos/${provider}.png`}
              alt={providerLogoAlt(provider)}
              width={16}
              height={16}
              className="logo-mono inline-block h-4 w-4 shrink-0 rounded-[3px]"
            />
            {providerName(provider)}
          </a>
        </div>
      ))}
    </div>
  );
}
