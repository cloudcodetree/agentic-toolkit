// The layer between the screens and the platform. It may import `@platform/<name>`, which each
// app's bundler and tsconfig resolve to that app's own host/<name>.ts.
import { canRead, SAVE_VERSION, sortNotes, type Note } from '@shared/core';
import { t } from '@shared/i18n';
import { readText, writeText } from '@platform/storage';

const KEY = 'notes';

export interface LoadResult {
  notes: Note[];
  /** Set when the save came from a newer build: the session is read-only and says why. */
  readOnly: string | null;
}

export async function loadNotes(): Promise<LoadResult> {
  const text = await readText(KEY);
  if (!text) return { notes: [], readOnly: null };
  const saved = JSON.parse(text) as { version: number; notes: Note[] };
  if (!canRead(saved.version)) return { notes: [], readOnly: t('This library was saved by a newer version. Update the app to open it.') };
  return { notes: sortNotes(saved.notes), readOnly: null };
}

export async function saveNotes(notes: Note[]): Promise<void> {
  await writeText(KEY, JSON.stringify({ version: SAVE_VERSION, notes }));
}
