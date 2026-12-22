'use client';

import { compareHref } from '@/lib/compare';
import { providerName } from '@/lib/format';
import { useId, useState } from 'react';

/** Pick another provider and open the pair's feature comparison. */
export function ComparePicker({ provider, others }: { provider: string; others: string[] }) {
  const id = useId();
  const [other, setOther] = useState(others[0] ?? '');
  if (others.length === 0) return null;
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        // Only navigate to a provider from the list, never to whatever text the select holds.
        if (others.includes(other)) window.location.assign(compareHref(provider, other, '#features'));
      }}
    >
      <div>
        <label htmlFor={id} className="block text-xs text-ink-3">
          Compare {providerName(provider)}&apos;s features with
        </label>
        <select
          id={id}
          value={other}
          onChange={(event) => setOther(event.target.value)}
          className="mt-1 rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink"
        >
          {others.map((candidate) => (
            <option key={candidate} value={candidate}>
              {providerName(candidate)}
            </option>
          ))}
        </select>
      </div>
      <button
        type="submit"
        className="rounded-md border border-accent/40 bg-accent/8 px-4 py-2 text-sm font-medium text-ink hover:bg-accent/15"
      >
        Compare
      </button>
    </form>
  );
}
