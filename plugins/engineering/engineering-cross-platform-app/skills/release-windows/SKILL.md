---
name: release-windows
description: Package a Windows desktop build of a one-codebase app as a per-user installer that needs no administrator, registers its sign-in link scheme, removes only what it installed, and is proved on a CI runner by a silent install, launch and uninstall report. Use when preparing a Windows installer for testers or users.
---

# Release for Windows

## When to use

- A Windows installer from a desktop build, for testers or a download page.

## Inputs

- The native build output for the environment, from a Windows runner or a cross build.
- The app's pages or assets, when the shell wraps a web export; the export decides the environment and the binaries must carry that environment's id.
- `packaging/windows/installer.nsi` from the template, and NSIS (`makensis`) on the packaging machine.

## Steps

1. `xplat-release-ready`, then confirm the runner built the same commit and environment (keep a small JSON beside each artifact: commit, environment, version, OS).
2. Fill the installer script: `xplat-package fill packaging/windows/installer.nsi --env <env> --version <x.y.z> --out build/installer.nsi`.
3. Lay out the app folder, every file under the environment's name, so two environments install side by side.
4. Build with absolute paths: `makensis -DSRC=<abs layout> -DOUTFILE=<abs out>\<File>-<version>-<commit>-x64-setup.exe build\installer.nsi`. NSIS reads a relative `File` path from the script's folder.
5. Prove it on a Windows runner, each line PASS or FAIL in a report table:
   - silent install as the account under a time limit: from Git Bash pass `//S`, since a bare `/S` becomes the drive path `S:/` and the installer waits on its window;
   - every file in place under `%LOCALAPPDATA%\Programs\<name>`;
   - the link scheme's command under `HKCU\Software\Classes\<scheme>` points at the installed exe;
   - the installed app starts and draws its first screen, with the window titled for the environment;
   - the uninstaller removes everything it put there and leaves the saved data.
   On the runner a modal box waits forever: close boxes on a timer and count the app's own error boxes as failures. Keep a picture of the whole screen beside the app's own, so a window that never drew is seen. A crash before the first window leaves no log line: run the exe again under the console debugger (`cdb`) and keep every thread's stack.
6. Write `<package>.json` beside the installer: environment, version, commit, sha256. Refuse to publish a file whose sidecar disagrees.
7. Publish under the host's size limit.

## Output

```
<File>-<version>-<commit>-x64-setup.exe, <size>, sha256 <first 12>
Report: install PASS | files PASS | scheme PASS | launch PASS | uninstall PASS
Signed: yes, or no (SmartScreen asks; testers choose "More info", then "Run anyway")
```

## Checks

- No administrator prompt during install or uninstall.
- A webview shell checks for the WebView2 runtime and sends the user to it (the commented block in the template).
- The compressor is zlib, so the shipped stub carries zlib's licence alone.
- File writes survive a reader: Windows refuses to open a file being replaced and to replace one being read. Retry the open and the rename briefly, and treat a file that will not open as unreadable, never as empty.
