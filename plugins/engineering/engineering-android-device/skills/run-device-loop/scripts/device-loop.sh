#!/usr/bin/env bash
# Build, install, launch, inspect and verify an Android app on a device.
# Usage: device-loop.sh <command> [serial] [output-file]
#
# Settings come from the environment. The project supplies them (its CLAUDE.md or README):
#   ANDROID_PACKAGE     required for most commands: the application id
#   ANDROID_BUILD_CMD   shell command that builds the APK (used by `build`, `deploy`)
#   ANDROID_APK         path of the APK that build produces (used by `install`, `deploy`)
#   ANDROID_ACTIVITY    optional: launch activity, e.g. .MainActivity. Default: the launcher intent
#   ANDROID_GRANT       optional: space separated permissions to grant after install
#   ANDROID_LOG_FILTER  optional: extended regex for `logs`. Default: crashes plus the package name
#
# A project that keeps its own loop script names it in .claude/engineering-android-device.json:
#   { "loop_script": "tools/device-loop.sh", "loop_commands": ["build", "deploy", "logs"] }
# A listed command, or every command when loop_commands is absent, runs that script with the same
# arguments, so a command this script lacks still works. Every other command runs here.
set -euo pipefail

pkg="${ANDROID_PACKAGE:-}"
activity="${ANDROID_ACTIVITY:-}"
log_filter="${ANDROID_LOG_FILTER:-AndroidRuntime|FATAL EXCEPTION|ANR in|${pkg:-__none__}}"

usage() {
    cat <<'EOF'
Usage: device-loop.sh <command> [serial] [output-file]

  doctor                  Show adb version and attached devices
  select                  Print the serial that would be used
  build                   Run ANDROID_BUILD_CMD
  install [serial]        Install ANDROID_APK, keep app data, grant ANDROID_GRANT
  deploy [serial]         build, then install
  launch [serial]         Force-stop and start the app
  focus [serial]          Exit 0 only when the app owns the focused window
  verify [serial]         Print versionCode, lastUpdateTime and the focused window
  clear-logs [serial]     Clear the logcat buffer
  logs [serial]           Print recent logcat lines matching the filter
  screenshot [serial] [file]
                          Save a PNG. Refuses to overwrite.

A project's own loop script takes the commands .claude/engineering-android-device.json lists.
EOF
}

# The project is CLAUDE_PROJECT_DIR, else the git checkout of the working folder.
# A nested checkout, such as a vendored library with its own settings, never wins over it.
project_root() {
    if [[ -n "${CLAUDE_PROJECT_DIR:-}" ]]; then
        printf '%s\n' "${CLAUDE_PROJECT_DIR}"
    else
        git rev-parse --show-toplevel 2>/dev/null || true
    fi
}

# Prints the project's loop script when the settings hand it this command, else nothing.
# The path must be relative and, with every symlink resolved, stay inside the project.
# Exit 2: the settings cannot be used.
project_loop() {
    local root="$1" command="$2" settings
    [[ -n "${root}" ]] || return 0
    settings="${root}/.claude/engineering-android-device.json"
    [[ -f "${settings}" ]] || return 0
    command -v node >/dev/null 2>&1 || { echo "Reading ${settings} needs node." >&2; return 2; }
    node -e '
const [file, command, root] = process.argv.slice(1);
const fs = require("fs"), path = require("path");
const stop = (why) => { console.error(`${file}: ${why}`); process.exit(2); };
let s;
try { s = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { stop(`not valid JSON: ${e.message}`); }
if (s === null || typeof s !== "object" || s.loop_script === undefined) process.exit(0);
const script = s.loop_script, list = s.loop_commands;
if (typeof script !== "string" || script === "" || script.startsWith("/") || script.startsWith("-")
    || script.split(/[\\/]/).includes("..") || /[\0\r\n]/.test(script)) {
  stop(`loop_script must be a relative path inside the project: ${JSON.stringify(script)}`);
}
if (list !== undefined && !(Array.isArray(list) && list.every((c) => typeof c === "string"))) {
  stop("loop_commands must be a list of command names");
}
if (list === undefined || list.includes(command)) {
  const full = path.join(root, script);
  if (fs.existsSync(full)) {
    const base = fs.realpathSync(root), real = fs.realpathSync(full);
    if (real !== base && !real.startsWith(base + path.sep)) stop(`loop_script resolves outside the project: ${JSON.stringify(script)}`);
  }
  console.log(script);
}
' -- "${settings}" "${command}" "${root}"
}

# These values reach the device's shell through `adb shell`, which joins its arguments and
# runs them. Anything that is not a plain name is refused before adb is called.
PKG_RE='^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$'
PERM_RE='^[A-Za-z0-9_.]+$'
ACTIVITY_RE='^\.?[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)*$'

need_pkg() {
    [[ -n "${pkg}" ]] || { echo "Set ANDROID_PACKAGE (the application id)." >&2; exit 2; }
    [[ "${pkg}" =~ ${PKG_RE} ]] || { echo "ANDROID_PACKAGE is not an application id (letters, digits, underscores, at least one dot): ${pkg}" >&2; exit 2; }
}

check_activity() {
    [[ -z "${activity}" || "${activity}" =~ ${ACTIVITY_RE} ]] || { echo "ANDROID_ACTIVITY is not an activity name (like .MainActivity or com.example.Main): ${activity}" >&2; exit 2; }
}

check_grants() {
    local perm
    for perm in ${ANDROID_GRANT:-}; do
        [[ "${perm}" =~ ${PERM_RE} ]] || { echo "ANDROID_GRANT: not a permission name: ${perm}" >&2; exit 2; }
    done
}

ready_devices() {
    adb devices | awk 'NR > 1 && $2 == "device" { print $1 }'
}

# Capture, then test. `cmd | grep -q` under pipefail can report a false failure.
device_ready() {
    local state
    state="$(adb -s "$1" get-state 2>/dev/null)" || state=""
    [[ "${state}" == "device" ]]
}

select_device() {
    local requested="${1:-}" serial
    local devices=() physical=()
    if [[ -n "${requested}" ]]; then
        if device_ready "${requested}"; then
            printf '%s\n' "${requested}"
            return
        fi
        # Over wireless debugging adb may list the device by its service name,
        # adb-<serial>-<suffix>._adb-tls-connect._tcp, not by the serial.
        while IFS= read -r serial; do
            if [[ "${serial}" == "adb-${requested}-"* ]]; then
                printf '%s\n' "${serial}"
                return
            fi
        done < <(ready_devices)
        echo "Device is not ready: ${requested}" >&2
        return 2
    fi
    while IFS= read -r serial; do
        [[ -n "${serial}" ]] && devices+=("${serial}")
    done < <(ready_devices)
    # Bash 3.2 treats an expanded empty array as an error under `set -u`: test the count first.
    if (( ${#devices[@]} == 0 )); then
        echo "No device is ready. Pair or plug one in, then run adb devices." >&2
        return 2
    fi
    for serial in "${devices[@]}"; do
        [[ "${serial}" == emulator-* ]] || physical+=("${serial}")
    done
    if (( ${#physical[@]} == 1 )); then
        printf '%s\n' "${physical[0]}"
    elif (( ${#devices[@]} == 1 )); then
        printf '%s\n' "${devices[0]}"
    else
        echo "Several devices are ready. Pass a serial:" >&2
        printf '  %s\n' "${devices[@]}" >&2
        return 2
    fi
}

focused_window() {
    adb -s "$1" shell dumpsys window 2>/dev/null | grep -E 'mCurrentFocus' | head -n 1 || true
}

cmd="${1:-}"
arg_serial="${2:-}"

case "${cmd}" in
    -h|--help|help|'') ;;
    *)
        root="$(project_root)"
        own="$(project_loop "${root}" "${cmd}")" || exit 2
        if [[ -n "${own}" ]]; then
            [[ -f "${root}/${own}" && -x "${root}/${own}" ]] || { echo "loop_script is not an executable file: ${own}" >&2; exit 2; }
            exec "${root}/${own}" "$@"
        fi
        ;;
esac

case "${cmd}" in
    doctor)
        command -v adb
        adb version | awk 'NR == 1'
        adb devices -l
        ;;
    select)
        select_device "${arg_serial}"
        ;;
    build)
        [[ -n "${ANDROID_BUILD_CMD:-}" ]] || { echo "Set ANDROID_BUILD_CMD." >&2; exit 2; }
        bash -c "${ANDROID_BUILD_CMD}"
        ;;
    install|deploy)
        need_pkg
        check_grants
        [[ -n "${ANDROID_APK:-}" ]] || { echo "Set ANDROID_APK (path of the built APK)." >&2; exit 2; }
        # adb install passes its other arguments on to the package manager, where `--` would end
        # its options early. So a path adb could read as an option is refused instead.
        [[ "${ANDROID_APK}" != -* ]] || { echo "ANDROID_APK must not start with a dash: ${ANDROID_APK}. Use ./${ANDROID_APK}." >&2; exit 2; }
        serial="$(select_device "${arg_serial}")"
        if [[ "${cmd}" == deploy ]]; then
            [[ -n "${ANDROID_BUILD_CMD:-}" ]] || { echo "Set ANDROID_BUILD_CMD." >&2; exit 2; }
            bash -c "${ANDROID_BUILD_CMD}"
        fi
        [[ -f "${ANDROID_APK}" ]] || { echo "APK not found: ${ANDROID_APK}" >&2; exit 2; }
        # adb can exit 0 after a failed install. Only its own "Success" line counts.
        said="$(adb -s "${serial}" install -r "${ANDROID_APK}" 2>&1)" || true
        printf '%s\n' "${said}"
        if ! grep -q '^Success' <<<"${said}"; then
            echo "Install failed on ${serial}: not installed." >&2
            exit 1
        fi
        for perm in ${ANDROID_GRANT:-}; do
            adb -s "${serial}" shell pm grant "${pkg}" "${perm}" >/dev/null 2>&1 || echo "Could not grant ${perm}" >&2
        done
        printf 'Installed on: %s\n' "${serial}"
        ;;
    launch)
        need_pkg
        check_activity
        serial="$(select_device "${arg_serial}")"
        adb -s "${serial}" shell am force-stop "${pkg}"
        if [[ -n "${activity}" ]]; then
            adb -s "${serial}" shell am start -n "${pkg}/${activity}"
        else
            adb -s "${serial}" shell monkey -p "${pkg}" -c android.intent.category.LAUNCHER 1 >/dev/null
        fi
        printf 'Launched on: %s\n' "${serial}"
        ;;
    focus)
        need_pkg
        serial="$(select_device "${arg_serial}")"
        win="$(focused_window "${serial}")"
        printf '%s\n' "${win}"
        [[ "${win}" == *"${pkg}"* ]]
        ;;
    verify)
        need_pkg
        serial="$(select_device "${arg_serial}")"
        info="$(adb -s "${serial}" shell dumpsys package "${pkg}" 2>/dev/null)" || info=""
        printf '%s\n' "${info}" | grep -E 'versionCode=|versionName=|lastUpdateTime=' | head -n 4 || true
        focused_window "${serial}"
        ;;
    clear-logs)
        serial="$(select_device "${arg_serial}")"
        adb -s "${serial}" logcat -c
        ;;
    logs)
        serial="$(select_device "${arg_serial}")"
        raw="$(adb -s "${serial}" logcat -d -v threadtime 2>/dev/null)" || raw=""
        printf '%s\n' "${raw}" | grep -E -e "${log_filter}" | tail -n 400 || true
        ;;
    screenshot)
        serial="$(select_device "${arg_serial}")"
        if [[ -n "${3:-}" ]]; then
            out="$3"
        else
            # A fresh private folder, so no other user can guess the name and plant a link there.
            shots="$(mktemp -d "${TMPDIR:-/tmp}/device-shot.XXXXXX")"
            out="${shots}/device-$(date +%Y%m%d-%H%M%S).png"
        fi
        [[ ! -e "${out}" && ! -L "${out}" ]] || { echo "Refusing to overwrite: ${out}" >&2; exit 2; }
        # noclobber opens a new file exclusively, so a link planted after the check is not followed.
        ( set -o noclobber; adb -s "${serial}" exec-out screencap -p > "${out}" )
        printf '%s\n' "${out}"
        ;;
    -h|--help|help|'')
        usage
        ;;
    *)
        echo "Unknown command: ${cmd}" >&2
        usage >&2
        exit 2
        ;;
esac
