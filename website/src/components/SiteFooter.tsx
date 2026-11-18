/** Site-wide footer credit, shown under every page. */
export function SiteFooter() {
  return (
    <footer className="border-t border-line bg-ground">
      <p className="mx-auto max-w-6xl px-4 py-6 text-center text-sm text-ink-3 sm:px-6">
        Built with{' '}
        <span role="img" aria-label="love" className="text-ink-2">
          ♥
        </span>{' '}
        by the team @{' '}
        <a
          href="https://www.browserless.io"
          target="_blank"
          rel="noopener noreferrer"
          className="text-ink-2 underline-offset-2 hover:text-ink hover:underline"
        >
          Browserless.io
        </a>
      </p>
    </footer>
  );
}
