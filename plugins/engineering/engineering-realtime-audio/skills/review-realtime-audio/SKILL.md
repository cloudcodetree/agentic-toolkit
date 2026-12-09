---
name: review-realtime-audio
description: Design, write or review real-time audio code against concrete rules for the audio thread, denormals, clipping, sample rate and buffer size, click-free parameters, latency and pitch or analysis numerics. Use whenever a change can affect sound, the audio callback, model or IR loading, or an analysis readout.
---

# Review real-time audio

## When to use

- A change touches the audio callback, a worklet, a DSP block or the chain order.
- A control changes a sound parameter, or a model or impulse response loads while audio runs.
- Code reports pitch, level, latency or CPU.

## Inputs

- The files or diff under review.
- The project's audio notes and threading protocol (CLAUDE.md, a realtime or audio doc). If none exist, use the rules below.
- A way to run: unit tests, an offline render or a device. If none exist, say what you could not verify.

## Steps

1. Trace the route from control gesture or async completion to the audio-thread read. Label each step control, worker, UI or audio thread.
2. Audio thread, all must hold:
   - No allocation or free, no lock or wait, no exception, no logging, no file or network call, no unbounded loop.
   - No container growth, string building or closure creation. In a script worklet, no per-block object or array creation.
   - No release of a last shared reference. The final destructor frees memory. Retire objects to another thread.
   - Cross-thread data goes by atomics, a single-producer single-consumer ring, or publish and retire with a grace period of one full block. Check lock-free, not just atomic.
   - Telemetry writes atomics and never waits on a reader.
   - Memory is touched before playback starts, not on first use.
3. Buffers:
   - Prepare buffers before playback. Never assume a fixed or power-of-two block. Block size can change between callbacks.
   - Loop to `min(frames, capacity)`.
   - Write or clear every output sample, including the tail of a short block and unused channels.
4. Denormals:
   - Set flush-to-zero and denormals-are-zero on every audio thread that runs float code, or add a tiny offset in feedback paths.
   - Check decaying tails: recursive filters, delay feedback, reverb, envelopes. A CPU spike as sound fades to silence is the sign.
   - Snap a smoothed value to its target once it is close. Do not let it decay forever.
5. Non-finite values:
   - Guard NaN and infinity where a divide, a log or a filter can produce one.
   - Reset state when one appears.
   - Clamp the final output. A single NaN in a feedback loop never leaves.
6. Gain staging and clipping:
   - Run in float with headroom. Convert and clip once, at the output.
   - Check unity gain at default settings.
   - Compare dry, wet and bypass at the same input and matched level. A valid mix can still drop perceived volume, cancel in phase or double the dry path.
   - Know the crossfade law. Equal-power for uncorrelated signals, linear for correlated. A linear fade of uncorrelated paths dips by about 3 dB.
   - Dimension: 20 log10 for amplitude, 10 log10 for power.
   - A nonlinearity needs oversampling or an alias check. Asymmetric ones need a DC blocker after.
   - Summing N sources needs headroom or a limiter placed deliberately.
7. Sample rate and block size:
   - Read the rate from the device or context at prepare time. Never hardcode 44100 or 48000.
   - Rebuild coefficients, delay lengths and smoothing times when the rate changes.
   - Hold times in seconds or milliseconds, convert at prepare.
8. Click-free control:
   - Smooth every audible parameter. A one-pole or linear ramp of about 5 to 50 ms, set in time, not samples. Per-block steps cause zipper noise.
   - Do not jump a delay time. It pitch-shifts. Ramp it or crossfade two taps.
   - Bypass, mute and routing changes crossfade.
   - Model and IR swaps run in the background, then crossfade or fade out and in. A failed or superseded load leaves the sounding chain untouched.
   - Async completions recheck identity and generation before they publish.
9. Latency:
   - Sum in frames, then convert: `ms = frames / rate * 1000`.
   - Terms: input buffer, output buffer, driver safety offset, lookahead, linear-phase FIR delay of `(taps - 1) / 2`, FFT block size, oversampling filters, analysis window.
   - Compensate where a dry path joins a processed one. A mismatch comb-filters.
   - Report latency to the host if the platform has a way to. Measure round trip with a loopback when hardware is available.
10. Pitch and analysis:
    - Hz to note: `note = 69 + 12 * log2(hz / a4)`. Cents: `1200 * log2(f / f_ref)`. The A4 reference is a setting, not 440 by assumption.
    - Frame length at least `2 * rate / f_min`, more for autocorrelation methods. FFT bin width is `rate / N`. Zero padding does not add resolution.
    - Window and remove DC before analysis. Gate on level before running a detector.
    - Gate on confidence. Unpitched, noisy, silent or distorted input must yield no pitch, never a nearest note.
    - Two simultaneous pitches must not collapse into one number.
    - Check octave errors. Use parabolic interpolation around the peak.
    - Smoothing and median filters add latency. Account for it where timing matters.
    - A stable range and an extreme range are separate values.
    - Run analysis on the audio thread, a worklet or a dedicated worker. Never on the UI thread, where dropped frames read as unstable pitch.
11. Prove it. Pick a test from this list and run it, or say it was not run:
    - Sine sweeps across the supported range, with error in cents.
    - Silence, white noise, clipped input and two-tone input through the analysis.
    - A render of the chain at several block sizes, 1 and an odd number included, and at two sample rates. Outputs must match within tolerance.
    - Parameter automation rendered to a file. Look for steps.
    - A long decay to silence with CPU timing.

## Output

Findings in the form `severity | file:line | what is wrong | fix`, then:

```
Signal path: <input> -> <block> -> ... -> <output>
Thread map: <function: thread>, ...
Tested: <fixture or source, block sizes, rate, route>
Unverified: <what needs a device or a listener>
```

## Checks

- Every audible control names the parameter or node behind it. If it has none, the control is a lie. Remove it.
- If the UI shows an order or arrangement the engine cannot process, the UI must not imply it.
- A loading state shows only while work runs. Distinguish live, cached, downloading, preparing, published, failed and superseded.
- The report separates what was measured from what only a person can judge by ear.
