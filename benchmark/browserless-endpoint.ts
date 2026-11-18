// Builds every Browserless WebSocket URL from one optional cross-track base endpoint.
const DEFAULT_BROWSERLESS_WS_ENDPOINT = 'wss://production-sfo.browserless.io';

function browserlessEndpoint(): URL {
  const configured = process.env.BROWSERLESS_WS_ENDPOINT?.trim() || DEFAULT_BROWSERLESS_WS_ENDPOINT;
  let endpoint: URL;
  try {
    endpoint = new URL(configured);
  } catch {
    throw new Error('BROWSERLESS_WS_ENDPOINT must be a valid URL');
  }
  if (endpoint.protocol !== 'wss:') {
    throw new Error('BROWSERLESS_WS_ENDPOINT must use wss: so API credentials are encrypted in transit');
  }
  return endpoint;
}

export function browserlessWsUrl(path: string): string {
  const endpoint = browserlessEndpoint();
  const suffix = new URL(path, DEFAULT_BROWSERLESS_WS_ENDPOINT);
  endpoint.pathname = `${endpoint.pathname.replace(/\/+$/, '')}/${suffix.pathname.replace(/^\/+/, '')}`;
  for (const [name, value] of suffix.searchParams) {
    if (!endpoint.searchParams.has(name)) endpoint.searchParams.append(name, value);
  }
  endpoint.hash = '';
  return endpoint.toString();
}

// The same fleet over HTTPS, for Browserless REST APIs such as the Agent Run API.
export function browserlessHttpUrl(path: string): string {
  const url = new URL(browserlessWsUrl(path));
  url.protocol = 'https:';
  return url.toString();
}

// Safe run provenance: identifies the fleet/base path without recording credentials or arbitrary query values.
export function browserlessWsEndpointIdentity(): string {
  const endpoint = browserlessEndpoint();
  const pathname = endpoint.pathname.replace(/\/+$/, '');
  return `${endpoint.origin}${pathname === '' ? '' : pathname}`;
}
