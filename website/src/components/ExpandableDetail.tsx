'use client';

import { ChevronDown } from 'lucide-react';
import { createContext, useContext, useState, type ReactNode } from 'react';

export const RowExpandContext = createContext<{
  open: boolean;
  toggle: () => void;
} | null>(null);

export function ExpandableDetail({ children }: { children: ReactNode }) {
  const ctx = useContext(RowExpandContext);
  const [localOpen, setLocalOpen] = useState(false);

  const open = ctx ? ctx.open : localOpen;
  const toggle = ctx ? ctx.toggle : () => setLocalOpen((v) => !v);

  return (
    <div className="mt-0.5">
      <button
        onClick={toggle}
        aria-expanded={open}
        className="inline-flex items-center gap-0.5 text-xs text-ink-3 hover:text-ink-2"
      >
        <ChevronDown
          size={12}
          strokeWidth={2}
          className={`shrink-0 transition-transform duration-150 ${open ? '' : '-rotate-90'}`}
        />
        <span>{open ? 'Hide' : 'Details'}</span>
      </button>
      {open ? <div className="mt-1 space-y-0.5">{children}</div> : null}
    </div>
  );
}
