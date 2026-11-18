// Shared timing/abort helpers used by every Track 2 harness.
import type { TaskResult } from '../../shared/results-schema.js';

export function elapsed(startMs: number): number {
  return (Date.now() - startMs) / 1000;
}

export function timeoutResult(startMs: number, extra?: Partial<TaskResult>): TaskResult {
  return { success: false, executionTimeS: elapsed(startMs), errorType: 'timeout', ...extra };
}

// Centralizes the abort-vs-error distinction so every harness's catch block reports abort as a clean timeout, not agent-error.
export function abortAwareErrorResult(
  startMs: number,
  signal: AbortSignal | undefined,
  err: unknown,
  extra?: Partial<TaskResult>,
): TaskResult {
  if (signal?.aborted) return timeoutResult(startMs, extra);
  return {
    success: false,
    executionTimeS: elapsed(startMs),
    errorType: 'agent-error',
    errorMessage: err instanceof Error ? err.message : String(err),
    ...extra,
  };
}

// Resolves on abort too, not just timeout — otherwise a sleep would block the abort check for its full
// interval, coupling TIMEOUT_GRACE_MS to every poller's interval with nothing enforcing it.
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  // An abort that already happened won't fire its event again, so it would otherwise wait the full time.
  if (signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}
