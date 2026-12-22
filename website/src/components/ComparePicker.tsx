'use client';

import { compareHref } from '@/lib/compare';
import { providerName } from '@/lib/format';
import { ChevronDown } from 'lucide-react';
import { useId, useState } from 'react';

/** Pick another provider and open the pair's feature comparison. */
export function ComparePicker({ provider, others }: { provider: string; others: string[] }) {
  const id = useId();
  const [other, setOther] = useState(others[0] ?? '');
  if (others.length === 0) return null;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        // Only navigate to a provider from the list, never to whatever text the select holds.
        if (others.includes(other)) window.location.assign(compareHref(provider, other, '#features'));
      }}
    >
      <label htmlFor={id} className="block text-sm text-ink-2">
        Compare {providerName(provider)}&apos;s features with
      </label>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <div className="relative">
          <select
            id={id}
            value={other}
            onChange={(event) => setOther(event.target.value)}
            className="min-w-56 appearance-none rounded-md border border-line bg-sunken py-2 pr-10 pl-3 text-sm text-ink"
          >
            {others.map((candidate) => (
              <option key={candidate} value={candidate}>
                {providerName(candidate)}
              </option>
            ))}
          </select>
          <ChevronDown
            size={16}
            strokeWidth={2}
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-ink-3"
          />
        </div>
        <button
          type="submit"
          className="rounded-md border border-accent/40 bg-accent/8 px-4 py-2 text-sm font-medium text-ink hover:bg-accent/15"
        >
          Compare
        </button>
      </div>
    </form>
  );
}
