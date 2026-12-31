import { providerName } from '@/lib/format';

/** Logo and provider name for a matrix column. The visible name is the full provider name. */
export function ProviderColumnHeader({
  provider,
  compact,
  tabIndex,
}: {
  provider: string;
  compact: boolean;
  tabIndex?: number;
}) {
  const name = providerName(provider);
  return (
    <a
      href={`/providers/${provider}/`}
      tabIndex={tabIndex}
      className={`flex hover:text-ink hover:underline ${compact ? 'w-full flex-col items-start gap-1' : 'w-fit items-center gap-1.5'}`}
    >
      <img
        src={`/logos/${provider}.png`}
        alt=""
        width={16}
        height={16}
        loading="lazy"
        className="logo-mono inline-block h-4 w-4 shrink-0 rounded-[3px]"
      />
      <span className={compact ? 'leading-tight break-words' : undefined}>{name}</span>
    </a>
  );
}
