'use client';

import { useEffect, useRef, useState, useCallback, type ReactNode } from 'react';

export function StickyFeatureTableWrapper({ providers, children }: { providers: string[]; children: ReactNode }) {
  const sentinelRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; tableWidth: number } | null>(null);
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
    if (next && tableEl && scrollContainer) {
      const tableRect = tableEl.getBoundingClientRect();
      const scrollerRect = scrollContainer.getBoundingClientRect();
      setPos({
        top,
        left: scrollerRect.left + scrollContainer.clientLeft,
        width: scrollContainer.clientWidth,
        tableWidth: tableRect.width,
      });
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

  return (
    <>
      <div ref={sentinelRef} className="h-0 w-0" aria-hidden="true" />

      <div
        ref={wrapperRef}
        className={`feature-matrix${compact ? ' feature-matrix-compact' : ''}`}
        style={compact ? ({ ['--provider-count']: String(providers.length) } as React.CSSProperties) : undefined}
      >
        {children}
      </div>

      <div
        role="presentation"
        aria-hidden="true"
        className={`feature-matrix feature-matrix-overlay pointer-events-none fixed inset-x-0 z-50 transition-all duration-200 ${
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
          <StickyHeaderClone wrapperRef={wrapperRef} tableWidth={pos?.tableWidth} visible={show} />
        </div>
      </div>
    </>
  );
}

function StickyHeaderClone({
  wrapperRef,
  tableWidth,
  visible,
}: {
  wrapperRef: React.RefObject<HTMLDivElement | null>;
  tableWidth?: number;
  visible: boolean;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    const host = hostRef.current;
    if (!wrapper || !host) return;

    const sourceTable = wrapper.querySelector<HTMLTableElement>('table');
    const sourceHead = sourceTable?.querySelector('thead');
    const scroller = wrapper.querySelector<HTMLElement>('.overflow-x-auto');
    if (!sourceTable || !sourceHead || !scroller) return;

    const sync = () => {
      const clone = sourceTable.cloneNode(false) as HTMLTableElement;
      clone.removeAttribute('id');
      const colgroup = sourceTable.querySelector('colgroup');
      if (colgroup) clone.appendChild(colgroup.cloneNode(true));
      const head = sourceHead.cloneNode(true) as HTMLTableSectionElement;
      head.querySelectorAll('a').forEach((link) => {
        link.setAttribute('tabindex', '-1');
      });
      clone.appendChild(head);
      const width = tableWidth ?? sourceTable.getBoundingClientRect().width;
      clone.style.width = `${width}px`;
      clone.style.minWidth = `${width}px`;
      host.replaceChildren(clone);
      host.scrollLeft = scroller.scrollLeft;
      setScrolled(scroller.scrollLeft > 2);
    };

    sync();
    const onScroll = () => {
      host.scrollLeft = scroller.scrollLeft;
      setScrolled(scroller.scrollLeft > 2);
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', sync);
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', sync);
    };
  }, [wrapperRef, tableWidth, visible]);

  return (
    <div
      ref={hostRef}
      data-scrolled={scrolled ? 'true' : 'false'}
      className="feature-matrix-scroller overflow-x-auto text-left text-xs text-ink-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    />
  );
}
