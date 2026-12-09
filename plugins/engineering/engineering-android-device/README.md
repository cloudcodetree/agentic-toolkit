# engineering-android-device

Work with a physical Android device from the command line using `adb`. Pair a device over wireless debugging with a QR code, run the build, install, launch, inspect and verify loop, and follow the safety rules that keep a real device and its owner's data out of harm.

```
claude plugin install engineering-android-device@agentic-toolkit
```

## Pieces

| Piece | Use |
|---|---|
| `skills/pair-wireless-adb` | Pair and connect a device over Wi-Fi with a QR code. Includes `scripts/pair-wireless.sh`. |
| `skills/run-device-loop` | Build, install, launch, inspect and verify an app on a device. Includes `scripts/device-loop.sh`. |
| `skills/drive-device-safely` | Rules for tapping, typing, reading files and reporting state on a real device. |
| `skills/soak-test-device` | Exercise an app for minutes to hours, sample memory, threads, descriptors and CPU, and flag growth and leaks. Includes `scripts/soak-sample.sh` and `scripts/soak-analyze.mjs`. |

## Setup

- Install `adb` (Android platform-tools). Pairing also needs `qrencode` and `openssl`.
- Turn on Developer options on the device. For wireless pairing, use Android 11 or later.
- Give the loop script the project's facts as environment variables, or put them in the project's CLAUDE.md so the skill can read them:

| Variable | Meaning |
|---|---|
| `ANDROID_PACKAGE` | Application id |
| `ANDROID_BUILD_CMD` | Command that builds the APK |
| `ANDROID_APK` | Path of the built APK |
| `ANDROID_ACTIVITY` | Optional launch activity. The launcher intent is used when unset |
| `ANDROID_GRANT` | Optional runtime permissions to grant after install |
| `ANDROID_LOG_FILTER` | Optional regex for log output |

A project that already has its own build and deploy script keeps it, and the loop runs it. Name it in `.claude/engineering-android-device.json`:

```json
{ "loop_script": "tools/device-loop.sh", "loop_commands": ["build", "deploy", "logs"] }
```

| Key | Default | Meaning |
|---|---|---|
| `loop_script` | none | Path of the project's own loop script, relative to the project root. It must stay inside the project, even through a symlink, and be executable. The project root is `CLAUDE_PROJECT_DIR`, else the git checkout of the working folder. |
| `loop_commands` | every command | The commands `device-loop.sh` hands to that script, with the same arguments. A listed command the plugin's script does not have still runs. The others run in the plugin's script. |

Keep device serials and addresses out of the repository. They are private to the machine.

The soak analysis needs Node 20 or later. Test the scripts with `node --test plugins/engineering/engineering-android-device/tests/`; a stand-in `adb` answers, so no device is needed.
