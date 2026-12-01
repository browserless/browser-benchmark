'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Filter/sort state lives in the URL query string so any view is linkable -
 * disputing a specific number means linking the exact view that shows it.
 *
 * The statically exported HTML renders defaults; the URL is read once after
 * hydration and on back/forward navigation. Writes use replaceState so
 * filter twiddling doesn't pollute history.
 */
export function useUrlState() {
  const [params, setParams] = useState<Record<string, string>>({});
  // False until the query string has been read, so callers can hold off on work that depends on it.
  const [ready, setReady] = useState(false);
  // Mirror of `params` so `set` can compute the next value and write the URL
  // outside React's render phase (a side effect inside a setState updater
  // trips Next's router mid-render).
  const paramsRef = useRef(params);

  useEffect(() => {
    const read = () => {
      const sp = new URLSearchParams(window.location.search);
      paramsRef.current = Object.fromEntries(sp.entries());
      setParams(paramsRef.current);
    };
    read();
    setReady(true);
    window.addEventListener('popstate', read);
    return () => window.removeEventListener('popstate', read);
  }, []);

  const set = useCallback((updates: Record<string, string | null>) => {
    const next = { ...paramsRef.current };
    for (const [k, v] of Object.entries(updates)) {
      if (v == null) delete next[k];
      else next[k] = v;
    }
    paramsRef.current = next;
    const qs = new URLSearchParams(next).toString();
    window.history.replaceState(null, '', qs ? `?${qs}` : window.location.pathname);
    setParams(next);
  }, []);

  return { params, set, ready };
}
