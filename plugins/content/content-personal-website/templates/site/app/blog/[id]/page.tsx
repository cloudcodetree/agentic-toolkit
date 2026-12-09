import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import Markdown from '../../components/Markdown';
import { TagList } from '../../components/PostList';
import { config, formatDate, post, postBody, posts, relatedTo } from '../../lib/content';

type Props = { params: Promise<{ id: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => posts().map((p) => ({ id: p.id }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = post((await params).id);
  if (!p) return {};
  return {
    title: p.title,
    description: p.excerpt,
    authors: [{ name: p.author || config.author }],
    alternates: { canonical: `/blog/${p.id}/` },
    openGraph: { type: 'article', title: p.title, description: p.excerpt, publishedTime: p.date, images: p.image ? [p.image] : undefined },
  };
}

export default async function PostPage({ params }: Props) {
  const p = post((await params).id);
  if (!p) notFound();
  // Drop a leading H1 that repeats the title; the page already shows it.
  const body = postBody(p.id).replace(/^\s*#\s+(.+)\n/, (line, heading: string) => (heading.trim() === p.title ? '' : line));
  const related = relatedTo(p.id);
  return (
    <article>
      <p className="text-sm text-muted">
        <time dateTime={p.date}>{formatDate(p.date)}</time>
        {p.readTime ? ` · ${p.readTime} min read` : ''}
      </p>
      <h1 className="mt-2 text-4xl font-bold tracking-tight">{p.title}</h1>
      <TagList tags={p.tags} />
      {p.image && <img src={p.image} alt="" className="mt-8 w-full rounded-card" />}
      <div className="mt-8"><Markdown>{body}</Markdown></div>
      {related.length > 0 && (
        <aside className="mt-14 border-t border-line pt-6" aria-labelledby="related">
          <h2 id="related" className="text-lg font-semibold">Related</h2>
          <ul className="mt-3 space-y-2">
            {related.map((r) => <li key={r.id}><Link href={`/blog/${r.id}/`} className="hover:text-accent">{r.title}</Link></li>)}
          </ul>
        </aside>
      )}
    </article>
  );
}
