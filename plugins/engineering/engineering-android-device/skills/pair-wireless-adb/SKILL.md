---
name: pair-wireless-adb
description: Pair and connect a physical Android device to adb over Wi-Fi with a QR code, then confirm it in the device list. Use when the user wants to connect a phone or tablet without a cable, when `adb devices` shows nothing, or when a wireless serial has gone stale.
---

# Pair a device over wireless debugging

## When to use

- No device is listed by `adb devices` and there is no cable.
- A saved `IP:port` stopped working.
- The user asks for a QR code to pair.

## Inputs

- `adb` (platform-tools), `qrencode` and `openssl` on the host.
- The device and the host on the same network. Discovery uses mDNS, which does not cross networks.
- The device on Android 11 or later with Developer options on.

If a tool is missing, say which one and how to install it. Do not ask anyone to enable Wireless debugging for you until you have confirmed the device is reachable some other way: check `adb devices -l` first.

## Steps

1. Run `scripts/pair-wireless.sh` as a background task with a 4 minute timeout. It makes a QR with a fresh name and password, opens the PNG, and waits for the device to scan it.
2. Tell the user once: on the device open Settings, Developer options, Wireless debugging, Pair device with QR code, then scan the image window.
3. When the script ends, read its `adb devices -l` output. Report the serial that is listed.
4. Use that serial with `adb -s '<serial>'` for everything after. Quote it. Old serials in scrollback are stale.
5. If the watcher timed out before the scan, run the script again. Keep the device on its QR screen meanwhile.

## Fallbacks

- QR scan fails: on the device choose Pair device with pairing code. It shows `IP:port` and a 6 digit code. Run `adb pair <IP:port> <code>`, then read `adb devices`.
- Pairing worked but nothing is listed: run `adb kill-server && adb start-server`, then `adb devices`. Stale discovery hides a good pairing.
- Several devices listed: pass `-s <serial>` on every command.

## Rules learned the hard way

- Render the QR as a PNG and open it in an image viewer. Terminal block art has row gaps and does not scan. This holds for every QR, not only pairing ones.
- The payload must be exactly `WIFI:T:ADB;S:<name>;P:<password>;;`. A URL QR scans fine and still reads as "invalid" on the pairing screen. If the user says "invalid", ask where they scanned before blaming the image.
- Use a new file name each run. Viewers hold old files open and shells may refuse to overwrite.
- The pairing service only broadcasts while the device shows its QR screen. The connect service can lag a few polls behind.
- The connect port changes whenever wireless debugging restarts. Never reuse a remembered port.
- `adb connect` may print `Connection refused` right after pairing even though the device is already connected. Pairing connects by itself. The device list is the truth.
- Do not assume a `192.168.x.x` network. Match any IPv4 address.
- The mDNS serial form `adb-<serial>-<suffix>._adb-tls-connect._tcp` stays stable across sessions where `IP:port` does not. It may carry a `(2)` suffix when duplicated. Either works.

## Output

```
Paired: yes
Serial: <serial from adb devices>
State: device
Next: adb -s '<serial>' shell getprop ro.build.version.sdk
```

## Checks

- `adb devices -l` lists the serial with state `device`, not `offline` or `unauthorized`.
- `adb -s '<serial>' shell echo ok` prints `ok`.
- If state is `unauthorized`, the device is showing an "Allow debugging" prompt. Report that and stop.
