import { featureCell, featureStatusLabel, type FeatureCell, type FeaturesFile, type Product } from '@/lib/features';
import { providerName } from '@/lib/format';
import { ExpandableDetail } from './ExpandableDetail';
import { ExpandableFeature } from './SubFeatureToggle';
import { FeatureRow } from './FeatureRow';
import { FeatureTableScroll } from './FeatureTableScroll';
import { ProviderColumnHeader } from './ProviderColumnHeader';

const STATUS_BADGE: Record<FeatureCell['status'], string> = {
  yes: 'bg-emerald-500/15 text-emerald-400',
  limited: 'bg-amber-500/15 text-amber-300',
  no: 'bg-red-500/15 text-red-400',
  unknown: 'bg-white/5 text-ink-4',
};

const STICKY_FEATURE = 'sticky left-0 z-10 border-r border-line bg-surface';
const STICKY_GROUP = 'sticky left-0 z-10 bg-sunken';

function FeatureSource({ cell }: { cell: FeatureCell }) {
  if (!cell.source) return null;
  return (
    <a
      href={cell.source}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-block max-w-full text-xs break-words [overflow-wrap:anywhere] text-[var(--accent)] hover:underline"
    >
      Source{cell.checked ? `, checked ${cell.checked}` : ''} ↗
    </a>
  );
}

/**
 * A provider's answer for one feature. With several providers side by side the detail sits behind a toggle to keep
 * the columns narrow; with one provider (`inline`) there is room, so the detail shows next to the status.
 */
function FeatureValue({ cell, inline = false }: { cell: FeatureCell; inline?: boolean }) {
  const hasExtra = !!(cell.detail || cell.source);
  const badge = (
    <span className={`inline-block shrink-0 rounded-md px-1.5 py-0.5 text-xs font-medium ${STATUS_BADGE[cell.status]}`}>
      {featureStatusLabel(cell.status)}
    </span>
  );

  if (inline) {
    return (
      <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:gap-3">
        <div className="shrink-0 sm:w-16">{badge}</div>
        {hasExtra ? (
          <div className="min-w-0 space-y-0.5 sm:pt-0.5">
            {cell.detail ? (
              <p className="text-xs leading-relaxed break-words [overflow-wrap:anywhere] text-ink-2">{cell.detail}</p>
            ) : null}
            <FeatureSource cell={cell} />
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex w-full min-w-0 flex-col items-start gap-0.5">
      {badge}
      {hasExtra ? (
        <ExpandableDetail>
          {cell.detail ? (
            <p className="text-xs leading-relaxed break-words [overflow-wrap:anywhere] text-ink-3">{cell.detail}</p>
          ) : null}
          <FeatureSource cell={cell} />
        </ExpandableDetail>
      ) : null}
    </div>
  );
}

export function FeatureTable({ data, providers }: { data: FeaturesFile; providers: string[] }) {
  const single = providers.length === 1;
  const isVs = providers.length <= 2;
  const compact = providers.length > 2;
  const featureColWidth = single ? '38%' : isVs ? '40%' : 'var(--feature-col)';
  const providerShare = single ? 62 : isVs ? 60 : 0;
  const cellPad = compact ? 'px-1.5 py-1.5 sm:px-2 sm:py-2' : 'p-3';
  // The sticky divider has no trailing pad, so the first provider needs the same inset as the gap between later columns.
  const firstProviderPad = compact ? 'py-1.5 pr-1.5 pl-3 sm:py-2 sm:pr-2 sm:pl-4' : cellPad;
  const providerPad = (index: number) => (index === 0 ? firstProviderPad : cellPad);
  const featureDescriptionClass = 'mt-0.5 text-xs leading-relaxed break-words text-ink-3 max-sm:sr-only';

  return (
    <FeatureTableScroll>
      <table
        className={`${compact ? 'feature-matrix-compact ' : ''}w-full table-fixed text-sm`}
        style={compact ? ({ ['--provider-count']: String(providers.length) } as React.CSSProperties) : undefined}
      >
        <caption className="sr-only">
          {providers.length === 1
            ? `${providerName(providers[0])} features`
            : providers.length === 2
              ? `${providerName(providers[0])} and ${providerName(providers[1])} features`
              : 'Features by provider'}
        </caption>
        <colgroup>
          <col style={{ width: featureColWidth }} />
          {providers.map((p) => (
            <col key={p} style={{ width: compact ? 'var(--provider-col)' : `${providerShare / providers.length}%` }} />
          ))}
        </colgroup>
        <thead className="bg-sunken text-left text-xs text-ink-3">
          <tr>
            <th scope="col" className={`${STICKY_FEATURE} bg-sunken ${cellPad} align-middle font-normal`}>
              Feature
            </th>
            {providers.map((provider, index) => (
              <th key={provider} scope="col" className={`${providerPad(index)} align-middle font-normal`}>
                <ProviderColumnHeader provider={provider} compact={compact} />
              </th>
            ))}
          </tr>
        </thead>
        {data.areas.map((area, areaIndex) => (
          <tbody key={area.id}>
            <tr className={`${areaIndex === 0 ? '' : 'border-t border-line '}bg-sunken`}>
              <th
                scope="rowgroup"
                className={`${STICKY_GROUP} ${cellPad} text-left text-xs font-medium tracking-widest text-ink-3 uppercase`}
              >
                {area.label}
              </th>
              <td colSpan={providers.length} className="bg-sunken" />
            </tr>
            {area.features.map((feature) => {
              const hasSubs = !!feature.children?.length;
              return hasSubs ? (
                <ExpandableFeature
                  key={feature.id}
                  label={feature.label}
                  description={feature.description}
                  featureClassName={`${STICKY_FEATURE} ${cellPad} text-left font-normal`}
                  descriptionClassName={featureDescriptionClass}
                  subRows={feature.children!.map((sub) => (
                    <FeatureRow
                      key={sub.id}
                      id={`feature-${sub.id}`}
                      className="border-t border-line/50 bg-surface align-top"
                    >
                      <th
                        scope="row"
                        className={`${STICKY_FEATURE} py-1.5 pr-1.5 pl-3 text-left font-normal sm:py-2 sm:pr-2 sm:pl-6`}
                      >
                        <span className="text-xs break-words text-ink-2">{sub.label}</span>
                      </th>
                      {providers.map((provider, index) => (
                        <td key={provider} className={`${providerPad(index)} min-w-0`}>
                          <FeatureValue cell={featureCell(data, provider, sub.id)} inline={single} />
                        </td>
                      ))}
                    </FeatureRow>
                  ))}
                >
                  {/* A feature with sub-features carries no status of its own: the sub-rows are the answer. */}
                  {providers.map((provider, index) => (
                    <td key={provider} className={`${providerPad(index)} min-w-0`} />
                  ))}
                </ExpandableFeature>
              ) : (
                <FeatureRow
                  key={feature.id}
                  id={`feature-${feature.id}`}
                  className="border-t border-line bg-surface align-top"
                >
                  <th scope="row" className={`${STICKY_FEATURE} ${cellPad} text-left font-normal`}>
                    <span className="font-medium break-words text-ink">{feature.label}</span>
                    <p className={featureDescriptionClass}>{feature.description}</p>
                  </th>
                  {providers.map((provider, index) => (
                    <td key={provider} className={`${providerPad(index)} min-w-0`}>
                      <FeatureValue cell={featureCell(data, provider, feature.id)} inline={single} />
                    </td>
                  ))}
                </FeatureRow>
              );
            })}
          </tbody>
        ))}
      </table>
    </FeatureTableScroll>
  );
}

export function ProductLineup({ provider, products }: { provider: string; products: Product[] }) {
  if (products.length === 0) {
    return (
      <p className="rounded-lg border border-line bg-surface p-4 text-sm text-ink-2">
        {providerName(provider)}&apos;s product lineup has not been added yet.
      </p>
    );
  }
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {products.map((product) => (
        <li key={product.name} className="rounded-lg border border-line bg-surface p-4">
          <p className="font-medium text-ink">{product.name}</p>
          <p className="mt-1 text-sm leading-relaxed text-ink-2">{product.description}</p>
          <a
            href={product.source}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-block text-xs text-[var(--accent)] hover:underline"
          >
            Product docs ↗
          </a>
        </li>
      ))}
    </ul>
  );
}
