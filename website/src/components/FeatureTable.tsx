import { featureCell, featureStatusLabel, type FeatureCell, type FeaturesFile, type Product } from '@/lib/features';
import { providerLogoAlt, providerName } from '@/lib/format';
import { ExpandableDetail } from './ExpandableDetail';
import { ExpandableFeature } from './SubFeatureToggle';
import { FeatureRow } from './FeatureRow';

const STATUS_BADGE: Record<FeatureCell['status'], string> = {
  yes: 'bg-emerald-500/15 text-emerald-400',
  limited: 'bg-amber-500/15 text-amber-300',
  no: 'bg-red-500/15 text-red-400',
  unknown: 'bg-white/5 text-ink-4',
};

function FeatureSource({ cell }: { cell: FeatureCell }) {
  if (!cell.source) return null;
  return (
    <a
      href={cell.source}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-block text-xs text-[var(--accent)] hover:underline"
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
    <span className={`inline-block shrink-0 rounded-md px-2 py-0.5 text-xs font-medium ${STATUS_BADGE[cell.status]}`}>
      {featureStatusLabel(cell.status)}
    </span>
  );

  if (inline) {
    return (
      <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:gap-3">
        <div className="shrink-0 sm:w-16">{badge}</div>
        {hasExtra ? (
          <div className="min-w-0 space-y-0.5 sm:pt-0.5">
            {cell.detail ? <p className="text-xs leading-relaxed text-ink-2">{cell.detail}</p> : null}
            <FeatureSource cell={cell} />
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div>
      {badge}
      {hasExtra ? (
        <ExpandableDetail>
          {cell.detail ? <p className="text-xs leading-relaxed text-ink-3">{cell.detail}</p> : null}
          <FeatureSource cell={cell} />
        </ExpandableDetail>
      ) : null}
    </div>
  );
}

export function FeatureTable({ data, providers }: { data: FeaturesFile; providers: string[] }) {
  const single = providers.length === 1;
  const isVs = providers.length <= 2;
  const featureColWidth = single ? '38%' : isVs ? '40%' : providers.length > 4 ? '15%' : '20%';
  const providerShare = single ? 62 : isVs ? 60 : providers.length > 4 ? 85 : 80;
  const minWidth = isVs ? undefined : `${Math.max(64, 12 + providers.length * 8)}rem`;

  return (
    <div className="overflow-x-auto rounded-lg border border-line">
      <table
        className={`${isVs ? '' : 'w-full '}table-fixed text-sm`}
        style={{ minWidth, width: isVs ? '100%' : undefined }}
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
            <col key={p} style={{ width: `${providerShare / providers.length}%` }} />
          ))}
        </colgroup>
        <thead className="bg-sunken text-left text-xs text-ink-3">
          <tr>
            <th scope="col" className="p-3 align-middle font-normal">
              Feature
            </th>
            {providers.map((provider) => (
              <th key={provider} scope="col" className="p-3 align-middle font-normal">
                <a
                  href={`/providers/${provider}/`}
                  className="flex w-fit items-center gap-1.5 hover:text-ink hover:underline"
                >
                  <img
                    src={`/logos/${provider}.png`}
                    alt={providerLogoAlt(provider)}
                    width={16}
                    height={16}
                    loading="lazy"
                    className="logo-mono inline-block h-4 w-4 shrink-0 rounded-[3px]"
                  />
                  {providerName(provider)}
                </a>
              </th>
            ))}
          </tr>
        </thead>
        {data.areas.map((area) => (
          <tbody key={area.id}>
            <tr className="border-t border-line bg-sunken/60">
              <th
                scope="colgroup"
                colSpan={providers.length + 1}
                className="p-3 text-left text-xs font-medium tracking-widest text-ink-3 uppercase"
              >
                {area.label}
              </th>
            </tr>
            {area.features.map((feature) => {
              const hasSubs = !!feature.children?.length;
              return hasSubs ? (
                <ExpandableFeature
                  key={feature.id}
                  label={feature.label}
                  description={feature.description}
                  subRows={feature.children!.map((sub) => (
                    <FeatureRow
                      key={sub.id}
                      id={`feature-${sub.id}`}
                      className="border-t border-line/50 bg-surface/80 align-top"
                    >
                      <th scope="row" className="py-2.5 pr-3 pl-5 text-left sm:pl-8 font-normal">
                        <span className="text-xs text-ink-2">{sub.label}</span>
                      </th>
                      {providers.map((provider) => (
                        <td key={provider} className="px-3 py-2.5">
                          <FeatureValue cell={featureCell(data, provider, sub.id)} inline={single} />
                        </td>
                      ))}
                    </FeatureRow>
                  ))}
                >
                  {/* A feature with sub-features carries no status of its own: the sub-rows are the answer. */}
                  {providers.map((provider) => (
                    <td key={provider} className="p-3" />
                  ))}
                </ExpandableFeature>
              ) : (
                <FeatureRow
                  key={feature.id}
                  id={`feature-${feature.id}`}
                  className="border-t border-line bg-surface align-top"
                >
                  <th scope="row" className="p-3 text-left font-normal">
                    <span className="font-medium text-ink">{feature.label}</span>
                    <p className="mt-0.5 max-w-xs text-xs leading-relaxed text-ink-3">{feature.description}</p>
                  </th>
                  {providers.map((provider) => (
                    <td key={provider} className="p-3">
                      <FeatureValue cell={featureCell(data, provider, feature.id)} inline={single} />
                    </td>
                  ))}
                </FeatureRow>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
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
