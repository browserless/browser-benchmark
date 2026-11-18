/** Canonical origin for metadata, robots.txt and the sitemap: the custom domain, not the Netlify subdomain. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://cloudbrowserbenchmark.com').replace(/\/$/, '');
