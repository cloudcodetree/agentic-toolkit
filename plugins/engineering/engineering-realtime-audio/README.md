# engineering-realtime-audio

Review real-time audio and signal-processing code for safety and correctness. The pieces carry concrete rules: nothing that blocks, allocates or locks on the audio thread, denormals, clipping and gain staging, sample-rate and buffer-size assumptions, click-free parameter changes, latency accounting, and numerical checks for pitch and analysis code. One agent reviews performance controls for stage use. The rules are tool-neutral and apply to native code, plugins and web audio.

```
claude plugin install engineering-realtime-audio@agentic-toolkit
```

## Pieces

| Piece | Use |
|---|---|
| `agents/dsp-reviewer.md` | Review a diff or files for audio-thread safety, numerics, latency and analysis correctness. |
| `agents/stage-control-reviewer.md` | Review a perform screen, footswitch map or preset editor for live use. |
| `skills/review-realtime-audio` | The full rule set and method for writing or reviewing real-time audio code. |
| `commands/review-audio-code.md` | Run the reviewers on named files or the current diff. |

## Setup

- No install steps. The reviewers read the project's CLAUDE.md or audio notes for its threading protocol, supported sample rates and tolerances. Without them they apply the defaults in the skill and say so.
- Reviewers use `git diff` when no files are named, so run them inside a git repository or name the files.
- A device, an offline render or unit tests let the reviewers verify instead of infer. List how to run them in CLAUDE.md.
