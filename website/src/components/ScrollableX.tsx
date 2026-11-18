'use client';

import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';

/**
 * Wraps wide horizontally-scrollable content (a table wider than its column) with a custom
 * scrollbar drawn below it, always visible. The native scrollbar can't be made reliably visible
 * from CSS: Safari has never supported styling `::-webkit-scrollbar`, and macOS's default
 * "automatically based on mouse or trackpad" setting hides it everywhere else until you scroll —
 * neither leaves a visible affordance that a table extends past its container. This one is fully
 * custom-drawn (native scrollbar hidden via .scrollbar-hidden) and draggable, so it behaves like a
 * real scrollbar rather than a static decoration.
 */
export function ScrollableX({ children, className = '' }: { children: ReactNode; className?: string }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState({ widthPct: 100, leftPct: 0, needed: false });
  const dragState = useRef<{ startX: number; startScrollLeft: number } | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const update = () => {
      const { scrollWidth, clientWidth, scrollLeft } = el;
      const needed = scrollWidth > clientWidth + 1;
      const widthPct = Math.min(100, (clientWidth / scrollWidth) * 100);
      const scrollRange = scrollWidth - clientWidth;
      const leftPct = scrollRange > 0 ? (scrollLeft / scrollRange) * (100 - widthPct) : 0;
      setThumb({ widthPct, leftPct, needed });
    };

    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      ro.disconnect();
    };
  }, []);

  function scrollToClientX(clientX: number) {
    const el = scrollRef.current;
    const track = trackRef.current;
    if (!el || !track) return;
    const trackWidth = track.getBoundingClientRect().width;
    const thumbWidthPx = (thumb.widthPct / 100) * trackWidth;
    const maxThumbLeft = trackWidth - thumbWidthPx;
    if (maxThumbLeft <= 0) return;
    const targetThumbLeft = Math.max(
      0,
      Math.min(maxThumbLeft, clientX - track.getBoundingClientRect().left - thumbWidthPx / 2),
    );
    el.scrollLeft = (targetThumbLeft / maxThumbLeft) * (el.scrollWidth - el.clientWidth);
  }

  function onThumbPointerDown(e: PointerEvent<HTMLDivElement>) {
    const el = scrollRef.current;
    if (!el) return;
    dragState.current = { startX: e.clientX, startScrollLeft: el.scrollLeft };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onThumbPointerMove(e: PointerEvent<HTMLDivElement>) {
    const el = scrollRef.current;
    const track = trackRef.current;
    if (!el || !track || !dragState.current) return;
    const trackWidth = track.getBoundingClientRect().width;
    const thumbWidthPx = (thumb.widthPct / 100) * trackWidth;
    const maxThumbLeft = trackWidth - thumbWidthPx;
    if (maxThumbLeft <= 0) return;
    const dx = e.clientX - dragState.current.startX;
    const scrollRange = el.scrollWidth - el.clientWidth;
    el.scrollLeft = dragState.current.startScrollLeft + (dx / maxThumbLeft) * scrollRange;
  }

  function onThumbPointerUp() {
    dragState.current = null;
  }

  return (
    <div className={className}>
      <div ref={scrollRef} className="scrollbar-hidden overflow-x-auto">
        {children}
      </div>
      {thumb.needed && (
        <div
          ref={trackRef}
          role="scrollbar"
          aria-orientation="horizontal"
          aria-valuenow={Math.round(thumb.leftPct)}
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) scrollToClientX(e.clientX);
          }}
          className="relative mt-1.5 h-2.5 w-full rounded-full bg-sunken"
        >
          <div
            onPointerDown={onThumbPointerDown}
            onPointerMove={onThumbPointerMove}
            onPointerUp={onThumbPointerUp}
            className="absolute top-0 h-2.5 cursor-grab touch-none rounded-full bg-line-strong hover:bg-[var(--accent)] active:cursor-grabbing active:bg-[var(--accent)]"
            style={{ width: `${thumb.widthPct}%`, left: `${thumb.leftPct}%` }}
          />
        </div>
      )}
    </div>
  );
}
