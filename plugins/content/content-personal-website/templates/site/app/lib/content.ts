// Typed access to content for server components. The logic lives in
// scripts/lib/site.mjs so the pages, feeds, sitemap and search agree.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import * as site from '../../scripts/lib/site.mjs';

export interface SiteConfig {
  name: string;
  description: string;
  origin: string;
  author: string;
  language: string;
  sections: string[];
  tags: { hidden: string[] };
}

export interface Post {
  id: string;
  title: string;
  excerpt: string;
  date: string;
  tags: string[];
  readTime?: number;
  author?: string;
  image?: string;
}

export interface Tutorial {
  slug: string;
  series: string;
  part: number;
  total: number;
  title: string;
  excerpt: string;
  date: string;
  tags: string[];
  readTime?: number;
  type?: 'verified' | 'anchored';
}

export interface Project {
  slug: string;
  title: string;
  summary: string;
  tech?: string[];
  url?: string;
  repoUrl?: string;
  featured?: boolean;
}

const root = site.projectRoot();

export const config = site.loadConfig(root) as SiteConfig;
export const sectionOn = (name: string) => config.sections.includes(name);
export const preview = process.env.NEXT_PUBLIC_SITE_PREVIEW === '1';

export const posts = (): Post[] => (sectionOn('blog') ? (site.readPosts(root) as Post[]) : []);
export const post = (id: string): Post | undefined => posts().find((p) => p.id === id);
export const postBody = (id: string): string => site.readPostBody(id, root) as string;

export const topics = (): { tag: string; slug: string; count: number }[] => site.topicTags(posts(), config.tags.hidden);
export const slugForTag = (tag: string): string => site.slugForTag(tag);

export function relatedTo(id: string): Post[] {
  const file = path.join(root, 'public', 'related.json');
  if (!existsSync(file)) return [];
  const ids: string[] = JSON.parse(readFileSync(file, 'utf8'))[id] || [];
  return ids.map(post).filter((p): p is Post => Boolean(p));
}

export const tutorials = (): Tutorial[] => (sectionOn('tutorials') ? (site.visibleTutorials(root) as Tutorial[]) : []);
export const tutorialTitle = (t: Tutorial): string => site.tutorialFullTitle(t);

export const projects = (): Project[] => (sectionOn('projects') ? (site.visibleProjects(root) as Project[]) : []);
export const projectHasPage = (slug: string): boolean => site.projectHasPage(slug, root);

export function page(name: 'about' | 'resume'): string {
  const file = path.join(root, 'content', `${name}.md`);
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

export const formatDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString(config.language, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
