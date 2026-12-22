'use client';

import { usePathname } from 'next/navigation';
import { ThemeToggle } from './ThemeToggle';

/**
 * Site-wide top navigation. "Contribute" will point at the GitHub repository
 * once the repo is public; the link is intentionally blank for now.
 */
const LINKS: { label: string; href: string; external?: boolean }[] = [
  { label: 'Home', href: '/' },
  { label: 'Compare', href: '/compare/' },
  { label: 'Other benchmarks', href: '/other-benchmarks/' },
  { label: 'About', href: '/about/' },
  { label: 'Contribute', href: 'https://github.com/browserless/browser-benchmark', external: true },
];

export function SiteNav() {
  const pathname = usePathname();
  const isActive = (href: string) =>
    href === '/' ? pathname === '/' : href !== '' && pathname.startsWith(href.replace(/\/$/, ''));

  return (
    <div className="border-b border-line bg-ground">
      <nav
        aria-label="Site"
        className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-6"
      >
        <a href="/" className="font-display text-base text-ink">
          Cloud Browser Benchmark
        </a>
        <div className="flex flex-wrap items-center gap-1">
          {LINKS.map((l) =>
            l.external ? (
              <a
                key={l.label}
                href={l.href || undefined}
                aria-disabled={l.href === ''}
                title={l.href === '' ? 'Repository link coming soon' : undefined}
                target={l.href ? '_blank' : undefined}
                rel={l.href ? 'noopener noreferrer' : undefined}
                className={`rounded px-3 py-1.5 text-sm ${
                  l.href === '' ? 'cursor-default text-ink-3' : 'text-ink-2 hover:bg-surface hover:text-ink'
                }`}
              >
                {l.label} ↗
              </a>
            ) : (
              <a
                key={l.label}
                href={l.href}
                aria-current={isActive(l.href) ? 'page' : undefined}
                className={`rounded px-3 py-1.5 text-sm ${
                  isActive(l.href) ? 'bg-surface font-medium text-ink' : 'text-ink-2 hover:bg-surface hover:text-ink'
                }`}
              >
                {l.label}
              </a>
            ),
          )}
          <span className="ml-1">
            <ThemeToggle />
          </span>
        </div>
      </nav>
    </div>
  );
}
