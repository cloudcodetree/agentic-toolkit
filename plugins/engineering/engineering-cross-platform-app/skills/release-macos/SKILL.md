---
name: release-macos
description: Release a Mac app two ways, a notarized Developer ID installer package for direct download and a sandboxed Mac App Store build, with a signing keychain that never prompts, pre-signing bundle checks, non-relocatable packages, Gatekeeper checks on a quarantined copy and store entitlement rules. Use when preparing a Mac download or a Mac App Store upload.
---

# Release for macOS

## When to use

- A notarized `.pkg` for a download page, or a Mac App Store (TestFlight for Mac) upload.

## Inputs

- Direct: a Developer ID Application identity, a Developer ID Installer identity and a notary profile (`xcrun notarytool store-credentials`). All three, or none for an ad-hoc package for this Mac only.
- Store: an Apple Distribution identity, a Mac Installer Distribution ("3rd Party Mac Developer Installer") identity, a Mac App Store provisioning profile and an App Store Connect API key. A universal purchase shares the iOS app's id.

## Steps

1. A keychain of its own, once per Mac, outside the repository: create it with a generated password kept beside it, turn off its auto-lock (`security set-keychain-settings`), import each key with `-T /usr/bin/codesign -T /usr/bin/productbuild`, run `security set-key-partition-list -S apple-tool:,apple:,codesign:` so no password box appears, and add it to the user's search list: `codesign` finds identities only there. "Not trusted" identities mean the Developer ID G2 intermediate is missing; import Apple's into the same keychain. Back the folder up.
2. `xplat-release-ready`. A signed build is a commit already on the release branch.
3. Build both architectures (`arm64;x86_64`) with `-ffile-prefix-map=<root>=.`, and a job count (`-j $(getconf _NPROCESSORS_ONLN)`): a bare `-j` starts every job at once.
4. Check each bundle before signing: `xplat-package mac <App.app> --version <x.y.z> --archs arm64,x86_64 --require <pages or resources>`. Run the x86_64 tests under Rosetta when it is there.
5. Strip debug symbols (`strip -S`), then sign each bundle whole: `codesign --force --options runtime --timestamp --entitlements <file> --sign <identity>`. The linker's signature seals no resources.

Direct download:

6. Package: `pkgbuild --analyze`, set every `BundleIsRelocatable` to false (otherwise the Installer moves the app to wherever a copy with its id already is, a build folder included), `pkgbuild --component-plist`, then `productbuild` with a distribution file and `--sign <installer identity> --timestamp`. Build into a temporary folder and move the finished file in.
7. Notarize: `xcrun notarytool submit <pkg> --keychain-profile <profile> --wait`. Anything but Accepted: print `notarytool log <id>` and stop. Then `xcrun stapler staple`, `xcrun stapler validate`, and `spctl -a -vv -t install` on the package and on a copy marked as downloaded (`xattr -w com.apple.quarantine ...`).
8. To test a package without touching the Mac's own installs, build it with an install-location prefix and `enable_currentUserHome`, then `installer -pkg <pkg> -target CurrentUserHomeDirectory`.

Mac App Store:

6. Start from `packaging/macos/store-entitlements.plist`; add `com.apple.application-identifier` (TEAM.id) and `com.apple.developer.team-identifier` from the profile. Embed the profile as `Contents/embedded.provisionprofile`, then `chmod -R u+rwX,go+rX` the bundle: validation refuses a file only its owner can read.
7. Sign as step 5 with the Apple Distribution identity, then `productbuild --component <App.app> /Applications --sign <installer identity> <pkg>`.
8. `xplat-package mac <App.app> --store --allow-entitlements <the reviewed list>`, then `xcrun altool --validate-app --type macos`, then `--upload-app` with the API key.
9. A store-signed app launches only from the store or TestFlight. Test the sandbox with an ad-hoc signed copy carrying the same entitlements; a test-only right such as `network.server` marks that copy so it never ships.

## Output

```
<name> <version> (<build>) from <commit>, arm64 + x86_64
Direct: <pkg>, notarized Accepted, stapled, Gatekeeper accepted (downloaded copy too)
Store: <pkg>, validation passed, uploaded yes or no
```

## Checks

- `xplat-package mac` passes before signing; `codesign --verify --strict` passes after.
- The store build reads no developer switches or environment overrides, and keeps its data in its container.
- `Info.plist` carries `ITSAppUsesNonExemptEncryption`.
