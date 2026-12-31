'use client';

import type { ReactNode } from 'react';
import { sectionSlug } from '@/lib/section-id';

/** H2 or H3 with a stable fragment id and an anchor link that stays out of the heading text. */
export function PageHeading({
  as: Tag = 'h2',
  id,
  label,
  className = '',
  children,
}: {
  as?: 'h2' | 'h3';
  id?: string;
  label: string;
  className?: string;
  children?: ReactNode;
}) {
  const headingId = id ?? sectionSlug(label);
  return (
    <Tag id={headingId} className={`group scroll-mt-28 ${className}`}>
      {children ?? label}
      <a
        href={`#${headingId}`}
        aria-label={`Link to section: ${label}`}
        className="ml-2 inline-block align-middle text-sm font-normal text-ink-4 opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100"
      >
        #
      </a>
    </Tag>
  );
}
