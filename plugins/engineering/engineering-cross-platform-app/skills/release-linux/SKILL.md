---
name: release-linux
description: Build and package a Linux desktop build of a one-codebase app as a stripped archive with per-user install and uninstall scripts, a menu entry that opens the sign-in link scheme, and checks for debug sections, home paths and size, proved by an install in a fresh home under a virtual display. Use when preparing a Linux download.
---

# Release for Linux

## When to use

- A Linux archive from a desktop build, for testers or a download page.

## Inputs

- The native build output for the environment (x86_64 from a CI runner; a local container builds the host's architecture).
- `packaging/linux/install.sh.in` and `uninstall.sh.in` from the template.

## Steps

1. `xplat-release-ready`.
2. Build in a container from a current LTS image: mount the checkout read-only, keep the build folder in a volume, run the tests as an ordinary user. Name the build's packages in the image file with what each is for.
3. Strip the binaries (`strip --strip-debug`). A release-with-debug-info build can be forty times larger than the stripped one.
4. Lay out the package folder: `app/` with the executable named `xplat-env get <env> file`, then fill both scripts:
   ```
   xplat-package fill packaging/linux/install.sh.in --env <env> --version <x.y.z> --out pkg/install.sh
   xplat-package fill packaging/linux/uninstall.sh.in --env <env> --version <x.y.z> --out pkg/uninstall.sh
   ```
5. Check the folder: `xplat-package linux pkg --scheme <scheme> --max-mib <the host's limit>`. It fails on debug sections, the builder's home path in a binary, an unfilled mark, a missing script or the size cap.
6. Archive as `<File>-<version>-<commit>-x86_64.tar.gz` and write `<archive>.json` beside it: environment, version, commit, sha256.
7. Prove it on a runner: unpack into a fresh `HOME`, run `./install.sh`, start the app under Xvfb and see its first screen, open `<scheme>://test` with `gio open` and see the app receive it, run `./uninstall.sh` and see everything gone but the saved data.

## Output

```
<File>-<version>-<commit>-x86_64.tar.gz, <size>, sha256 <first 12>
Checks: package PASS | install PASS | launch PASS | scheme PASS | uninstall PASS
```

## Checks

- No root needed: the app lands in `~/.local/opt`, the menu entry in `$XDG_DATA_HOME/applications`.
- Paths with non-ASCII characters (a user's name, a library folder) open and save.
- A webview's own sandbox may need privileges a container lacks: turn it off inside the test container only, never in the shipped app.
- Audio and other system services are reached through what the desktop runs (PulseAudio or PipeWire); test with a null sink when there is no device.
