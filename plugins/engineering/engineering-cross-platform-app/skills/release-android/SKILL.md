---
name: release-android
description: Build and check an Android release for Google Play from a one-codebase app (APK for device checks, App Bundle for upload) with the environment, permission allowlist, 16 KB page alignment and bundle-equals-APK gates, monotonic versionCode and signing prerequisites. Use when preparing a Play upload or a release build for a device.
---

# Release for Android

## When to use

- An App Bundle for a Play track, or a release APK for a real device.

## Inputs

- The environment (`xplat-env pick --env <name> --default prod`).
- The upload key's four Gradle properties (store file, store password, key alias, key password) in `~/.gradle/gradle.properties`, never in the repository.
- The Play Console app for that environment. Beta is its own app id on a testing track that is never promoted, so it keeps its own backend.

## Steps

1. `xplat-release-ready`. A store build comes from a clean commit already on the release branch.
2. versionCode is an offset plus `git rev-list --count HEAD` (`release.buildNumberOffset`). Play refuses a code not above the last upload and a phone refuses a downgrade, so build what ships from the release branch, never an older branch.
3. Regenerate the native project when its inputs changed: `xplat-env stale <android dir> --env <env>`, then stamp it.
4. Delete the generated JavaScript bundle and the Gradle outputs of tasks that track too little: the bundle task watches only the app's folder, so a change under `libs/` leaves it up to date and the old JavaScript ships.
5. Build the APK and the App Bundle in one Gradle run (`assembleRelease bundleRelease`) so both carry the same JavaScript. Keep Gradle's full log in a file; a silent hour has no other witness.
6. Check the APK, then hold the bundle to it:
   ```
   xplat-env artifact <apk> --env <env>
   xplat-android-check permissions <apk or merged AndroidManifest.xml>
   xplat-android-check align <apk>
   xplat-android-check bundle-match <aab> <apk> --env <env>
   xplat-i18n check --complete
   ```
   The permission check needs `aapt2` (via `ANDROID_HOME`) for an APK or a binary manifest, and `bundletool` for an App Bundle; the merged text manifest needs nothing.
7. Check the licence notices list matches the dependencies that ship, when the project keeps one.
8. Read the versionCode from the build (`aapt2 dump badging <apk>`) and upload the bundle to the environment's track.
9. Stop idle Gradle and Kotlin daemons afterwards; together they hold gigabytes for hours.

On a device (with the `engineering-android-device` plugin, its `run-device-loop` skill): an install counts only when adb prints `Success`; relaunch only an app that was in front on an unlocked screen, never behind the lock or over another app someone is using.

## Output

```
Environment: <env>, <appId>
versionCode <n>, versionName <x.y.z>, commit <sha>
Checks: env PASS | permissions PASS | 16 KB PASS | bundle-match PASS | i18n PASS
Bundle: <path>, <size>, for <track>
```

## Checks

- A permission added by a library and unused is blocked in the app config, not added to the allowlist.
- Each `page` permission is named on the privacy page (`android.privacyPage` in the settings makes the check read it).
- Play App Signing re-signs uploads: a sideloaded build and a Play install differ in signature and never install over each other. Register both certificates' SHA-1 with any sign-in provider.
- The debug key is public. No non-dev build is signed with it.
