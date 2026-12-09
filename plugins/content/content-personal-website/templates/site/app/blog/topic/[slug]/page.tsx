import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import PostList from '../../../components/PostList';
import { posts, topics } from '../../../lib/content';

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => topics().map((t) => ({ slug: t.slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const topic = topics().find((t) => t.slug === slug);
  if (!topic) return {};
  return {
    title: `${topic.tag} posts`,
    alternates: { canonical: `/blog/topic/${slug}/`, types: { 'application/rss+xml': `/blog/topic/${slug}/feed.xml` } },
  };
}

export default async function TopicPage({ params }: Props) {
  const { slug } = await params;
  const topic = topics().find((t) => t.slug === slug);
  if (!topic) notFound();
  return (
    <>
      <h1 className="mb-8 text-3xl font-bold">{topic.tag} posts</h1>
      <PostList posts={posts().filter((p) => p.tags.includes(topic.tag))} />
    </>
  );
}
