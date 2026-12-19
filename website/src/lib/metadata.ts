import type { Metadata } from 'next';

export const SITE_NAME = 'Cloud Browser Benchmark';

export const OG_IMAGE = {
  url: '/og-image.png',
  width: 1200,
  height: 630,
  alt: 'Cloud Browser Benchmark: speed, reliability, and cost comparison',
} as const;

/** Shared Open Graph and Twitter Card fields for a public page. */
export function pageSocial({
  title,
  description,
  path,
}: {
  title: string;
  description: string;
  path: string;
}): Pick<Metadata, 'openGraph' | 'twitter'> {
  return {
    openGraph: {
      title,
      description,
      type: 'website',
      url: path,
      siteName: SITE_NAME,
      images: [OG_IMAGE],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [OG_IMAGE.url],
    },
  };
}
