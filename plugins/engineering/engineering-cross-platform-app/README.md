# engineering-cross-platform-app

Build one app for iPhone, Android, Mac, Windows, Linux and the web from one codebase, and ship it to the stores. The plugin brings the monorepo shape (thin platform shells over a shared core, services, UI and translations), the boundary checks that keep that shape honest, a release skill per target with its signing and store prerequisites, and command-line checks a build must pass before upload: Android 16 KB alignment, the permission allowlist, the App Bundle held to the checked APK, translation files, environment identity, export scans and macOS and Linux package rules.

```
claude plugin install engineering-cross-platform-app@agentic-toolkit
```

## Pieces

| Piece | Kind | Use |
|---|---|---|
| `cross-platform-architect` | agent | Choose the stack from what must be native; review a monorepo against the layer rules |
| `release-readiness-reviewer` | agent | Run one target's store checks on one artifact and return findings with a verdict |
| `set-up-cross-platform-app` | skill | Copy the monorepo skeleton into a project, never overwriting, and prove it with the checks |
| `add-host-capability` | skill | Add a platform service as a host contract and a same-named host file in every app |
| `set-up-app-environments` | skill | Dev, beta and prod side by side: ids, schemes, public settings, stale native projects |
| `manage-translations` | skill | Keys written once in English, extracted, translated in the session under strict rules, checked |
| `release-android` | skill | Play: versionCode, fresh JavaScript, APK and bundle in one run, the gates, signing |
| `release-ios` | skill | TestFlight and App Store: profiles, entitlements kept through export, `.ipa` checks, upload |
| `release-macos` | skill | Notarized Developer ID package and Mac App Store build, with a keychain that never prompts |
| `release-windows` | skill | Per-user installer, link scheme, CI install and uninstall report |
| `release-linux` | skill | Stripped archive, per-user install scripts, menu entry, CI install check |
| `release-web` | skill | One export per environment, scanned, and safe for tabs left open across a deploy |
| `xplat-structure` | bin | Workspaces, host folders, environments table; import boundaries; host twins with equal exports |
| `xplat-env` | bin | Validate the environments table, pick a build's environment, check an artifact's embedded identity, detect a stale generated project |
| `xplat-android-check` | bin | `align` (16 KB pages, zip offsets), `permissions` (allowlist, privacy page), `bundle-match` (AAB equals APK) |
| `xplat-i18n` | bin | `check` locale files, `extract` keys from `t()` and `tn()`, `literals` finds text that skips `t()` |
| `xplat-release-ready` | bin | Nothing uncommitted ships, HEAD is on the release ref, versions agree, build number |
| `xplat-bundle-scan` | bin | An export holds no other environment's hosts or scheme, no secrets, no remote scripts, no home path |
| `xplat-package` | bin | `fill` packaging templates per environment; check a `linux` package folder or a `mac` app bundle, `--store` for the Mac App Store |
| `templates/monorepo` | template | `apps/{mobile,desktop,web}`, `libs/{core,host,services,ui,i18n}`, `config/` (environments, public settings, platform alias, Android allowlist), `packaging/` (Linux scripts, Windows installer, Mac store entitlements), settings file, `ARCHITECTURE.md` |

The scripts need Node 20 or later and nothing else. Reading permissions straight from an APK or a binary `AndroidManifest.xml` needs `aapt2` (set `ANDROID_HOME`), and from an App Bundle needs `bundletool` on the PATH; the merged text `AndroidManifest.xml` works without either. The check fails, never passes, when it cannot read a manifest. Reading a binary plist or a signed app's entitlements uses macOS's `plutil` and `codesign` when present.

## What a project gets on day one

Run the `set-up-cross-platform-app` skill in an empty folder. The copied skeleton passes `xplat-structure`, `xplat-env table` and the three `xplat-i18n` checks as it stands, and `npm run check` runs them all. The UI framework, native shells, bundlers and real host implementations are the project's choice; `ARCHITECTURE.md` in the skeleton lists them.

## Setup

Every script reads `.claude/engineering-cross-platform-app.json` from the project root, and falls back to defaults that match the template. Keys:

| Key | Default | Meaning |
|---|---|---|
| `apps`, `hostDir`, `libs` | `apps/mobile`, `apps/desktop`, `apps/web`; `host`; the five `libs/` | What the layout check expects |
| `sourceExtensions`, `skipDirs` | `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`; `node_modules`, `dist`, `build`, `tests`, `__tests__` | Which files the boundary and i18n checks read, and which folders they skip |
| `boundaries` | libs never reach into apps; core imports no platform or UI framework; UI imports no `@platform/` and never checks the platform's name | Rules: `files`, `forbidImports`, `allowImports`, `forbidPaths`, `forbidText`, `why`. Mark one exception line with `xplat-ignore` |
| `environments` | `config/environments.json` | The environments table |
| `i18n` | `libs/i18n/locales`, source `en`, roots under `libs/ui/src`, `libs/services/src`, `apps` | `locales`, `source`, `roots`, `keep`, `budgets`, `allow`, `lengthFlag` |
| `android` | `config/android-permissions.allow`, page size 16384, no privacy page | `permissionsAllow`, `pageSize`, `privacyPage` |
| `generated` | none | Generated native project folder to its input files, for `xplat-env stale` |
| `bundleScan` | no extra patterns | `forbid` (`label`, `pattern`), `secretPrefixes` |
| `release` | `origin/main`, ignores `docs/`, `.claude/`, `.github/`, root `package.json` version | `ref`, `shipIgnore`, `versionFiles` (`file`, `path`), `buildNumberOffset` |

Signing keys, keystores, profiles and API keys stay outside the repository. The skills say where each one goes.

If the `engineering-android-device` plugin is installed, `release-android` hands device installs and checks to its `run-device-loop` skill; otherwise it gives the rules inline.

Test the plugin with `node --test plugins/engineering/engineering-cross-platform-app/tests/`.
