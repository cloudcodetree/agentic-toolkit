---
name: run-device-loop
description: Build, install, launch, inspect and verify an Android app on a physical device or emulator with adb, until the change is observed working. Use when a change is user-visible, a bug is device-only, or you need screenshots, logcat diagnosis or audio-route checks. Not for store uploads.
---

# Run the device loop

Reach an observed result on a device. A clean compile is not the finish line when the change touches UI, lifecycle, permissions, networking, storage or sound.

## When to use

- A change is user-visible or only reproduces on hardware.
- A crash, ANR or failed load needs logcat.
- The user asks "does it work on the phone".

## Inputs

Find these in the project's CLAUDE.md, README or build files. If one is missing, ask once, then record the answer in the project's notes so the next run does not ask.

| Setting | Variable | Where to look |
|---|---|---|
| Application id | `ANDROID_PACKAGE` | `applicationId` in the app module's Gradle file, or the manifest |
| Build command | `ANDROID_BUILD_CMD` | project docs, `Makefile`, or `./gradlew assembleDebug` |
| APK path | `ANDROID_APK` | the build output folder, usually `app/build/outputs/apk/` |
| Launch activity | `ANDROID_ACTIVITY` | optional. Without it the launcher intent is used |
| Permissions | `ANDROID_GRANT` | optional. Runtime permissions the app needs, such as `android.permission.RECORD_AUDIO` |
| Project loop script | `loop_script`, `loop_commands` in `.claude/engineering-android-device.json` | optional. A project that keeps its own build and deploy script names it here, with the commands it takes |

When the project names a loop script, `scripts/device-loop.sh` hands it the listed commands, or every command when the list is absent, with the same arguments. The script's own help lists its commands, which may include more than the ones below. The project's build and deploy notes then take precedence over the steps here.

A device serial comes from `adb devices`. If none is listed, use the `pair-wireless-adb` skill when it is available, or plug in a cable and accept the debugging prompt.

## Steps

1. Read the project's test and build notes. Do not clean, stash, reset, commit or push as part of this loop unless the user asks.
2. Choose the depth. Pure logic: run the focused test, then the suite. UI, lifecycle, permissions, storage: run the tests, then deploy. Real-time audio, latency, CPU, underruns or sound: use a physical device. An emulator proves linkage and flow, not real-time behaviour or audible output.
3. Run `scripts/device-loop.sh doctor`, then `select`. With several devices, pass a serial. Do not target a device the user has not named when more than one physical device is attached.
4. Run `scripts/device-loop.sh deploy [serial]`. Install keeps app data.
5. Run `scripts/device-loop.sh clear-logs`, then `launch`.
6. Exercise the exact interaction. Check `focus` before every tap or key event, as the `drive-device-safely` skill says.
7. Capture proof. A screenshot for UI: `screenshot`, then look at the relevant region. Logs for failures: `logs`.
8. Read the logs for crashes, exceptions, failed loads, stale async completions, disconnects and audio underruns. Fix and repeat from step 4.
9. Run `verify` last. It prints `versionCode` and `lastUpdateTime`, which show the build you tested is the build installed.

## Output

```
Target: <serial, physical or emulator>
Build: <versionCode, lastUpdateTime from verify>
Exercised: <the interaction, step by step>
Passed: <what you observed>
Unverified: <what you did not or could not observe>
```

Keep machine-observed facts apart from anything a person must confirm by eye or ear. A screenshot proves pixels. It does not prove touch response or sound.

## Checks

- `verify` shows a fresh `lastUpdateTime` for your build.
- `focus` exits 0 while you drive the app.
- `logs` shows no `FATAL EXCEPTION`, `ANR in` or new error lines from the package after the interaction.
- For audio: you named the source, the output route and one thing you measured, such as an output level, a callback underrun count or a recorded file. If a person must listen, ask one concrete question only after the app is running and ready.

## Notes

- A device that is off adb blocks only the install and the on-hardware checks. Do the rest on an emulator meanwhile.
- Over wireless debugging adb may list a device by its service name (`adb-<serial>-...`). Pass the serial; the script finds the name.
- An install counts only when adb prints `Success`. adb can exit 0 after a failed install, so the script checks the line.
- Relaunch only an app that was in front on an unlocked screen. Behind the lock or over another app, install and stop there.
- A frozen emulator is a task: dismiss the ANR dialog, force-stop, relaunch, then cold-boot if needed.
- After a test that muted, paused or changed a setting, restore it and read the state back. A leftover mute looks like a broken app.
