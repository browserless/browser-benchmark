import type { CopyBlock } from '@/lib/compare-page-copy';

export function CopyBlockView({ block, className = '' }: { block: CopyBlock; className?: string }) {
  return (
    <div className={className}>
      <p className="max-w-3xl text-sm leading-relaxed text-ink-2">{block.lead}</p>
      {block.bullets.length > 0 ? (
        <ul className="mt-2 max-w-3xl list-disc space-y-1 pl-5 text-sm leading-relaxed text-ink-2">
          {block.bullets.map((bullet) => (
            <li key={bullet}>{bullet}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
