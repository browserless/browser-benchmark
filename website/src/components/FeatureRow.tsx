'use client';

import { useState, type ReactNode } from 'react';
import { RowExpandContext } from './ExpandableDetail';

export function FeatureRow({ children, id, className }: { children: ReactNode; id?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <RowExpandContext.Provider value={{ open, toggle: () => setOpen((v) => !v) }}>
      <tr id={id} className={className}>
        {children}
      </tr>
    </RowExpandContext.Provider>
  );
}
