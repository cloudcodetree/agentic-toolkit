import type { Metadata } from 'next';
import Markdown from '../components/Markdown';
import { page } from '../lib/content';

export const metadata: Metadata = { title: 'Resume', alternates: { canonical: '/resume/' } };

// Keep contact details you do not want harvested out of content/resume.md.
export default function Resume() {
  return <Markdown>{page('resume')}</Markdown>;
}
