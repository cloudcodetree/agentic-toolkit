---
name: drive-device-safely
description: Apply safety rules when a session installs on, taps, types into or reads files on a real Android device. Check focus before input, avoid recursive reads, confirm the installed build, restore state. Use when sending the first adb input or file read to a device that holds real data.
---

# Drive a real device safely

A test phone often holds someone's real accounts and messages. Each rule here exists because a device did something it should not have.

## When to use

- Before the first `adb shell input`, `screencap` or file read in a session.
- Before telling anyone what is installed.
- After any test that changed device state.

## Inputs

- The app's package name, from the project.
- The target serial, from `adb devices`.

## Steps

1. Before every input, assert focus. Run `adb -s <serial> shell dumpsys window | grep mCurrentFocus` and check it names the app. `device-loop.sh focus` in the `run-device-loop` skill does this. If it does not name the app, send nothing. A stray tap can send a message from a real account.
2. Take a fresh screenshot before each input and read it. Do not tap from memory of an earlier screen.
3. Never send `input text` into an app that is not the one under test.
4. Keep swipes away from screen edges. They open system panels. A timed tap is a 150 ms `input swipe` in place. A long press is about 1300 ms.
5. Do not read recursively on the device. Never run `grep -r`, `find -exec grep` or `cat` on unknown files under an app's data folder. A recursive read through `run-as` once crashed a phone. Read one named file, or `ls -la` one folder.
6. Confirm what is installed before saying so. Read `versionCode` and `lastUpdateTime` with `dumpsys package <package>`, and see the feature itself. Another session may have installed over your build.
7. Never ask anyone to enable wireless debugging or unlock a device until you have tried every route that needs nothing from them: another attached device, an emulator, a retry, or a cable already present.
8. After a muting, pausing or setting-changing test, undo it and read the state back. Put the undo in the same script as the change.
9. On a device with a loopback cable or an audio interface, expect feedback if you unmute. Check the route before you raise volume. Some platforms keep a separate volume per output route.

## Output

```
Focus before input: <window line>
Installed build: <versionCode, lastUpdateTime>
State restored: <what changed, what you read back>
```

## Checks

- Every input you sent was preceded by a focus check on the same device.
- No recursive command ran against device storage.
- The build you report as installed was read from the device in this session.
