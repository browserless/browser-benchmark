import { PageHeading } from '@/components/PageHeading';
import { loadTrack2Runs } from '@/lib/loader';
import { fmtCoveredUsd, fmtDate } from '@/lib/format';

export const metadata = {
  title: 'Browser Agent · Automated Browser Benchmark',
  robots: { index: false, follow: false },
};

/** Track 2: statically renders validated agent results, or an honest empty state before the first publication. */
export default function AgentsPage() {
  const [run] = loadTrack2Runs();
  const harnessRows = run?.rows.filter((row) => row.aggregate === 'harness') ?? [];

  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
      <header className="pt-14 pb-6 sm:pt-16">
        <h1 className="font-display text-4xl text-ink sm:text-5xl">Automated Browser Benchmark</h1>
        <p className="mt-3 max-w-2xl text-lg text-ink-2 sm:text-xl">An open comparison of browser automation tools</p>
      </header>
      {!run ? (
        <>
          <p className="mt-4 text-sm text-ink-3">No runs published yet.</p>
          <div className="mt-8 rounded-lg border border-line bg-surface px-6 py-12 text-center">
            <PageHeading label="Not yet published" className="font-display text-xl text-ink" />
            <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-ink-2">
              Track 2 measures hosted browser agents on a versioned, independently scored task set. Results appear here
              only after every provider shard is validated and published.
            </p>
          </div>
        </>
      ) : (
        <>
          <p className="mt-4 text-sm text-ink-3">
            Run of {fmtDate(run.meta.timestamp)} · {run.meta.tasks.length} tasks · {run.meta.trialsPerTask} trial
            {run.meta.trialsPerTask === 1 ? '' : 's'} per task ·{' '}
            <a className="underline" href={`/api/runs/${run.fileName}`}>
              raw JSONL
            </a>
          </p>
          <div className="mt-8 overflow-x-auto rounded-lg border border-line bg-surface">
            <table className="w-full min-w-[880px] text-left text-sm">
              <thead className="border-b border-line text-ink-3">
                <tr>
                  <th className="px-4 py-3 font-medium">Agent</th>
                  <th className="px-4 py-3 font-medium">Success</th>
                  <th className="px-4 py-3 font-medium">Avg. successful time</th>
                  <th className="px-4 py-3 font-medium">p95 successful time</th>
                  <th className="px-4 py-3 font-medium">Timeouts</th>
                  <th className="px-4 py-3 font-medium">Cost coverage</th>
                  <th className="px-4 py-3 font-medium">Avg. cost / trial</th>
                </tr>
              </thead>
              <tbody>
                {harnessRows.map((row) => (
                  <tr key={row.harness} className="border-b border-line last:border-0">
                    <td className="px-4 py-3 font-medium text-ink">{row.harness}</td>
                    <td className="num px-4 py-3">{formatRate(row.successRate)}</td>
                    <td className="num px-4 py-3">{formatSeconds(row.avgExecutionTimeS)}</td>
                    <td className="num px-4 py-3">{formatSeconds(row.p95ExecutionTimeS)}</td>
                    <td className="num px-4 py-3">{formatRate(row.timeoutRate)}</td>
                    <td className="num px-4 py-3">{formatRate(row.costCoverageRate)}</td>
                    <td className="num px-4 py-3">{fmtCoveredUsd(row.avgTotalTaskCostUsd, row.costCoverageRate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-ink-3">
            Latency covers judged successes only. Average total cost includes every trial and appears only when every
            trial for that agent reports complete cost; cost coverage shows whether that condition was met.
          </p>
        </>
      )}
    </div>
  );
}

function formatRate(value: number | null | undefined): string {
  return value == null ? '—' : `${(value * 100).toFixed(1)}%`;
}

function formatSeconds(value: number | null | undefined): string {
  return value == null ? '—' : `${value.toFixed(1)}s`;
}
