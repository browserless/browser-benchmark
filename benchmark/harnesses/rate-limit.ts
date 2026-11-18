// Retries a provider request that was refused with HTTP 429, so an account's request-rate limit delays a Track 2
// task instead of failing it. A 429 means the provider did nothing with the request, so retrying is safe even for
// one that creates a run.
import { sleep } from './timing.js';

export type FetchImpl = (input: string, init?: RequestInit) => Promise<Response>;

export interface RateLimitRetryOptions {
  // Retries after the first attempt; the last 429 is returned as is once they run out.
  retries?: number;
  // Wait before the first retry when the response has no usable Retry-After; doubles on each retry.
  baseDelayMs?: number;
  // Upper bound on any single wait, including a Retry-After the provider asks for.
  maxDelayMs?: number;
}

export const RATE_LIMIT_RETRIES = 5;
const BASE_DELAY_MS = 2_000;
const MAX_DELAY_MS = 30_000;

// Retry-After is either a number of seconds or an HTTP date.
export function retryAfterMs(header: string | null, now = Date.now()): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (header.trim() !== '' && Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(header);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

export async function fetchWithRateLimitRetry(
  fetchImpl: FetchImpl,
  url: string,
  init: RequestInit = {},
  { retries = RATE_LIMIT_RETRIES, baseDelayMs = BASE_DELAY_MS, maxDelayMs = MAX_DELAY_MS }: RateLimitRetryOptions = {},
): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetchImpl(url, init);
    if (response.status !== 429 || attempt >= retries) return response;
    const wait = retryAfterMs(response.headers.get('retry-after')) ?? baseDelayMs * 2 ** attempt;
    // Release the refused response's body before waiting.
    await response.body?.cancel().catch(() => undefined);
    await sleep(Math.min(wait, maxDelayMs), init.signal ?? undefined);
    init.signal?.throwIfAborted();
  }
}
