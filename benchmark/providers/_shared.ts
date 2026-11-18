// Shared helpers for Track 1 adapters: non-2xx handling, plus the one rate-limit retry policy every provider gets.
export async function fetchJsonOrThrow<T>(url: string, init: RequestInit, providerName: string): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`${providerName} request failed: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

// For calls whose response body isn't needed (teardown), so a 429 still surfaces as a retryable error.
export async function fetchOrThrow(url: string, init: RequestInit, providerName: string): Promise<void> {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`${providerName} request failed: ${res.status} ${await res.text()}`);
}

// Identical for every provider, so no adapter rides out a rate limit that another would fail on. Sized for
// the longest window a provider documents (Notte's per-hour session quota): six retries from 5s, doubling,
// capped at 5 minutes, about 5 minutes of waiting in all before the 429 counts as a failure.
export const RATE_LIMIT_RETRY_POLICY = {
  maxRetries: 6,
  baseDelayMs: 5_000,
  maxDelayMs: 5 * 60_000,
} as const;

// A 429 is recognized from the status an SDK or fetch error carries, or from its message when that's all
// there is (a rejected WebSocket upgrade, an SDK that only throws text). Deliberately not a bare "limit"
// match: a plan's usage or concurrency cap is an account error, not something waiting fixes.
export function isRateLimitError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { status?: unknown; statusCode?: unknown; response?: { status?: unknown }; message?: unknown };
  if (e.status === 429 || e.statusCode === 429 || e.response?.status === 429) return true;
  return typeof e.message === 'string' && /\b429\b|too many requests|rate limit exceeded/i.test(e.message);
}

// Indirection so tests can replace the wait without touching timers.
export const rateLimitClock = {
  sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
};

// Runs fn, retrying only rate-limit errors under RATE_LIMIT_RETRY_POLICY. Jitter keeps concurrent
// iterations from retrying in lockstep and re-triggering the same limit.
export async function retryOnRateLimit<T>(fn: () => Promise<T>): Promise<T> {
  const { maxRetries, baseDelayMs, maxDelayMs } = RATE_LIMIT_RETRY_POLICY;
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= maxRetries || !isRateLimitError(err)) throw err;
      const backoffMs = Math.min(baseDelayMs * 2 ** attempt, maxDelayMs);
      await rateLimitClock.sleep(backoffMs + Math.random() * baseDelayMs);
    }
  }
}
