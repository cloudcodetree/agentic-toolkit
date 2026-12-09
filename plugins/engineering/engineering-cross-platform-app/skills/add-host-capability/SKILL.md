---
name: add-host-capability
description: Add a platform service (storage, files, haptics, sharing, sign-in, audio, MIDI) to a one-codebase app as a contract in the shared host library and a same-named host file in every app, so shared code never branches on the platform. Use when shared code needs something each platform does differently.
---

# Add a host capability

## When to use

- A screen or service needs a device feature that differs by platform.
- A review found `Platform.OS`, `process.platform` or a user-agent check in shared code.
- One app gained a host file the others lack.

## Inputs

- What the capability does, in words that name no platform: "pick a file", "keep a value", "buzz once".
- Which apps can do it, and what the others do instead.

## Steps

1. Name it for what it does (`file-picker`, `haptics`), never for a platform or a library.
2. Write the contract in `libs/host/src/index.ts`: the functions, their arguments and results, and the errors a caller must handle.
3. If screens must look or behave differently, add a flag to `Capabilities` (`haptics: boolean`). A screen reads the flag; it never asks which platform it runs on.
4. Write `apps/<app>/host/<name>.ts` in every app with the same exports. An app that cannot do it still exports every function, doing nothing or answering "unsupported", and sets its flag to false.
5. Call it from `libs/services` as `import { pick } from '@platform/<name>'`. `libs/ui` gets it through a service or a prop, never by import.
6. Test the shared logic in Node with a fake host object. The real host files are tested on their platform.
7. Run `xplat-structure twins` and `xplat-structure boundaries`.
8. Exercise the feature on each platform it claims, and on one that does not, to see the fallback.

## Output

```
Capability: <name>, flag <capabilities.x or none>
Contract: libs/host/src/index.ts <exports>
Hosts: apps/mobile yes | apps/desktop yes | apps/web fallback (<what it does>)
Checks: twins PASS, boundaries PASS
Seen working on: <platforms and devices>
```

## Checks

- `xplat-structure twins` passes. A host file that misses an export fails only at run time on that one platform, as "undefined is not a function" on the first screen that calls it, because each bundler picks one host per app and the type checker reads each file alone.
- No new `Platform.OS`-style check in `libs/ui` or `libs/core`.
- An async callback that captured ids re-checks them before it writes: the rows may have changed while it waited.
- Touch props differ: hit slop is honoured on phones and ignored on the web, and an accessible element hides the buttons nested inside it on iOS. Check nested controls on each platform.
