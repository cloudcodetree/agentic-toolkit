#!/usr/bin/env bash
# Pair an Android device over wireless debugging with a QR code.
# Usage: pair-wireless.sh [timeout_seconds]
# Needs: adb, qrencode, openssl. Prints the final `adb devices -l`.
set -u

timeout_s="${1:-240}"
poll=2
tries=$(( timeout_s / poll ))

for tool in adb qrencode openssl; do
    command -v "${tool}" >/dev/null 2>&1 || { echo "Missing tool: ${tool}" >&2; exit 2; }
done

name="adbpair$(openssl rand -hex 2)"
pass="$(openssl rand -hex 5)"
png="${TMPDIR:-/tmp}/pair_qr_$(date +%Y%m%d-%H%M%S)_$$.png"

# A QR of any other shape reads as "invalid" on the device's pairing screen.
qrencode -o "${png}" -s 12 -m 4 "WIFI:T:ADB;S:${name};P:${pass};;" || exit 2

if command -v open >/dev/null 2>&1; then
    open "${png}"
elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "${png}" >/dev/null 2>&1 &
fi
echo "QR image: ${png}"
echo "On the device: Settings > Developer options > Wireless debugging > Pair device with QR code. Scan the image."

# Capture output and test it. `cmd | grep -q` under pipefail reports a false failure.
# Only the service named in the QR counts: another device pairing nearby must never get the code.
pairing_address() {
    local out
    out="$(adb mdns services 2>/dev/null)" || return 1
    printf '%s\n' "${out}" | awk -v want="${name}" '$1 == want && $2 ~ /_adb-tls-pairing/ { print $NF; exit }'
}

paired=0
for _ in $(seq 1 "${tries}"); do
    addr="$(pairing_address)"
    if [ -n "${addr}" ]; then
        if adb pair "${addr}" "${pass}"; then paired=1; break; fi
    fi
    sleep "${poll}"
done

if [ "${paired}" -ne 1 ]; then
    echo "No pairing seen within ${timeout_s}s. Keep the QR screen open and run again." >&2
    exit 1
fi

# Pairing usually connects by itself. An explicit connect can print "Connection refused"
# while the device is already listed, so the device list is the truth, not the exit status.
sleep 2
for _ in $(seq 1 20); do
    out="$(adb mdns services 2>/dev/null)" || out=""
    conn="$(printf '%s\n' "${out}" | grep "_adb-tls-connect" | grep -oE "[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+:[0-9]+" | head -n 1)"
    devices="$(adb devices 2>/dev/null)"
    if printf '%s\n' "${devices}" | awk 'NR > 1 && $2 == "device" { found = 1 } END { exit !found }'; then
        break
    fi
    if [ -n "${conn}" ]; then adb connect "${conn}" >/dev/null 2>&1; fi
    sleep "${poll}"
done

adb devices -l
