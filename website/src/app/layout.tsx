import type { Metadata } from 'next';
import { DM_Sans, Fraunces } from 'next/font/google';
import { BackToTop } from '@/components/BackToTop';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteNav } from '@/components/SiteNav';
import { SITE_URL } from '@/lib/site';
import './globals.css';

const dmSans = DM_Sans({
  subsets: ['latin'],
  variable: '--font-dm-sans',
});

const fraunces = Fraunces({
  subsets: ['latin'],
  variable: '--font-fraunces',
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: 'Cloud Browser Benchmark: Speed, Reliability & Cost',
  description:
    'Compare automated and cloud browser providers on reliability, anti-bot bypass, speed, concurrency, and cost. Explore reproducible benchmarks with raw data.',
};

// Applies the saved theme to <html> before first paint so there is no flash.
const themeInit = `(function(){try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark"){document.documentElement.setAttribute("data-theme",t);}}catch(e){}})();`;

// Google Tag Manager container (GA4 is configured inside it).
const GTM_ID = 'GTM-TR7P7M8P';
const gtagInit = `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: themeInit stamps data-theme on <html> before
    // hydration, so the attribute legitimately differs from the SSR output.
    <html lang="en" className={`${dmSans.variable} ${fraunces.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInit }} />
        <script async src={`https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`} />
        <script dangerouslySetInnerHTML={{ __html: gtagInit }} />
      </head>
      <body className="font-sans antialiased">
        <SiteNav />
        {children}
        <SiteFooter />
        <BackToTop />
      </body>
    </html>
  );
}
