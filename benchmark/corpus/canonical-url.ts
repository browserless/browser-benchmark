import { lookup } from 'node:dns/promises';
import { request as requestHttp } from 'node:http';
import { request as requestHttps } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { Readable } from 'node:stream';
import { getDomain } from 'tldts';

const TRACKING_PARAMETERS = new Set([
  '_ga',
  '_gl',
  'dclid',
  'fbclid',
  'gclid',
  'igshid',
  'mc_cid',
  'mc_eid',
  'msclkid',
  'ref',
  'ref_',
  'source',
]);

interface LookupAddress {
  address: string;
  family: 4 | 6;
}

export function isTrackingParameter(name: string): boolean {
  const normalized = name.toLowerCase();
  return normalized.startsWith('utm_') || TRACKING_PARAMETERS.has(normalized);
}

export function canonicalizeUrl(value: string): string {
  const url = new URL(value);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error(`URL must use HTTP(S): ${value}`);
  if (url.username || url.password) throw new Error(`URL must not contain credentials: ${value}`);

  url.hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  url.hash = '';
  for (const key of [...url.searchParams.keys()]) {
    if (isTrackingParameter(key)) url.searchParams.delete(key);
  }
  url.searchParams.sort();
  if (url.pathname !== '/') url.pathname = url.pathname.replace(/\/{2,}/g, '/').replace(/\/$/, '');
  return url.toString();
}

export function registrableDomain(value: string): string {
  const domain = getDomain(new URL(value).hostname.toLowerCase());
  if (!domain) throw new Error(`URL has no registrable domain: ${value}`);
  return domain;
}

const nonPublicIpv4 = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
] as const) {
  nonPublicIpv4.addSubnet(network, prefix, 'ipv4');
}
const nonPublicIpv6 = new BlockList();
for (const [network, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['::ffff:0:0', 96],
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['100::', 64],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['ff00::', 8],
] as const) {
  nonPublicIpv6.addSubnet(network, prefix, 'ipv6');
}

export function isPublicIp(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return !nonPublicIpv4.check(address, 'ipv4');
  if (version === 6) return !nonPublicIpv6.check(address, 'ipv6');
  return false;
}

interface ResolvedPublicUrl {
  url: URL;
  addresses: LookupAddress[];
}

async function resolvePublicHttpUrl(value: string): Promise<ResolvedPublicUrl> {
  const canonical = canonicalizeUrl(value);
  const url = new URL(canonical);
  if (url.hostname === 'localhost' || url.hostname.endsWith('.localhost')) {
    throw new Error(`URL resolves to a local hostname: ${value}`);
  }
  const addresses = (await lookup(url.hostname, { all: true, verbatim: true })) as LookupAddress[];
  if (addresses.length === 0 || addresses.some(({ address }) => !isPublicIp(address))) {
    throw new Error(`URL resolves to a non-public address: ${value}`);
  }
  return { url, addresses };
}

export async function assertPublicHttpUrl(value: string): Promise<URL> {
  return (await resolvePublicHttpUrl(value)).url;
}

function fetchPinned(url: URL, address: LookupAddress, init: RequestInit): Promise<Response> {
  if (init.body !== undefined && init.body !== null) throw new Error('safeFetch does not support request bodies');
  const headers = new Headers(init.headers);
  if (!headers.has('accept-encoding')) headers.set('accept-encoding', 'identity');
  const request = url.protocol === 'https:' ? requestHttps : requestHttp;
  return new Promise((resolve, reject) => {
    const outgoing = request(
      url,
      {
        method: init.method ?? 'GET',
        headers: Object.fromEntries(headers.entries()),
        signal: init.signal ?? undefined,
        servername: url.hostname,
        family: address.family,
        lookup: (_hostname, _options, callback) => callback(null, address.address, address.family),
      },
      (incoming) => {
        const responseHeaders = new Headers();
        for (let index = 0; index < incoming.rawHeaders.length; index += 2) {
          responseHeaders.append(incoming.rawHeaders[index], incoming.rawHeaders[index + 1]);
        }
        const status = incoming.statusCode ?? 500;
        const body = status === 204 || status === 304 ? null : Readable.toWeb(incoming);
        resolve(
          new Response(body as unknown as BodyInit | null, {
            status,
            statusText: incoming.statusMessage,
            headers: responseHeaders,
          }),
        );
      },
    );
    outgoing.on('error', reject);
    outgoing.end();
  });
}

export interface SafeFetchResult {
  response: Response;
  redirectChain: string[];
}

export async function safeFetch(
  value: string,
  init: RequestInit & { maximumRedirects?: number } = {},
): Promise<SafeFetchResult> {
  const maximumRedirects = init.maximumRedirects ?? 5;
  const requestInit = { ...init };
  delete requestInit.maximumRedirects;
  let resolved = await resolvePublicHttpUrl(value);
  let current = resolved.url.toString();
  const redirectChain = [current];

  for (let redirects = 0; ; redirects += 1) {
    const address = resolved.addresses.find(({ family }) => family === 4) ?? resolved.addresses[0];
    const response = await fetchPinned(resolved.url, address, requestInit);
    if (![301, 302, 303, 307, 308].includes(response.status)) return { response, redirectChain };
    if (redirects >= maximumRedirects) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error(`redirect limit exceeded for ${value}`);
    }
    const location = response.headers.get('location');
    if (!location) return { response, redirectChain };
    const next = canonicalizeUrl(new URL(location, current).toString());
    await response.body?.cancel().catch(() => undefined);
    if (redirectChain.includes(next)) throw new Error(`redirect loop detected for ${value}`);
    resolved = await resolvePublicHttpUrl(next);
    redirectChain.push(next);
    current = next;
  }
}
