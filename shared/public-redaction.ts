import { parsePersistedRun, type RunMetadata, type Track1Row, type Track2Row } from './results-schema.js';

export const PUBLIC_REDACTION_SCHEMA_VERSION = 1;

const SENSITIVE_QUERY_KEY = /(?:api[-_]?key|auth|authorization|credential|password|secret|session|token)/i;

/** Remove credentials and sensitive identifiers while retaining useful diagnostic context. */
export function redactSensitiveText(value: string): string {
  return value
    .replace(/\bauthorization(\s*[=:]\s*)(?:Bearer\s+)?[^\s,;]+/gi, 'Authorization$1[REDACTED]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[REDACTED_JWT]')
    .replace(
      /\b(auth|api[-_ ]?key|credential|password|secret|session[-_ ]?id|token)(\s*[=:]\s*)([^\s,;]+)/gi,
      '$1$2[REDACTED]',
    )
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]')
    .replace(/(?:https?|wss?):\/\/[^\s"'<>]+/gi, (url) => sanitizeUrl(url));
}

/** Preserve the destination while removing URL credentials, fragments, and sensitive query values. */
export function sanitizeUrl(value: string): string {
  try {
    const hadNoPath = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]+(?:[?#]|$)/i.test(value);
    const url = new URL(value);
    url.username = '';
    url.password = '';
    url.hash = '';
    for (const key of url.searchParams.keys()) {
      if (SENSITIVE_QUERY_KEY.test(key)) url.searchParams.set(key, '[REDACTED]');
    }
    const sanitized = url.toString();
    return hadNoPath && url.pathname === '/' ? sanitized.replace(/\/(?=[?#]|$)/, '') : sanitized;
  } catch {
    return '[REDACTED_INVALID_URL]';
  }
}

function sanitizeTrack1Row(row: Track1Row): Track1Row {
  return {
    ...row,
    url: sanitizeUrl(row.url),
    browserlessWsEndpoint: row.browserlessWsEndpoint ? sanitizeUrl(row.browserlessWsEndpoint) : undefined,
    sampleErrorMessage: row.sampleErrorMessage ? redactSensitiveText(row.sampleErrorMessage) : row.sampleErrorMessage,
    diagnosticErrors: row.diagnosticErrors?.map((error) => ({
      ...error,
      errorMessage: redactSensitiveText(error.errorMessage),
    })),
    pages: row.pages?.map((page) => ({
      ...page,
      url: sanitizeUrl(page.url),
    })),
    firstBatch: {
      ...row.firstBatch,
      iterations: row.firstBatch.iterations.map((iteration) => ({
        ...iteration,
        errorMessage: iteration.errorMessage ? redactSensitiveText(iteration.errorMessage) : iteration.errorMessage,
        pages: iteration.pages?.map((page) => ({
          ...page,
          url: sanitizeUrl(page.url),
          errorMessage: page.errorMessage ? redactSensitiveText(page.errorMessage) : page.errorMessage,
        })),
      })),
    },
  };
}

function sanitizeTrack2Row(row: Track2Row): Track2Row {
  if (row.aggregate !== 'trial') return row;
  const sanitized = { ...row };
  delete sanitized.providerRunId;
  delete sanitized.sessionRecordingUrl;
  delete sanitized.output;
  if (sanitized.finalUrl) sanitized.finalUrl = sanitizeUrl(sanitized.finalUrl);
  if (sanitized.errorMessage) sanitized.errorMessage = redactSensitiveText(sanitized.errorMessage);
  if (sanitized.judgeError) sanitized.judgeError = redactSensitiveText(sanitized.judgeError);
  return sanitized;
}

/** Convert a validated private run into the only representation permitted in official_results. */
export function sanitizeRunForPublication(metadata: RunMetadata, rows: Array<Track1Row | Track2Row>): string {
  let publicMetadata: RunMetadata;
  let publicRows: Array<Track1Row | Track2Row>;

  if (metadata.track === 'track1') {
    publicMetadata = {
      ...metadata,
      browserlessWsEndpoint: metadata.browserlessWsEndpoint ? sanitizeUrl(metadata.browserlessWsEndpoint) : undefined,
      targetSetOverride: null,
      publicRedactionSchemaVersion: PUBLIC_REDACTION_SCHEMA_VERSION,
    };
    publicRows = (rows as Track1Row[]).map(sanitizeTrack1Row);
  } else {
    const metadataWithoutRunId = { ...metadata };
    delete metadataWithoutRunId.runId;
    publicMetadata = {
      ...metadataWithoutRunId,
      browserlessWsEndpoint: metadata.browserlessWsEndpoint ? sanitizeUrl(metadata.browserlessWsEndpoint) : undefined,
      tasks: metadata.tasks.map((task) => ({ ...task, startingUrl: sanitizeUrl(task.startingUrl) })),
      publicRedactionSchemaVersion: PUBLIC_REDACTION_SCHEMA_VERSION,
    };
    publicRows = (rows as Track2Row[]).map(sanitizeTrack2Row);
  }

  const content = [publicMetadata, ...publicRows].map((value) => JSON.stringify(value)).join('\n') + '\n';
  parsePersistedRun('sanitized-publication.jsonl', content);
  return content;
}
