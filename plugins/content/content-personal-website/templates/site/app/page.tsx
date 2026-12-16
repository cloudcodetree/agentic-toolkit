import type { Metadata } from 'next';
import Link from 'next/link';
import PostList from './components/PostList';
import SearchBox from './components/SearchBox';
import { config, posts, projectHasPage, projects, sectionOn, tutorials, tutorialTitle } from './lib/content';

export const metadata: Metadata = { alternates: { canonical: '/' } };

export default function Home() {
  const latest = posts().slice(0, 3);
  const featured = projects().filter((p) => p.featured).slice(0, 3);
  const lessons = tutorials().slice(0, 3);
  return (
    <>
      <section className="mb-14">
        <h1 className="text-4xl font-bold tracking-tight">{config.name}</h1>
        {config.description && <p className="mt-4 max-w-measure text-lg text-muted">{config.description}</p>}
        <p className="mt-6"><Link href="/about/" className="text-accent underline">About me</Link></p>
      </section>

      <SearchBox />

      {sectionOn('blog') && latest.length > 0 && (
        <section className="mb-14" aria-labelledby="latest">
          <h2 id="latest" className="mb-6 text-2xl font-semibold">Latest writing</h2>
          <PostList posts={latest} headingLevel="h3" />
          <p className="mt-6"><Link href="/blog/" className="text-accent underline">All posts</Link></p>
        </section>
      )}

      {sectionOn('projects') && featured.length > 0 && (
        <section className="mb-14" aria-labelledby="projects">
          <h2 id="projects" className="mb-6 text-2xl font-semibold">Selected projects</h2>
          <ul className="grid gap-4 sm:grid-cols-2">
            {featured.map((p) => (
              <li key={p.slug} className="rounded-card border border-line bg-surface p-5">
                <Link href={projectHasPage(p.slug) ? `/projects/${p.slug}/` : '/projects/'} className="font-semibold hover:text-accent">{p.title}</Link>
                <p className="mt-2 text-sm text-muted">{p.summary}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {sectionOn('tutorials') && lessons.length > 0 && (
        <section aria-labelledby="tutorials">
          <h2 id="tutorials" className="mb-6 text-2xl font-semibold">Tutorials</h2>
          <ul className="space-y-3">
            {lessons.map((t) => (
              <li key={t.slug}><Link href={`/tutorials/${t.slug}/`} className="hover:text-accent">{tutorialTitle(t)}</Link></li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
