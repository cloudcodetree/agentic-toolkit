---
name: soak-test-device
description: Run an app on a real Android device for minutes to hours while something exercises it, sample memory, native heap, threads, file descriptors and CPU every tick, and turn the samples into growth slopes and leak flags. Use when checking for memory leaks, thread or descriptor leaks, CPU creep or crashes under sustained use before a release.
---

# Soak test on a device

## When to use

- Before a release, after a change to caching, downloads, media, audio or background work.
- A user reports the app slowing down, heating up or being killed after a while.

## Inputs

- A device serial from `adb devices`, and the application id as `ANDROID_PACKAGE`.
- The release build installed (use `run-device-loop` to deploy it). A debuggable build also gives file descriptor counts.
- A driver: a command that exercises the heavy paths for the whole run, such as a shell script of `adb -s "$SOAK_SERIAL" shell input swipe ...` lines in a loop. Without one, a person uses the app during the run.

## Steps

1. Launch the app and bring it to the screen the driver starts from. Check `run-device-loop`'s `focus` before driving.
2. Run the sampler for at least ten minutes, longer for slow leaks:
   ```
   SOAK_DRIVER='bash ./soak-driver.sh' SOAK_TICK=15 scripts/soak-sample.sh <serial> 720 soak.csv
   ```
   It keeps the screen awake for the run and restores the owner's screen timeout when it ends, even on Ctrl-C.
3. Analyze: `node scripts/soak-analyze.mjs soak.csv --cores <device cores>`. The first 20 percent of samples are warm-up and are not held to the growth limit.
4. For each flag, read the matching logs (`run-device-loop`'s `logs`) and a heap dump if memory grows: `adb shell am dumpheap <package> /data/local/tmp/heap.hprof`.
5. Restore anything the driver changed (volume, mute, settings) and read it back.

## Output

```
Device: <model>, <serial>, <cores> cores; build <versionCode>
Run: <minutes> min, <samples> samples, driver <what it did>
Memory: PSS <start> to <end> KB, slope <n> KB/min; native heap slope <n> KB/min
Threads: <min>-<max>; fds: <min>-<max> or not sampled
CPU: p50 <n>%, p95 <n>% of one core
Flags: <each, or none>
```

## Checks

- `soak-analyze.mjs` exits 0: no growth past the limit, no climbing threads or descriptors, no samples where the app was gone.
- The device's screen timeout reads back as it was before the run.
- A finding names its evidence: the slope, the sample range, the log line.
- Compare against the last soak of the previous release; a slope that doubled is a regression even under the limit.
