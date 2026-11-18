import { HARNESS_REPO_URL } from '../config';
import type { HistoryEntry } from './aggregate';

/** Monthly display only; the independently measured source files remain intact. */
export function monthlyRunHistory(history: HistoryEntry[]) {
  const months = new Map<string, { id: string; label: string; files: HistoryEntry[] }>();
  for (const file of [...history].sort((a, b) => b.timestamp.localeCompare(a.timestamp))) {
    const id = file.timestamp.slice(0, 7);
    let month = months.get(id);
    if (!month) {
      month = {
        id,
        label: new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
          new Date(file.timestamp),
        ),
        files: [],
      };
      months.set(id, month);
    }
    month.files.push(file);
  }
  return [...months.values()];
}

export function githubResultFile(fileName: string, ref = process.env.NEXT_PUBLIC_RESULTS_REF || 'main') {
  return `${HARNESS_REPO_URL}/blob/${encodeURIComponent(ref)}/official_results/${encodeURIComponent(fileName)}`;
}
