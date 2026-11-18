import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'export',
  trailingSlash: true,
  env: {
    // Pin preview links to the publication commit, not the earlier measurement source.
    NEXT_PUBLIC_RESULTS_REF: process.env.COMMIT_REF || 'main',
  },
  turbopack: {
    root: new URL('..', import.meta.url).pathname,
  },
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
