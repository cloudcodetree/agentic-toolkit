// Behaviour as plain functions over plain data: no platform, no UI framework, no storage. Every
// rule the apps share lives here, with tests that run in Node on any machine.

export interface Note {
  id: string;
  title: string;
  updatedAt: number;
}

/** The notes, newest first; a tie keeps the title order so the list never jumps. */
export function sortNotes(notes: readonly Note[]): Note[] {
  return [...notes].sort((a, b) => b.updatedAt - a.updatedAt || a.title.localeCompare(b.title));
}

/** A saved document carries its format version, so a newer save is kept, never overwritten. */
export const SAVE_VERSION = 1;

export function canRead(savedVersion: number): boolean {
  return Number.isInteger(savedVersion) && savedVersion >= 1 && savedVersion <= SAVE_VERSION;
}
