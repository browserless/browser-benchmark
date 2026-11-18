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

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: themeInit stamps data-theme on <html> before
    // hydration, so the attribute legitimately differs from the SSR output.
    <html lang="en" className={`${dmSans.variable} ${fraunces.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInit }} />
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
