# Architecture

One codebase, one UI tree, thin platform shells. Every app (mobile, desktop, web) is a shell that
composes a host and hands it to the shared code. The shared code never asks which platform it runs
on.

```
apps/
  mobile/    the phone and tablet shell: native config, host/, src/
  desktop/   the Mac, Windows and Linux shell: host/, src/, packaging inputs
  web/       the browser shell: host/, src/
libs/
  core/      behaviour as plain functions over plain data, tested in Node
  host/      the contracts each app's host implements (Capabilities, Storage, Host)
  services/  what the screens call; may import @platform/<name>
  ui/        screens and parts, one tree for every app
  i18n/      t() and tn(), and the locale files keyed by their English
config/
  environments.json        dev, beta and prod: app id, name, link scheme, hosts
  public-settings.cjs      the only reader of .env an app build may embed from
  platform-alias.cjs       @platform/<name> to the building app's host/<name>.ts
  android-permissions.allow  every permission a release Android build may request
packaging/                 Linux install scripts, the Windows installer, macOS entitlements
```

## The rules, and the check that holds each

| Rule | Held by |
|---|---|
| A platform difference is a file of the same name in every app's `host/`, with the same exports | `xplat-structure twins` |
| `libs/` never reaches into `apps/`; `libs/core` imports no platform and no UI framework | `xplat-structure boundaries` |
| A screen asks a capability flag, never the platform's name | `xplat-structure boundaries` (forbidden text in `libs/ui`) |
| Each environment installs beside the others: its own id, name, link scheme and data | `xplat-env table` |
| Words reach the screen through `t()`, one whole sentence per key | `xplat-i18n literals --strict` |
| The English files are what the code asks for; every language agrees with them | `xplat-i18n extract --check`, `xplat-i18n check` |
| A save carries its format version; a newer save is kept, never overwritten | `canRead` in `libs/core` and its tests |

`npm run check` runs them all. The settings live in `.claude/engineering-cross-platform-app.json`.

## Choices this skeleton leaves to the project

- The UI framework and the native shells. React Native with a web renderer shares the most code
  across phone, desktop and web; a webview shell around a web build is simpler where native
  device access is light; a fully native UI per platform shares only `libs/core`.
- The bundler for each app. Point its `@platform/*` alias at that app's `host/` folder
  (`config/platform-alias.cjs` has Metro and Vite helpers) and keep each app's tsconfig `paths` in step.
- The test runner, the linter and the package manager.
- Real host implementations: `apps/*/host/storage.ts` holds an in-memory placeholder until the
  shell's own storage replaces it.
- The environments' ids, names, schemes and hosts in `config/environments.json`.

Shared libraries type-check through each app's tsconfig, which supplies `@platform/*`.
