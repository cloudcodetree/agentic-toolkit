import Link from 'next/link';
import { formatDate, slugForTag, type Post } from '../lib/content';

export default function PostList({ posts }: { posts: Post[] }) {
  return (
    <ul className="space-y-8">
      {posts.map((p) => (
        <li key={p.id}>
          <article>
            <p className="text-sm text-muted">
              <time dateTime={p.date}>{formatDate(p.date)}</time>
              {p.readTime ? ` · ${p.readTime} min read` : ''}
            </p>
            <h3 className="mt-1 text-xl font-semibold">
              <Link href={`/blog/${p.id}/`} className="hover:text-accent">{p.title}</Link>
            </h3>
            <p className="mt-2 text-muted">{p.excerpt}</p>
            <TagList tags={p.tags} />
          </article>
        </li>
      ))}
    </ul>
  );
}

export function TagList({ tags }: { tags: string[] }) {
  if (!tags.length) return null;
  return (
    <ul className="mt-3 flex flex-wrap gap-2 text-sm" aria-label="Topics">
      {tags.map((t) => (
        <li key={t}>
          <Link href={`/blog/topic/${slugForTag(t)}/`} className="rounded-card border border-line px-2 py-0.5 text-muted hover:text-ink">{t}</Link>
        </li>
      ))}
    </ul>
  );
}
