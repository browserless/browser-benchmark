'use client';

import { ArrowUp } from 'lucide-react';
import { useEffect, useState } from 'react';

/** Floating back-to-top arrow; appears once the page is scrolled. */
export function BackToTop() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => setVisible(window.scrollY > 600);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  if (!visible) return null;
  return (
    <button
      aria-label="Scroll back to top"
      onClick={() => window.scrollTo({ top: 0 })}
      className="fixed right-5 bottom-5 z-40 flex h-11 w-11 items-center justify-center rounded-full border border-line-strong bg-surface text-ink-2 shadow-lg transition-colors hover:border-accent/60 hover:text-ink"
    >
      <ArrowUp aria-hidden size={17} strokeWidth={1.9} />
    </button>
  );
}
