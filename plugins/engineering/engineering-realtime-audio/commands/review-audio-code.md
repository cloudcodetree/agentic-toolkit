---
description: Review real-time audio and DSP code for audio-thread safety, numerics, click-free control, latency and analysis correctness.
argument-hint: [files, directories or a focus such as "pitch" or "callback"]
---

Review audio and DSP code with the `dsp-reviewer` agent.

Focus: $ARGUMENTS

1. Decide the target. Use the files or focus given above. If none were given, use the unstaged diff from `git diff`, then the staged diff. If both are empty, say so and stop.
2. Start the `dsp-reviewer` agent with the target, and tell it to read the project's CLAUDE.md or audio notes first.
3. Ask it to cover the audio thread, buffers, denormals, clipping and gain, sample rate and block size, click-free parameters, latency, and pitch or analysis correctness.
4. If the target includes a performance control surface, such as a footswitch map, a perform screen or a scene editor, also start the `stage-control-reviewer` agent on those files.
5. Merge the results. Sort by severity, then by file.

Report:

```
severity | file:line | what is wrong | fix
...
Not verified: <what needs a device, a render or a listener>
VERDICT: pass | pass with fixes | fail
```

Lead with the finding most likely to glitch, crash or lie on a live signal.
