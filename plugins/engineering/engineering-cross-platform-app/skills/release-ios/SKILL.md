---
name: release-ios
description: Build, sign, check and upload an iPhone and iPad release to TestFlight and the App Store from a one-codebase app, including extensions, entitlements kept through export, build numbers that only rise and the checks to run on the .ipa first. Use when preparing a TestFlight or App Store upload.
---

# Release for iOS

## When to use

- A TestFlight build for testers, or an App Store submission.

## Inputs

- A Mac with Xcode selected (`xcode-select -p` names an `.app`), and about 4 GB free for the archive.
- An "Apple Distribution" identity in a keychain of its own, kept outside the repository (the `release-macos` skill sets one up).
- One App Store provisioning profile per bundle: the app and each extension.
- An App Store Connect API key (`AuthKey_<id>.p8`, key id, issuer id). The account holder must first request API access in App Store Connect.
- The App Store Connect record for the environment's bundle id.

## Steps

1. `xplat-release-ready`. The build number is the commit count; TestFlight takes each build number of a version once.
2. Generate the native project fresh when stale (`xplat-env stale <ios dir> --env <env>`), then stamp it.
3. Copy each profile into `~/Library/MobileDevice/Provisioning Profiles/<UUID>.mobileprovision`: the export finds profiles only there, by UUID.
4. Archive. If the archive is built unsigned, sign before export: each extension first, then the app, each with its own target's `.entitlements` plus `application-identifier` (TEAM.bundle-id) and the team id, and `aps-environment` set to the profile's value. The export keeps only what the archive is signed with; unsigned, push and app groups vanish.
5. Export with an options plist: method `app-store-connect`, manual signing, one profile name per bundle id.
6. Check the `.ipa` before upload. Unzip it and read the app inside `Payload/`:
   - `CFBundleIdentifier` is the environment's id; `CFBundleVersion` is the build number;
   - `codesign -d --entitlements - --xml <app>`: `beta-reports-active` true, `get-task-allow` false, `aps-environment` production when the app uses push, the app group present when an extension shares data;
   - read keys containing dots with PlistBuddy: `plutil -extract` splits a key at its dots.
7. Upload: `API_PRIVATE_KEYS_DIR=<dir> xcrun altool --upload-app --type ios --file <ipa> --apiKey <id> --apiIssuer <issuer>`.
8. Install from TestFlight on a real device and launch it before inviting testers.

## Output

```
<bundle id> <version> (<build number>) from <commit>
Entitlements: TestFlight yes | debugger no | push production | app group yes
.ipa: <path>; uploaded: yes or no (--no-upload try)
```

## Checks

- Permission prompts read in each shipped language (the `manage-translations` skill).
- A new SDK can enforce a lifecycle the app has not adopted and close it at launch: launch the Release build on a device after every Xcode upgrade.
- An accessible element hides the buttons nested inside it from VoiceOver and UI test tools; keep tappable controls siblings.
- Latency and audio numbers from the simulator mean nothing; measure on a device.
