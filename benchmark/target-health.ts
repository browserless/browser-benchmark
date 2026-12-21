import { decodeBody } from './corpus/decode-body.js';
import { hasContent } from './providers/runner.js';
import type { Target } from './providers/targets.js';

export interface TargetHealth {
  target: string;
  outcome: 'assertion-present' | 'assertion-unverified' | 'http-error' | 'fetch-failed';
  status?: number;
  redirected?: boolean;
}

// Direct HTTP is a cheap advisory probe, not a browser or an independent bypass oracle.
// Missing text can mean a changed assertion, a block page, or client-rendered content.
export async function checkTargetHealth(target: Target, timeoutMs = 10_000): Promise<TargetHealth> {
  const result: TargetHealth = { target: target.id, outcome: 'fetch-failed' };
  try {
    const response = await fetch(target.url, { signal: AbortSignal.timeout(timeoutMs) });
    result.status = response.status;
    result.redirected = response.redirected;
    if (!response.ok) {
      await response.body?.cancel();
      return { ...result, outcome: 'http-error' };
    }
    // Bound decoded response bytes as well as time; a fast oversized page must not exhaust the runner.
    const chunks: Uint8Array[] = [];
    let remaining = 2 * 1024 * 1024;
    if (response.body) {
      for await (const chunk of response.body) {
        chunks.push(chunk.subarray(0, remaining));
        remaining -= chunks[chunks.length - 1].byteLength;
        if (remaining === 0) break; // Leaving the iterator cancels the remaining body.
      }
    }
    const html = decodeBody(Buffer.concat(chunks), response.headers.get('content-type'));
    return { ...result, outcome: hasContent(html, target.containsText) ? 'assertion-present' : 'assertion-unverified' };
  } catch {
    // Fetch errors can include URLs or credentials. Persist only the inconclusive outcome.
    return result;
  }
}
