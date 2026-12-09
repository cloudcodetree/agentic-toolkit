import type { Metadata } from 'next';
import Markdown from '../components/Markdown';
import { page } from '../lib/content';

export const metadata: Metadata = { title: 'About', alternates: { canonical: '/about/' } };

export default function About() {
  return <Markdown>{page('about')}</Markdown>;
}
