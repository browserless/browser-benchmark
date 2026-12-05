'use client';

import { useEffect, useState } from 'react';

export interface PageMenuItem {
  /** Element id on the page, without '#'. */
  id: string;
  label: string;
}

/**
 * Sticky "On this page" menu that stays at the top while scrolling and marks the
 * section currently in view. Scrolls sideways on narrow screens instead of wrapping.
 */
export function PageMenu({ items, label = 'On this page' }: { items: PageMenuItem[]; label?: string }) {
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    const sections = items
      .map((item) => document.getElementById(item.id))
      .filter((el): el is HTMLElement => el != null);
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) if (entry.isIntersecting) setActive(entry.target.id);
      },
      { rootMargin: '-20% 0px -70% 0px' },
    );
    sections.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [items]);

  // Keep the highlighted item visible when the menu scrolls sideways on narrow screens.
  useEffect(() => {
    if (!active) return;
    const link = document.querySelector<HTMLElement>(`nav[aria-label="${label}"] a[href="#${active}"]`);
    const strip = link?.parentElement;
    if (!link || !strip) return;
    const left = link.offsetLeft - strip.offsetLeft;
    if (left < strip.scrollLeft || left + link.offsetWidth > strip.scrollLeft + strip.clientWidth) {
      strip.scrollTo({ left: Math.max(0, left - 16), behavior: 'smooth' });
    }
  }, [active, label]);

  return (
    <nav
      aria-label={label}
      className="sticky top-0 z-20 -mx-4 border-y border-line bg-ground/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6"
    >
      <div className="flex items-center gap-1 overflow-x-auto whitespace-nowrap">
        <span className="mr-2 shrink-0 text-xs text-ink-3">{label}</span>
        {items.map((item) => (
          <a
            key={item.id}
            href={`#${item.id}`}
            aria-current={active === item.id ? 'true' : undefined}
            className={`shrink-0 rounded px-2.5 py-1 text-sm ${
              active === item.id
                ? 'bg-surface font-medium text-[var(--accent)]'
                : 'text-ink-2 hover:bg-surface hover:text-ink'
            }`}
          >
            {item.label}
          </a>
        ))}
      </div>
    </nav>
  );
}
