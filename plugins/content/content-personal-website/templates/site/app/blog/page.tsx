import type { Metadata } from 'next';
import Link from 'next/link';
import PostList from '../components/PostList';
import SearchBox from '../components/SearchBox';
import { posts, topics } from '../lib/content';

export const metadata: Metadata = {
  title: 'Blog',
  alternates: { canonical: '/blog/', types: { 'application/rss+xml': '/blog/feed.xml' } },
};

export default function Blog() {
  return (
    <>
      <h1 className="mb-8 text-3xl font-bold">Blog</h1>
      <SearchBox />
      <nav aria-label="Topics" className="mb-10 flex flex-wrap gap-3 text-sm">
        {topics().map((t) => (
          <Link key={t.slug} href={`/blog/topic/${t.slug}/`} className="text-muted hover:text-ink">{t.tag} ({t.count})</Link>
        ))}
      </nav>
      <PostList posts={posts()} />
    </>
  );
}
