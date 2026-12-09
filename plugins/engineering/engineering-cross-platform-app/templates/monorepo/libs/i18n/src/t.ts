// A small translation runtime. The key is the English itself, so code reads as what the screen
// shows and an untranslated key answers in English. A counted line is stored under its `other`
// form with every plural form the language needs. A person's corrections (overrides) win.
//   t('Agree and continue')
//   t('Playing {{title}}', { title })          each {{name}} filled once; a value holding {{x}} stays
//   tn(count, '{{count}} note', '{{count}} notes')
// Rules: one whole sentence per key, never joined fragments; a literal key, so `xplat-i18n extract`
// sees it; never call t() when a module loads, because the language is chosen later.

export type Forms = Partial<Record<'zero' | 'one' | 'two' | 'few' | 'many' | 'other', string>>;
export type Entry = string | Forms;
type Values = Record<string, string | number>;

const dictionaries = new Map<string, Map<string, Entry>>();
const overrides = new Map<string, Record<string, string>>();
let language = 'en';

export function registerDictionary(tag: string, entries: Record<string, Entry>): void {
  const table = dictionaries.get(tag) ?? new Map<string, Entry>();
  for (const [key, entry] of Object.entries(entries)) table.set(key, entry);
  dictionaries.set(tag, table);
}

export function registerOverrides(tag: string, entries: Record<string, string>): void {
  overrides.set(tag, { ...overrides.get(tag), ...entries });
}

export function setLanguage(tag: string): void {
  language = tag;
}

export function getLanguage(): string {
  return language;
}

const fill = (text: string, values: Values): string =>
  text.replace(/\{\{(\w+)\}\}/g, (mark, name: string) => (name in values ? String(values[name]) : mark));

/** The plural category for a count. Some phone JavaScript engines ship without Intl.PluralRules:
 *  there the fallback is one/other, which is wrong for Polish, Russian, Arabic and others, so ship
 *  CLDR rules for each such language before adding it. */
export function pluralCategory(tag: string, count: number): keyof Forms {
  if (typeof Intl !== 'undefined' && typeof Intl.PluralRules === 'function') {
    return new Intl.PluralRules(tag).select(count) as keyof Forms;
  }
  return count === 1 ? 'one' : 'other';
}

export function formatNumber(value: number): string {
  return typeof Intl !== 'undefined' && Intl.NumberFormat ? new Intl.NumberFormat(language).format(value) : String(value);
}

export function t(key: string, values: Values = {}): string {
  const entry = overrides.get(language)?.[key] ?? dictionaries.get(language)?.get(key);
  return fill(typeof entry === 'string' ? entry : key, values);
}

export function tn(count: number, one: string, other: string, values: Values = {}): string {
  const category = pluralCategory(language, count);
  const entry = dictionaries.get(language)?.get(other);
  const forms: Forms = typeof entry === 'object' ? entry : { one, other };
  const text = forms[category] ?? forms.other ?? other;
  return fill(text, { ...values, count: formatNumber(count) });
}
