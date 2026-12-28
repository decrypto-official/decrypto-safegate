import type { Metadata } from 'next';
import './globals.css';
import { Nav } from '@/components/Nav';
import { METHODOLOGY_VERSION } from '@safegate/scoring/model2.js';
import { loadPatterns } from '@safegate/patterns/resolve.js';
import { loadRegistry } from '@safegate/registry/lookup.js';

export const metadata: Metadata = {
  title: 'Safegate',
  description:
    'Paste a token address and see whether you can sell it, what money backs it and who controls it. Open, reproducible, with every reason shown.',
};

/**
 * Live counts for the footer, from the same loaders the scorer uses.
 *
 * The loaders throw when the data is missing, and nothing sits above the root
 * layout to catch that, so a failure here would take every page down at once.
 * It reads NA instead. The three data pages still fail loudly through their
 * own boundary, which is where that failure belongs.
 */
async function readCounts(): Promise<{ patterns: string; registry: string }> {
  try {
    const [patterns, registry] = await Promise.all([loadPatterns(), loadRegistry()]);
    return { patterns: String(patterns.length), registry: String(registry.length) };
  } catch {
    return { patterns: 'NA', registry: 'NA' };
  }
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const counts = await readCounts();

  return (
    <html lang="en">
      <body>
        <header className="site-header">
          {/* A plain link, so that it reloads: on a report it leads back to the start. */}
          <a className="brand" href="/">
            Safegate
          </a>
          <Nav />
        </header>
        <main className="content">{children}</main>
        <footer className="site-footer">
          Not financial advice, and never a promise that a token is safe. {counts.patterns} patterns, {counts.registry}{' '}
          registry entries, method {METHODOLOGY_VERSION}.
        </footer>
      </body>
    </html>
  );
}
