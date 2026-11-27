// Shared polling helper for REST-based harnesses that return a run/job to poll (currently just Firecrawl).
import { elapsed, sleep, timeoutResult } from './timing.js';
import { fetchWithRateLimitRetry } from './rate-limit.js';
import type { TaskResult } from '../../shared/results-schema.js';

interface PollableRun {
  // Only the creation response is guaranteed to carry it; Firecrawl's status responses don't repeat it.
  id?: string;
  status?: string;
  success?: boolean;
  steps?: unknown[];
  recording_url?: string;
  // Firecrawl's GET /v2/agent/{id} puts the actual extracted answer here.
  data?: unknown;
  // Firecrawl's failure reason, only present when status is failed.
  error?: string;
  // Credits Firecrawl charged the job so far.
  creditsUsed?: number;
}

function credits(run: PollableRun): number | undefined {
  const n = run.creditsUsed;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : undefined;
}

const TERMINAL_SUCCESS = new Set(['completed', 'succeeded', 'done']);
const TERMINAL_FAILURE = new Set(['failed', 'error', 'cancelled']);

function extractOutput(data: unknown): string | undefined {
  if (data === undefined || data === null) return undefined;
  return typeof data === 'string' ? data : JSON.stringify(data);
}

// Kept here as well, since every harness imports it from this module.
export { sleep } from './timing.js';

export async function pollUntilDone(
  initialRes: Response,
  opts: {
    statusUrl: (id: string) => string;
    headers: Record<string, string>;
    intervalMs?: number;
    timeoutMs?: number;
    signal?: AbortSignal;
  },
): Promise<TaskResult> {
  const start = Date.now();
  const interval = opts.intervalMs ?? 2000;
  const timeout = opts.timeoutMs ?? 5 * 60 * 1000;

  try {
    if (!initialRes.ok) {
      const body = await initialRes.text();
      // stepsTaken omitted — the job never even started.
      return {
        success: false,
        executionTimeS: elapsed(start),
        errorType: 'agent-error',
        errorMessage: `job creation failed: ${initialRes.status} ${body}`,
      };
    }

    let run = (await initialRes.json()) as PollableRun;
    const jobId = run.id;
    if (!jobId) {
      return {
        success: false,
        executionTimeS: elapsed(start),
        errorType: 'agent-error',
        errorMessage: 'job creation response had no id',
      };
    }
    while (!TERMINAL_SUCCESS.has(run.status ?? '') && !TERMINAL_FAILURE.has(run.status ?? '')) {
      if (Date.now() - start > timeout) {
        // stepsTaken undefined (not 0): Firecrawl's real response schema has no steps field, so this was always 0 anyway.
        return timeoutResult(start, { stepsTaken: run.steps?.length, providerCreditsUsed: credits(run) });
      }
      await sleep(interval, opts.signal);
      const res = await fetchWithRateLimitRetry(fetch, opts.statusUrl(jobId), {
        headers: opts.headers,
        signal: opts.signal,
      });
      if (!res.ok) {
        return {
          success: false,
          executionTimeS: elapsed(start),
          stepsTaken: run.steps?.length,
          errorType: 'agent-error',
          errorMessage: `status poll failed: ${res.status} ${await res.text()}`,
          providerCreditsUsed: credits(run),
        };
      }
      run = (await res.json()) as PollableRun;
    }

    const success = TERMINAL_SUCCESS.has(run.status ?? '') && (run.success ?? true);
    return {
      success,
      executionTimeS: elapsed(start),
      stepsTaken: run.steps?.length,
      errorType: success ? 'none' : 'agent-error',
      errorMessage: success ? undefined : (run.error ?? `job ended with status ${run.status}`),
      providerRunId: jobId,
      sessionRecordingUrl: run.recording_url || undefined,
      output: extractOutput(run.data),
      providerCreditsUsed: credits(run),
    };
  } catch (err) {
    // Without this check, the AbortError could race withTimeout's synthetic timeout result and surface
    // as a misleading agent-error instead of the timeout it actually is.
    if (opts.signal?.aborted) return timeoutResult(start);
    throw err;
  }
}
