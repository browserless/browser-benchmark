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
