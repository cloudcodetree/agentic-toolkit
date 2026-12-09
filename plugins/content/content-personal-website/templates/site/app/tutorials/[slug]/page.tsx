import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { tutorials, tutorialTitle } from '../../lib/content';

type Props = { params: Promise<{ slug: string }> };

// Only public lessons get a route. A draft, or a lesson in an unreleased
// series, is compiled but never exported, so its URL does not exist.
export const dynamicParams = false;
export const generateStaticParams = () => tutorials().map((t) => ({ slug: t.slug }));

const find = (slug: string) => tutorials().find((t) => t.slug === slug);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = find((await params).slug);
  if (!t) return {};
  return {
    title: tutorialTitle(t),
    description: t.excerpt,
    alternates: { canonical: `/tutorials/${t.slug}/` },
    openGraph: { type: 'article', title: tutorialTitle(t), description: t.excerpt },
  };
}

export default async function Lesson({ params }: Props) {
  const t = find((await params).slug);
  if (!t) notFound();
  const { default: Body } = await import(`../../../content/tutorials/${t.slug}.mdx`);
  const series = tutorials().filter((x) => x.series === t.series);
  const prev = series.find((x) => x.part === t.part - 1);
  const next = series.find((x) => x.part === t.part + 1);
  return (
    <article>
      <p className="text-sm text-muted">{t.series} · Part {t.part} of {t.total}</p>
      <h1 className="mt-2 text-4xl font-bold tracking-tight">{t.title}</h1>
      <div className="prose mt-8"><Body /></div>
      <nav aria-label="Series" className="mt-14 flex justify-between gap-4 border-t border-line pt-6 text-sm">
        {prev ? <Link href={`/tutorials/${prev.slug}/`} className="hover:text-accent">Previous: {prev.title}</Link> : <span />}
        {next ? <Link href={`/tutorials/${next.slug}/`} className="hover:text-accent">Next: {next.title}</Link> : <span />}
      </nav>
    </article>
  );
}
