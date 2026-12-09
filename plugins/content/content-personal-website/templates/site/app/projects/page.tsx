import type { Metadata } from 'next';
import Link from 'next/link';
import { projectHasPage, projects } from '../lib/content';

export const metadata: Metadata = { title: 'Projects', alternates: { canonical: '/projects/' } };

export default function Projects() {
  return (
    <>
      <h1 className="mb-8 text-3xl font-bold">Projects</h1>
      <ul className="grid gap-5 sm:grid-cols-2">
        {projects().map((p) => (
          <li key={p.slug} className="rounded-card border border-line bg-surface p-5">
            <h2 className="text-lg font-semibold">
              {projectHasPage(p.slug) ? <Link href={`/projects/${p.slug}/`} className="hover:text-accent">{p.title}</Link> : p.title}
            </h2>
            <p className="mt-2 text-sm text-muted">{p.summary}</p>
            {p.tech && p.tech.length > 0 && <p className="mt-3 text-xs text-muted">{p.tech.join(' · ')}</p>}
            <p className="mt-3 flex gap-4 text-sm">
              {p.url && <a href={p.url} rel="noopener noreferrer" className="text-accent underline">Visit</a>}
              {p.repoUrl && <a href={p.repoUrl} rel="noopener noreferrer" className="text-accent underline">Source</a>}
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}
