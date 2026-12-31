'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

/** Horizontal scroll for the feature table, with a right-edge fade while more columns remain. */
export function FeatureTableScroll({ children }: { children: ReactNode }) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [moreRight, setMoreRight] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  const update = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    setMoreRight(el.scrollWidth - el.clientWidth - el.scrollLeft > 2);
    setScrolled(el.scrollLeft > 2);
  }, []);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    update();
    el.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => {
      el.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, [update]);

  return (
    <div className="feature-matrix relative">
      <div
        ref={scrollerRef}
        tabIndex={0}
        role="region"
        aria-label="Feature comparison table"
        data-scrolled={scrolled ? 'true' : 'false'}
        className="feature-matrix-scroller feature-matrix-frame overflow-x-auto rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
      >
        {children}
      </div>
      {moreRight ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-px right-px w-10 rounded-r-lg bg-gradient-to-l from-ground to-transparent"
        />
      ) : null}
    </div>
  );
}
