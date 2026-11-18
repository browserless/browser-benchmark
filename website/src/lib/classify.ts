import type { ResultRow } from '../../../shared/results-schema';

/**
 * Error classification (integrity rule 3.3).
 *
 * "Did not perform well" and "did not run" are different facts:
 *  - harness_error ; account/billing/auth/config problems. The provider was
 *    never actually benchmarked. Excluded from ALL scoring.
 *  - infra_failure ; timeouts, 503s, connection resets. Counted in
 *    reliability metrics, excluded from latency metrics.
 *  - blocked       ; the antibot defeated the session. A genuine stealth
 *    result; counts toward bypassRate.
 */

export type ErrorClass = 'harness_error' | 'infra_failure' | 'blocked';

export type RowStatus = 'ok' | 'blocked' | 'infra_failure' | 'harness_error';

const HARNESS_ERROR_PATTERNS: RegExp[] = [
  /paid balance/i,
  /requires at least \$/i,
  /\b401\b/,
  /403 forbidden/i,
  /invalid api key/i,
  /quota/i,
  /subscription/i,
  // The benchmark account ran out of credit or hit its plan's limits: an account problem, not provider reliability.
  /insufficient credits/i,
  /out of credits/i,
  /at least \$[\d.]+ in credits/i,
  /plan limit exceeded/i,
];

export function isHarnessErrorMessage(message: string | null | undefined): boolean {
  if (!message) return false;
  return HARNESS_ERROR_PATTERNS.some((p) => p.test(message));
}

export function classifyErrorMessage(message: string | null | undefined): ErrorClass | null {
  if (!message) return null;
  if (isHarnessErrorMessage(message)) return 'harness_error';
  return 'infra_failure';
}

/** All error messages attached to a row (sample-level and per-iteration). */
export function rowErrorMessages(row: ResultRow): string[] {
  const messages: string[] = [];
  if (row.sampleErrorMessage) messages.push(row.sampleErrorMessage);
  for (const it of row.firstBatch.iterations) {
    if (it.errorMessage && !messages.includes(it.errorMessage)) messages.push(it.errorMessage);
  }
  return messages;
}

/**
 * Classify a whole row.
 *
 * - harness_error if any of its error messages match the account/billing/auth
 *   patterns; the run never genuinely executed for this row.
 * - blocked if the antibot blocked any iteration (a real stealth result).
 * - infra_failure if iterations failed for infrastructure reasons.
 * - ok otherwise.
 *
 * blocked and infra_failure can coexist on one row; blocked wins for display
 * because the stealth result is the substantive fact, while failureRate and
 * blockedRate remain separately computed either way.
 */
export function classifyRow(row: ResultRow): RowStatus {
  if (rowErrorMessages(row).some(isHarnessErrorMessage)) return 'harness_error';
  const iterations = row.firstBatch.iterations;
  if (row.blockedRate > 0 || iterations.some((i) => i.blocked)) return 'blocked';
  if (row.failureRate > 0 || iterations.some((i) => i.failed)) return 'infra_failure';
  return 'ok';
}

/**
 * Provider status within a scope (a set of that provider's rows under the
 * active filters). A provider whose rows in scope are majority harness_error
 * has not been benchmarked there; rule 3.3 forbids rendering that as 0%.
 */
export type ProviderScopeStatus = 'benchmarked' | 'not_benchmarked' | 'no_data';

export function providerScopeStatus(rows: ResultRow[]): ProviderScopeStatus {
  if (rows.length === 0) return 'no_data';
  const harness = rows.filter((r) => classifyRow(r) === 'harness_error').length;
  return harness > rows.length / 2 ? 'not_benchmarked' : 'benchmarked';
}

/** Representative raw error text for a not-benchmarked provider. */
export function scopeHarnessError(rows: ResultRow[]): string | null {
  for (const row of rows) {
    for (const msg of rowErrorMessages(row)) {
      if (isHarnessErrorMessage(msg)) return msg;
    }
  }
  return null;
}
