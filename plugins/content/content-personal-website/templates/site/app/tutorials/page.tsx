import type { Metadata } from 'next';
import Link from 'next/link';
import { tutorials } from '../lib/content';

export const metadata: Metadata = {
  title: 'Tutorials',
  alternates: { canonical: '/tutorials/', types: { 'application/rss+xml': '/tutorials/feed.xml' } },
};

export default function Tutorials() {
  const bySeries = new Map<string, ReturnType<typeof tutorials>>();
  for (const t of tutorials()) bySeries.set(t.series, [...(bySeries.get(t.series) || []), t]);
  return (
    <>
      <h1 className="mb-8 text-3xl font-bold">Tutorials</h1>
      {[...bySeries].map(([series, lessons]) => (
        <section key={series} className="mb-10">
          <h2 className="mb-4 text-xl font-semibold">{series}</h2>
          <ol className="space-y-4">
            {lessons.map((t) => (
              <li key={t.slug}>
                <p className="text-sm text-muted">Part {t.part} of {t.total}{t.readTime ? ` · ${t.readTime} min` : ''}</p>
                <Link href={`/tutorials/${t.slug}/`} className="font-medium hover:text-accent">{t.title}</Link>
                <p className="text-sm text-muted">{t.excerpt}</p>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </>
  );
}
