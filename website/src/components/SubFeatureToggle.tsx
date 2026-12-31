import type { ReactNode } from 'react';

/** A feature row followed by its sub-feature rows, which are always shown. */
export function ExpandableFeature({
  label,
  description,
  areaLabel,
  subRows,
  children,
  featureClassName = 'p-3 text-left font-normal',
  descriptionClassName = 'mt-0.5 text-xs leading-relaxed break-words text-ink-3',
}: {
  label: string;
  description: string;
  areaLabel?: string;
  subRows: ReactNode;
  children: ReactNode;
  featureClassName?: string;
  descriptionClassName?: string;
}) {
  return (
    <>
      <tr className="border-t border-line bg-surface align-top">
        <th scope="row" className={featureClassName}>
          {areaLabel ? (
            <span className="mb-1 block text-xs font-medium tracking-widest break-words text-ink-3 uppercase">
              {areaLabel}
            </span>
          ) : null}
          <span className="font-medium break-words text-ink">{label}</span>
          <p className={descriptionClassName}>{description}</p>
        </th>
        {children}
      </tr>
      {subRows}
    </>
  );
}
