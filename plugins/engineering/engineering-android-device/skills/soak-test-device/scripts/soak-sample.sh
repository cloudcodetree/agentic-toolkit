#!/usr/bin/env bash
# Samples one app's health on a device every tick while something exercises it, into a CSV for
# soak-analyze.mjs. CPU is recorded as cumulative jiffies; the analysis turns deltas into percent,
# so one slow sample cannot skew it.
#
# Usage: soak-sample.sh <serial> <seconds> <out.csv>
#   ANDROID_PACKAGE  required: the application id
#   SOAK_TICK        seconds between samples (default 15)
#   SOAK_DRIVER      optional command run in the background for the whole soak, such as a script of
#                    `adb shell input` swipes; it gets the serial as SOAK_SERIAL and is stopped at the end
# Columns: t_s,pss_kb,native_kb,threads,fds,jiffies   (fds is empty when the build is not debuggable)
set -uo pipefail

serial="${1:-}"
duration="${2:-}"
out="${3:-}"
pkg="${ANDROID_PACKAGE:-}"
tick="${SOAK_TICK:-15}"
[[ -n "${serial}" && -n "${duration}" && -n "${out}" ]] || { echo "usage: soak-sample.sh <serial> <seconds> <out.csv>" >&2; exit 2; }
[[ -n "${pkg}" ]] || { echo "Set ANDROID_PACKAGE (the application id)." >&2; exit 2; }
[[ "${pkg}" =~ ^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$ ]] || { echo "ANDROID_PACKAGE is not an application id (letters, digits, underscores, at least one dot): ${pkg}" >&2; exit 2; }
[[ ! -e "${out}" ]] || { echo "Refusing to overwrite: ${out}" >&2; exit 2; }

shell() { adb -s "${serial}" shell "$@" 2>/dev/null | tr -d '\r'; }

# Keep the screen on for the run and put the owner's own setting back after, whatever happens.
original="$(shell settings get system screen_off_timeout)"
case "${original}" in ''|null) original=120000 ;; esac
driver_pid=""
restore() {
    [[ -n "${driver_pid}" ]] && kill "${driver_pid}" 2>/dev/null
    adb -s "${serial}" shell settings put system screen_off_timeout "${original}" >/dev/null 2>&1
}
trap restore EXIT
adb -s "${serial}" shell settings put system screen_off_timeout 1800000 >/dev/null 2>&1

if [[ -n "${SOAK_DRIVER:-}" ]]; then
    SOAK_SERIAL="${serial}" bash -c "${SOAK_DRIVER}" &
    driver_pid=$!
fi

echo "t_s,pss_kb,native_kb,threads,fds,jiffies" > "${out}"
start=$SECONDS
while (( SECONDS - start < duration )); do
    t=$(( SECONDS - start ))
    pid="$(shell pidof "${pkg}" | awk '{ print $1 }')"
    if [[ -z "${pid}" ]]; then
        echo "${t},,,,," >> "${out}"
        echo "soak: ${pkg} is not running at ${t}s" >&2
    else
        mem="$(shell dumpsys meminfo "${pid}")"
        pss="$(awk '/TOTAL PSS:/ { print $3; exit } /^ *TOTAL / { print $2; exit }' <<<"${mem}")"
        native="$(awk '/Native Heap/ { print $3; exit }' <<<"${mem}")"
        threads="$(shell cat "/proc/${pid}/status" | awk '/^Threads:/ { print $2 }')"
        fds="$(shell run-as "${pkg}" ls "/proc/${pid}/fd" | grep -c . || true)"
        [[ "${fds}" == 0 ]] && fds=""
        jiffies="$(shell cat "/proc/${pid}/stat" | awk '{ print $14 + $15 }')"
        echo "${t},${pss},${native},${threads},${fds},${jiffies}" >> "${out}"
    fi
    sleep "${tick}"
done
echo "soak: $(( $(wc -l < "${out}") - 1 )) samples in ${out}"
