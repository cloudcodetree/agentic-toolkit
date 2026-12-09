---
name: set-up-cross-platform-app
description: Copy a cross-platform monorepo skeleton into a project (mobile, desktop and web apps over shared core, host, services, UI and i18n libraries, an environments table, packaging templates and the boundary settings), then prove it with the plugin's checks. Use when starting an app for iPhone, Android, Mac, Windows, Linux and the web from one codebase.
---

# Set up a cross-platform app

## When to use

- A new app must ship to phones, desktops and the web from one codebase.
- An existing repository wants the shared-core, thin-shell layout and the checks that hold it.

Not for choosing the stack: ask the `cross-platform-architect` agent first when the UI framework or native shells are undecided.

## Inputs

- The project folder. An empty folder is the simple case.
- The app's environments: an id, a display name and a link scheme for dev, beta and prod.
- The stack decision, or permission to leave the framework slots open.

## Steps

1. Preview the copy. From this skill's folder run `node scripts/copy-template.mjs <project> --dry-run`. Each line says `write` or `exists`.
2. If any line says `exists`, show the list and ask: skip those files, or run with `--beside` to write `<file>.template` next to each for a person to merge. Never overwrite.
3. Copy: `node scripts/copy-template.mjs <project>` (add `--beside` if chosen). It renames `dot-claude` to `.claude` and `dot-gitignore` to `.gitignore`.
4. Fill `config/environments.json`: one entry per environment with its own `appId` (reverse domain, no hyphens), `name`, `scheme` and `hosts`. Ids, names and schemes must all differ, so every environment installs beside the others. Follow `set-up-app-environments` for the rest.
5. Trim `.claude/engineering-cross-platform-app.json` to what the project has: drop an app from `apps` that will not exist, add a library to `libs` and a rule to `boundaries` as layers appear.
6. Wire the chosen framework, one app at a time:
   - point the bundler's `@platform/*` alias at that app's `host/` (`config/platform-alias.cjs` has Metro and Vite helpers);
   - keep the app's tsconfig `paths` in step with the alias;
   - replace the in-memory placeholder in each `host/storage.ts` with the shell's storage.
7. Record each choice the skeleton left open in `ARCHITECTURE.md`, under "Choices this skeleton leaves to the project".
8. Run the checks from the project root:
   ```
   xplat-structure
   xplat-env table
   xplat-i18n extract --check && xplat-i18n check && xplat-i18n literals --strict
   ```
9. Add `npm run check` to the project's CI so every push runs them.

## Output

```
Copied: <n> files (<m> left as they were, <k> written beside)
Environments: <env> <appId> <scheme>, one line each
Open choices: <UI framework, shells, bundlers still to wire>
Checks: structure PASS | env PASS | i18n PASS
Next: <one concrete step>
```

## Checks

- `xplat-structure` prints PASS for layout, boundaries and twins.
- `xplat-env table` lists every environment with a distinct id and scheme.
- No file that existed before the copy changed: `git diff` shows additions only.
- Breaking a rule on purpose fails: an `@platform/` import added to `libs/ui` makes `xplat-structure boundaries` exit 1.
