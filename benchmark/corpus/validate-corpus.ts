import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { basename } from 'node:path';
import { canonicalizeUrl, safeFetch } from './canonical-url.js';
import { decodeBody } from './decode-body.js';
import { readCorpus, readValidationEvents, writeValidationEvents } from './io.js';
import {
  VALIDATION_SCHEMA_VERSION,
  corpusStatusSchema,
  validationEventSchema,
  type MaterializedTarget,
  type ValidationEvent,
  type ValidationResult,
} from './schema.js';
import { readMonthlySnapshot } from './snapshot.js';
import { categoryMap, loadTaxonomy, loadTaxonomySync, type Taxonomy } from './taxonomy.js';

const MAX_BODY_BYTES = 256 * 1024;
const VALIDATOR_VERSION = 'provider-neutral-http-v3';

async function cappedBody(response: Response): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < MAX_BODY_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    const remaining = MAX_BODY_BYTES - size;
    chunks.push(value.subarray(0, remaining));
    size += Math.min(value.length, remaining);
    if (value.length > remaining) break;
  }
  await reader.cancel().catch(() => undefined);
  return decodeBody(Buffer.concat(chunks), response.headers.get('content-type'));
}

function cookieNames(headers: Headers): Set<string> {
  return new Set(
    headers
      .getSetCookie()
      .map((value) => value.split('=', 1)[0]?.trim().toLowerCase())
      .filter((value): value is string => Boolean(value)),
  );
}

export function detectCategories(
  headers: Headers,
  body: string,
  finalUrl: string | undefined,
  taxonomy: Taxonomy,
): string[] {
  const names = new Set([...headers.keys()].map((value) => value.toLowerCase()));
  const values = [...headers.values()].join('\n').toLowerCase();
  const cookies = cookieNames(headers);
  const sample = body.toLowerCase();
  const hostname = finalUrl ? new URL(finalUrl).hostname.toLowerCase() : '';
  return taxonomy.categories
    .filter(
      ({ detection }) =>
        detection.headerNames.some((value) => names.has(value.toLowerCase())) ||
        detection.headerValues.some((value) => values.includes(value.toLowerCase())) ||
        detection.cookieNames.some((value) => cookies.has(value.toLowerCase())) ||
        detection.bodyText.some((value) => sample.includes(value.toLowerCase())) ||
        detection.hostSuffixes.some((value) => hostname === value || hostname.endsWith(`.${value}`)),
    )
    .map(({ id }) => id);
}

export function detectVendors(headers: Headers, body: string, finalUrl?: string): string[] {
  return detectCategories(headers, body, finalUrl, loadTaxonomySync());
}

interface ChallengeSignature {
  /** Header names, optionally with a value substring, that are only sent with a challenge or block response. */
  headers?: [name: string, value?: string][];
  /** Markers that appear in a challenge or block page body but not in the protected page itself. */
  bodyText?: string[];
  /** Matches the URL a vendor redirects blocked requests to. */
  url?: (url: URL) => boolean;
}

/**
 * Evidence that a vendor served its own challenge or block page, as opposed to the passive presence signals in the
 * taxonomy (a CDN header, a sensor cookie) that also appear on every normal page. These live here rather than in
 * taxonomy.json because snapshots pin the taxonomy hash.
 */
const CHALLENGE_SIGNATURES: Record<string, ChallengeSignature> = {
  akamai: { bodyText: ['/_sec/cp_challenge/', 'sec-if-cpt-container', 'bm-verify'] },
  'aws-waf': { headers: [['x-amzn-waf-action']] },
  cloudflare: { headers: [['cf-mitigated', 'challenge']], bodyText: ['window._cf_chl_opt'] },
  // Protected pages can name *.captcha-delivery.com in their CSP, so only the captcha and interstitial paths count.
  datadome: { bodyText: ['captcha-delivery.com/captcha/', 'captcha-delivery.com/interstitial/'] },
  // PerimeterX redirects blocked requests to /blocked?url=<base64 path>&uuid=<id>&vid=<visitor>, often with a 200.
  perimeterx: {
    bodyText: ['id="px-captcha"', 'captcha.px-cdn.net', 'captcha.px-cloud.net'],
    url: (url) => url.pathname === '/blocked' && url.searchParams.has('uuid') && url.searchParams.has('url'),
  },
};

/** Categories whose challenge or block page this response is, whatever its status code. */
export function detectChallengeCategories(
  headers: Headers,
  body: string,
  finalUrl: string | undefined,
  taxonomy: Taxonomy,
): string[] {
  const sample = body.toLowerCase();
  const url = finalUrl ? new URL(finalUrl) : undefined;
  return taxonomy.categories
    .filter(({ id }) => {
      const signature = CHALLENGE_SIGNATURES[id];
      if (!signature) return false;
      return (
        (signature.headers ?? []).some(([name, value]) => {
          const header = headers.get(name);
          return header !== null && (value === undefined || header.toLowerCase().includes(value));
        }) ||
        (signature.bodyText ?? []).some((value) => sample.includes(value.toLowerCase())) ||
        (url !== undefined && signature.url?.(url) === true)
      );
    })
    .map(({ id }) => id);
}

const NAMED_ENTITIES = new Map([
  ['amp', '&'],
  ['quot', '"'],
  ['apos', "'"],
  ['lt', '<'],
  ['gt', '>'],
]);

function decodeEntities(value: string): string {
  // One pass, so a decoded '&' is never decoded again ('&amp;lt;' stays '&lt;').
  return value.replace(/&(?:#(\d+)|([a-z]+));/gi, (match, number?: string, name?: string) =>
    number !== undefined ? String.fromCodePoint(Number(number)) : (NAMED_ENTITIES.get(name!.toLowerCase()) ?? match),
  );
}

function cleanText(value: string): string {
  return decodeEntities(
    value
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );
}

function assertionCandidate(body: string): ValidationResult['assertionCandidate'] {
  const title = body.match(/<title(?:\s[^>]*)?>([\s\S]*?)<\/title>/i)?.[1];
  const heading = body.match(/<h1(?:\s[^>]*)?>([\s\S]*?)<\/h1>/i)?.[1];
  for (const [source, raw] of [
    ['heading', heading],
    ['document-title', title],
  ] as const) {
    if (!raw) continue;
    const value = cleanText(raw);
    // U+FFFD marks bytes the decoder could not read. No rendered page contains it, so it can never match.
    if (
      value.length >= 8 &&
      value.length <= 200 &&
      !value.includes('\uFFFD') &&
      !/access denied|captcha|just a moment|robot|blocked/i.test(value)
    ) {
      return { type: 'contains-text', value, source };
    }
  }
  return null;
}

function detectAccessChanges(
  body: string,
  status: number,
): { authenticationDetected: boolean; paywallDetected: boolean } {
  const title = cleanText(body.match(/<title(?:\s[^>]*)?>([\s\S]*?)<\/title>/i)?.[1] ?? '').toLowerCase();
  const sample = cleanText(body.slice(0, 40_000)).toLowerCase();
  return {
    authenticationDetected:
      status === 401 ||
      /^(sign in|log in|login)(\b|\s[-|])/i.test(title) ||
      /\b(please|must|need to) (sign in|log in) to continue\b|\b(authentication|login) required\b/.test(sample),
    paywallDetected: /\b(subscribe to continue|subscription required|already a subscriber|unlock this article)\b/.test(
      sample,
    ),
  };
}

export interface ValidationResponse {
  checkedAt: string;
  redirectChain: string[];
  finalUrl: string;
  ok: boolean;
  status: number;
  headers: Headers;
  body: string;
}

/** Classify a fetched response; kept apart from the fetch so the classification can be tested offline. */
export function responseValidationResult(
  entry: MaterializedTarget,
  taxonomy: Taxonomy,
  { checkedAt, redirectChain, finalUrl, ok, status, headers, body }: ValidationResponse,
): ValidationResult {
  const access = detectAccessChanges(body, status);
  const challengeCategories = detectChallengeCategories(headers, body, finalUrl, taxonomy);
  const outcome = validationOutcome(ok, status, redirectChain.length, challengeCategories.length > 0);
  const observedCategories = detectCategories(headers, body, finalUrl, taxonomy);
  return {
    checkedAt,
    finalUrl,
    redirectChain,
    httpStatus: status,
    // A vendor that served its challenge was observed, even when the block page carries none of its passive signals.
    observedCategories: taxonomy.categories
      .map(({ id }) => id)
      .filter((id) => observedCategories.includes(id) || challengeCategories.includes(id)),
    challengeCategories,
    // An empty body (a 204, for example) has no page to check the assertion against.
    assertionPresent: entry.containsText && body ? body.toLowerCase().includes(entry.containsText.toLowerCase()) : null,
    ...access,
    assertionCandidate:
      (outcome === 'reachable' || outcome === 'redirected') && !access.authenticationDetected && !access.paywallDetected
        ? assertionCandidate(body)
        : null,
    outcome,
    error: null,
    bodySha256: createHash('sha256').update(body).digest('hex'),
  };
}

export async function validateEntry(
  entry: MaterializedTarget,
  taxonomy: Taxonomy = loadTaxonomySync(),
  timeoutMs = 15_000,
): Promise<ValidationEvent> {
  const checkedAt = new Date().toISOString();
  const id = `validation-${createHash('sha256').update(`${entry.id}:${checkedAt}`).digest('hex').slice(0, 20)}`;
  try {
    const { response, redirectChain } = await safeFetch(entry.url, {
      maximumRedirects: 5,
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'user-agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
        accept: 'text/html,application/xhtml+xml',
      },
    });
    const body = await cappedBody(response);
    const result = responseValidationResult(entry, taxonomy, {
      checkedAt,
      redirectChain,
      finalUrl: canonicalizeUrl(response.url || redirectChain.at(-1)!),
      ok: response.ok,
      status: response.status,
      headers: response.headers,
      body,
    });
    return validationEventSchema.parse({
      schemaVersion: VALIDATION_SCHEMA_VERSION,
      id,
      targetId: entry.id,
      validatorVersion: VALIDATOR_VERSION,
      result,
    });
  } catch (error) {
    return validationEventSchema.parse({
      schemaVersion: VALIDATION_SCHEMA_VERSION,
      id,
      targetId: entry.id,
      validatorVersion: VALIDATOR_VERSION,
      result: {
        checkedAt,
        finalUrl: null,
        redirectChain: [entry.url],
        httpStatus: null,
        observedCategories: [],
        challengeCategories: [],
        assertionPresent: null,
        authenticationDetected: false,
        paywallDetected: false,
        assertionCandidate: null,
        outcome: 'error',
        error: error instanceof Error ? error.message : String(error),
        bodySha256: null,
      },
    });
  }
}

export function validationOutcome(
  responseOk: boolean,
  status: number,
  redirectCount: number,
  challengeDetected = false,
): ValidationResult['outcome'] {
  // AWS WAF serves its JavaScript challenge as 202, and some vendors serve block pages with a 200, so either is a
  // challenge rather than the page.
  if (status === 202 || challengeDetected) return 'blocked';
  if (responseOk) return redirectCount > 1 ? 'redirected' : 'reachable';
  return status === 401 || status === 403 || status === 429 ? 'blocked' : 'unreachable';
}

export async function mapConcurrent<T, R>(
  values: T[],
  concurrency: number,
  fn: (value: T) => Promise<R>,
): Promise<R[]> {
  const output = new Array<R>(values.length);
  let cursor = 0;
  async function worker(): Promise<void> {
    while (cursor < values.length) {
      const index = cursor++;
      output[index] = await fn(values[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, values.length) }, () => worker()));
  return output;
}

async function main(): Promise<void> {
  const args = parseArgs({
    options: {
      corpus: { type: 'string', default: 'benchmark/corpus/generated/stealth-urls.ndjson' },
      events: { type: 'string', default: 'benchmark/corpus/validation/events.ndjson' },
      taxonomy: { type: 'string', default: 'benchmark/corpus/taxonomy.json' },
      category: { type: 'string' },
      vendor: { type: 'string' },
      status: { type: 'string' },
      limit: { type: 'string' },
      concurrency: { type: 'string', default: '8' },
      'timeout-ms': { type: 'string', default: '15000' },
      due: { type: 'boolean', default: false },
      snapshot: { type: 'string' },
    },
  });
  const concurrency = Number(args.values.concurrency);
  const timeoutMs = Number(args.values['timeout-ms']);
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 64)
    throw new Error('concurrency must be 1-64');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1_000) throw new Error('timeout-ms must be at least 1000');
  if (args.values.status !== undefined) corpusStatusSchema.parse(args.values.status);
  const limit = args.values.limit === undefined ? undefined : Number(args.values.limit);
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1))
    throw new Error('limit must be a positive integer');

  const [taxonomy, existingEvents] = await Promise.all([
    loadTaxonomy(args.values.taxonomy!),
    readValidationEvents(args.values.events!),
  ]);
  const category = args.values.category ?? args.values.vendor;
  const categories = categoryMap(taxonomy);
  if (category && !categories.has(category)) throw new Error(`Unknown corpus category: ${category}`);
  let entries = await readCorpus(args.values.corpus!);
  if (args.values.snapshot) {
    const snapshotTargets = new Map(
      (await readMonthlySnapshot(args.values.snapshot)).targets.map((target) => [target.id, target]),
    );
    const missing = [...snapshotTargets.keys()].filter((id) => !entries.some((entry) => entry.id === id));
    if (missing.length) throw new Error(`snapshot targets missing from corpus: ${missing.join(', ')}`);
    entries = entries.filter(({ id }) => snapshotTargets.has(id));
    // Validation evidence is recorded against the corpus entry, so it must describe the URL the snapshot loads.
    const changed = entries.filter(({ id, url, containsText }) => {
      const target = snapshotTargets.get(id)!;
      return target.url !== url || target.containsText !== containsText;
    });
    if (changed.length)
      throw new Error(`corpus entries changed since the snapshot: ${changed.map(({ id }) => id).join(', ')}`);
  }
  if (category) entries = entries.filter(({ vendor }) => vendor === category);
  if (args.values.status !== undefined) entries = entries.filter(({ status }) => status === args.values.status);
  if (args.values.due) {
    const now = Date.now();
    entries = entries.filter((entry) => {
      if (!entry.lastVerifiedAt) return true;
      const ttl = categories.get(entry.vendor)!.validationTtlDays * 86_400_000;
      return now - new Date(entry.lastVerifiedAt).getTime() >= ttl;
    });
  }
  if (limit !== undefined) entries = entries.slice(0, limit);
  if (entries.length === 0) throw new Error('no corpus entries matched the provided filters');

  let complete = 0;
  const newEvents = await mapConcurrent(entries, concurrency, async (entry) => {
    const event = await validateEntry(entry, taxonomy, timeoutMs);
    complete += 1;
    if (complete % 25 === 0 || complete === entries.length) console.error(`validated ${complete}/${entries.length}`);
    return event;
  });
  await writeValidationEvents(args.values.events!, [...existingEvents, ...newEvents]);
  console.log(JSON.stringify({ validated: newEvents.length, events: args.values.events }));
}

if (process.argv[1] && basename(fileURLToPath(import.meta.url)) === basename(process.argv[1])) await main();
