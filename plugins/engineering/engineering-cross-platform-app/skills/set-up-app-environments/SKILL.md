---
name: set-up-app-environments
description: Give a one-codebase app its dev, beta and prod environments so each installs beside the others with its own id, name, link scheme, icon and saved data, embeds only public settings of the right shape, and regenerates its native projects when their inputs change. Use when adding environments, a new public setting, or a build that picked the wrong environment.
---

# Set up app environments

## When to use

- A new app needs dev, beta and prod builds on the same phone or computer.
- A build installed over the real app, signed in to the wrong backend, or carried a stale native config.
- A new key or URL must reach the app build.

## Inputs

- `config/environments.json` (the template writes one) and the settings file's `environments` path.
- The backend values for each environment, kept outside the repository or in an ignored `.env`.

## Steps

1. Fill one entry per environment: `appId`, `name`, `scheme`, `iconBackground` (a solid colour outside prod, so the icons tell apart), and `hosts`. Run `xplat-env table` until it passes.
   Render every icon from one source mark by script. Android's adaptive icon is cropped to a circle (66 dp of the 108 dp layer): check the mark's farthest point from the centre, not its bounding box, and refuse to write when it falls outside. A square preview never shows the crop.
2. Derive every identity from the table, never by hand: the mobile id, the desktop id (`xplat-env get <env> desktopId`), the data folder, the sign-in redirect (`<scheme>://`), the package file name (`xplat-env get <env> file`).
3. Choose the environment once per build, in one place. Day-to-day builds take the variable with dev as the default. A release script takes `--env`, else the variable, else prod: `env=$(xplat-env pick --env "$flag" --default prod)`. An unknown name stops the build.
4. Have the build embed its environment (Expo: `extra.environment`), and check every artifact: `xplat-env artifact <apk|aab|json> --env <env>`.
5. Public settings go through `config/public-settings.cjs` only: a name on its list and a value of its shape, or the build stops. Add each new public name there with a shape test. Secrets never get a name on the list.
6. When a provider binds tokens to a client key, give each environment its own key from the first release (`PUBLIC_..._PROD` over the shared one). Moving users to a new key later signs every one of them out.
7. List the inputs of each generated native project under `generated` in the settings file: the app config, the package list (native modules run their config plugins at generation), the environments table, your config plugins, the icon and splash images, and any private overlay config. Before each native build:
   ```
   if xplat-env stale apps/mobile/android --env "$env"; then <regenerate it>; fi
   xplat-env stamp apps/mobile/android --env "$env"
   ```
8. Keep prod and beta installs to their pipelines (store tracks, TestFlight, notarized packages). A laptop installs dev, or a local variant with its own id beside the store's beta.
9. Leave over-the-air script updates off unless the native fingerprint covers every native input (vendored libraries and compiled shared code included) and the branch. A script update over a different native build can break it.

## Output

```
Environments: <env> <appId> "<name>" <scheme>:// , one line each (xplat-env table)
Selection: <variable>, default <env>; releases default to prod
Public settings: <names>, each with a shape
Generated projects: <dir> inputs <list>
```

## Checks

- `xplat-env table` passes and every id, name and scheme differs.
- A dev build and the prod app run side by side on one device with separate saved data.
- `xplat-env artifact` passes on each artifact before it is installed or uploaded.
- Changing an icon makes `xplat-env stale` exit 0 for the generated project.
