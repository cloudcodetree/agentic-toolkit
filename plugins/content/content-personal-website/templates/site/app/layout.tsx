import type { Metadata } from 'next';
import Link from 'next/link';
import './globals.css';
import { config, preview, sectionOn } from './lib/content';

export const metadata: Metadata = {
  metadataBase: new URL(config.origin),
  title: { default: config.name, template: `%s | ${config.name}` },
  description: config.description,
  alternates: sectionOn('blog') ? { types: { 'application/rss+xml': [{ url: '/feed.xml', title: config.name }] } } : undefined,
  openGraph: { siteName: config.name, type: 'website' },
  icons: { icon: '/favicon.svg' },
  // Preview builds carry drafts: keep them out of every index.
  robots: preview ? { index: false, follow: false } : undefined,
};

const NAV = [
  { section: 'blog', href: '/blog/', label: 'Blog' },
  { section: 'tutorials', href: '/tutorials/', label: 'Tutorials' },
  { section: 'projects', href: '/projects/', label: 'Projects' },
  { section: 'resume', href: '/resume/', label: 'Resume' },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const links = [...NAV.filter((n) => sectionOn(n.section)), { section: 'about', href: '/about/', label: 'About' }];
  return (
    <html lang={config.language}>
      <body className="min-h-screen bg-canvas text-ink">
        {preview && (
          <div data-site-preview="" className="bg-accent px-4 py-2 text-center text-sm text-onaccent">
            Preview build. Drafts are visible and this origin is not indexed.
          </div>
        )}
        <a href="#main" className="sr-only focus:not-sr-only">Skip to content</a>
        <header className="border-b border-line">
          <nav aria-label="Main" className="mx-auto flex max-w-4xl flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4">
            <Link href="/" className="mr-auto font-semibold tracking-tight">{config.name}</Link>
            {links.map((l) => (
              <Link key={l.href} href={l.href} className="text-muted hover:text-ink">{l.label}</Link>
            ))}
          </nav>
        </header>
        <main id="main" className="mx-auto max-w-4xl px-5 py-10">{children}</main>
        <footer className="mx-auto max-w-4xl border-t border-line px-5 py-6 text-sm text-muted">
          <span>{config.author || config.name}</span>
          {sectionOn('blog') && <> · <a href="/feed.xml" className="hover:text-ink">RSS</a></>}
        </footer>
      </body>
    </html>
  );
}
