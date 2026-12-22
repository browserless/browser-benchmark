import type { ReactNode } from 'react';

/** A feature row followed by its sub-feature rows, which are always shown. */
export function ExpandableFeature({
  label,
  description,
  subRows,
  children,
}: {
  label: string;
  description: string;
  subRows: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <tr className="border-t border-line bg-surface align-top">
        <th scope="row" className="p-3 text-left font-normal">
          <span className="font-medium text-ink">{label}</span>
          <p className="mt-0.5 max-w-xs text-xs leading-relaxed text-ink-3">{description}</p>
        </th>
        {children}
      </tr>
      {subRows}
    </>
  );
}
