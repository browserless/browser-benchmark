import type { ReactNode } from 'react';

/** A feature row followed by its sub-feature rows, which are always shown. */
export function ExpandableFeature({
  label,
  description,
  subRows,
  children,
  featureClassName = 'p-3 text-left font-normal',
}: {
  label: string;
  description: string;
  subRows: ReactNode;
  children: ReactNode;
  featureClassName?: string;
}) {
  return (
    <>
      <tr className="border-t border-line bg-surface align-top">
        <th scope="row" className={featureClassName}>
          <span className="font-medium text-ink">{label}</span>
          <p className="mt-0.5 text-xs leading-relaxed break-words text-ink-3">{description}</p>
        </th>
        {children}
      </tr>
      {subRows}
    </>
  );
}
