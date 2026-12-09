// Screens and their parts, one tree for every app. The UI framework is the project's choice; this
// file shows only the rules: words go through t(), platform facts come from the host's
// capabilities, and nothing here imports an app or a platform module.
import type { Capabilities } from '@shared/host';
import { t, tn } from '@shared/i18n';

export interface EmptyState {
  title: string;
  hint: string;
}

export function emptyState(capabilities: Capabilities): EmptyState {
  return {
    title: t('No notes yet'),
    hint: capabilities.touch ? t('Tap the plus button to write your first note.') : t('Click New note to write your first note.'),
  };
}

export function countLabel(count: number): string {
  return tn(count, '{{count}} note', '{{count}} notes');
}
