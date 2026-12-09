---
name: manage-translations
description: Keep a one-codebase app in many languages, with English keys written once in code, extracted to locale files, translated in the session under strict rules (placeholders, plural forms, kept names, length budgets) and checked before release. Covers adding a language, iOS permission prompts and store listings. Use when adding UI text, a language, or before a release.
---

# Manage translations

## When to use

- New or changed words in shared UI or services.
- A language to add, or lines missing before a release.
- Moving hard-coded English into `t()` calls.

## Inputs

- The settings file's `i18n` block: `locales`, `source`, `roots` (folder and namespace), `keep` (names never translated), `budgets` (a JSON file of key to character limit), `allow` (patterns the literal guard ignores).
- The shipped languages: the folders under `locales`.

## Steps

1. Write lines the extractor and translators can use:
   - the key is the whole English sentence: `t('Agree and continue')`; never join fragments, word order differs;
   - a count is `tn(count, '{{count}} file', '{{count}} files')`; a value is `t('Playing {{title}}', { title })`;
   - the key is a literal, never a variable; a sentence that differs by device is two keys picked at the call site;
   - never call `t()` when a module loads: the language is chosen later and the line stays English.
2. Run `xplat-i18n extract`. It writes the English files from the code and drops keys the code no longer asks for from every language.
3. Run `xplat-i18n check --complete` to list what each language lacks.
4. Translate the missing lines in this session, one language and namespace at a time, into `<locales>/<tag>/<namespace>.json`:
   - keep every `{{placeholder}}` exactly; a counted line needs every plural form the language uses (`new Intl.PluralRules(tag).resolvedOptions().pluralCategories`: Polish needs one, few, many, other);
   - keep each `keep` name as written; stay within each budget; add no markup;
   - translate whole sentences; a word may stay the same, a sentence of three words or more never does;
   - never translate user content: names people gave their files and records stay as they are.
5. Translate each new line back into English and compare the meaning. List any drift for a person rather than guess.
6. Never write `overrides.json`. It holds a person's corrections and wins over the files.
7. Run `xplat-i18n check` until it passes. Treat its `flag:` lines (same as English, much longer than English) as questions for a reader of the language.
8. While moving hard-coded text, run `xplat-i18n literals --list` to see what is left; once done, run it with `--strict` in CI. Mark a value that only looks like words (a stored setting, a file name) with `// i18n-ignore`.

To add a language: create `<locales>/<tag>/` with an empty `overrides.json`, check the runtime's plural rules cover it (some phone JavaScript engines ship without `Intl.PluralRules`: ship CLDR rules for that language first), then translate as above.

iOS shows permission prompts from per-language Info.plist strings before any app code runs. Translate each `NS...UsageDescription` with the app's lines and generate one strings file per language (Expo: the `locales` map in the app config). Store listings follow the same rules plus each store's character limits per field: a field over its limit is translated again shorter, never cut.

## Output

```
Extracted: <n> keys in <m> namespaces
Translated: <tag> <count> lines, one line per language
Drift for a person: <key: what changed>, or none
Checks: extract --check PASS | check --complete PASS | literals <count>
```

## Checks

- `xplat-i18n extract --check` and `xplat-i18n check --complete` pass.
- Switch the app to one translated language and to Polish or another many-form language; counts read right.
- On Android a per-app language set in system settings applies at the next launch; a pick inside the app applies at once.
- Machine translations stay marked unreviewed until a reader of the language has gone through them.
