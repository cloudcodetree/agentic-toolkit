import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { projectHasPage, projects } from '../../lib/content';

type Props = { params: Promise<{ slug: string }> };

// A project gets a page only when content/projects/<slug>.mdx exists.
export const dynamicParams = false;
export const generateStaticParams = () => projects().filter((p) => projectHasPage(p.slug)).map((p) => ({ slug: p.slug }));

const find = (slug: string) => projects().find((p) => p.slug === slug && projectHasPage(p.slug));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = find((await params).slug);
  if (!p) return {};
  return { title: p.title, description: p.summary, alternates: { canonical: `/projects/${p.slug}/` } };
}

export default async function ProjectPage({ params }: Props) {
  const p = find((await params).slug);
  if (!p) notFound();
  const { default: Body } = await import(`../../../content/projects/${p.slug}.mdx`);
  return (
    <article>
      <h1 className="text-4xl font-bold tracking-tight">{p.title}</h1>
      <p className="mt-4 text-lg text-muted">{p.summary}</p>
      <p className="mt-4 flex gap-4 text-sm">
        {p.url && <a href={p.url} rel="noopener noreferrer" className="text-accent underline">Visit</a>}
        {p.repoUrl && <a href={p.repoUrl} rel="noopener noreferrer" className="text-accent underline">Source</a>}
      </p>
      <div className="prose mt-8"><Body /></div>
    </article>
  );
}
