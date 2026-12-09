---
name: release-web
description: Build and check the web release of a one-codebase app, one export per environment, scanned for other environments' hosts and schemes, secret-shaped values, remote scripts, builder paths and project-forbidden patterns, with the rules that keep an open tab from overwriting newer saved data. Use when deploying the web app or a web export a desktop shell wraps.
---

# Release for the web

## When to use

- Deploying the browser app for an environment.
- Producing the web export a desktop shell or a hybrid mobile shell embeds.

## Inputs

- The environment (`xplat-env pick --env <name> --default prod`).
- The export folder the bundler writes.
- Patterns this build must not carry (a paid feature's endpoint in a free build, a debug panel), under `bundleScan.forbid` in the settings file.

## Steps

1. `xplat-release-ready`.
2. Build the export for one environment. The environment is fixed at build time: a build never switches backends at run time.
3. Run any native engine build the export embeds (WebAssembly, workers) first, from the same commit; do not commit its outputs.
4. Scan: `xplat-bundle-scan <export> --env <env>`. It fails on another environment's hosts or link scheme, a script loaded from the network, the builder's home folder (source maps carry it), a private key, a secret-prefixed value, a token that is not a public role, and each forbidden pattern.
5. `xplat-i18n check --complete`.
6. Deploy to the environment's own host. Keep pages in unreviewed languages out of search indexes until a reader has gone through them.
7. Open the deployed app in a fresh profile and in a tab left open from the last deploy. The old tab must turn read-only, not write over what the new build saved.

## Output

```
Environment: <env>, host <host>
Export: <folder>, <size>, commit <sha>
Checks: bundle-scan PASS | i18n PASS
Deployed: <url>; old-tab check: read-only as expected
```

## Checks

- Every save carries its format version. Before each write the app reads the stored version: a newer one, or text another tab wrote since this tab last read, turns the session read-only with a banner that says why.
- The window an external sign-in returns to renders one line and never mounts the app, which would read and rewrite the user's data.
- A desktop or hybrid shell's export passes the same scan, with `--env` set to the shell's environment.
