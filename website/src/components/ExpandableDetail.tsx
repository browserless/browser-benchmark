'use client';

import { ChevronDown } from 'lucide-react';
import { createContext, useContext, useState, type ReactNode, type SyntheticEvent } from 'react';

export const RowExpandContext = createContext<{
  open: boolean;
  toggle: () => void;
} | null>(null);

/**
 * Collapsed feature notes stay in the DOM. Native details keeps the source link and checked date in the
 * static HTML; the row context still opens every cell in the row together.
 */
export function ExpandableDetail({ children }: { children: ReactNode }) {
  const ctx = useContext(RowExpandContext);
  const [localOpen, setLocalOpen] = useState(false);

  const open = ctx ? ctx.open : localOpen;
  const toggle = ctx ? ctx.toggle : () => setLocalOpen((value) => !value);

  return (
    <details className="mt-0.5 w-full min-w-0 max-w-full" open={open}>
      <summary
        onClick={(event: SyntheticEvent) => {
          event.preventDefault();
          toggle();
        }}
        className="inline-flex cursor-pointer list-none items-center gap-0.5 text-xs text-ink-3 marker:hidden hover:text-ink-2 [&::-webkit-details-marker]:hidden"
      >
        <ChevronDown
          size={12}
          strokeWidth={2}
          className={`shrink-0 transition-transform duration-150 ${open ? '' : '-rotate-90'}`}
        />
        <span>{open ? 'Hide' : 'Details'}</span>
      </summary>
      <div className="mt-1 min-w-0 max-w-full space-y-0.5 break-words [overflow-wrap:anywhere] [word-break:break-word]">
        {children}
      </div>
    </details>
  );
}
