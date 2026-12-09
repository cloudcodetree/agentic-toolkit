---
name: render-shot
description: Animate one continuity-approved keyframe into a final clip with the video generation tool, submitting in the background, polling, downloading and logging. Use when, in the animate phase, a shot has passed its motion test and holds an approved budget verdict.
---

# Render shot

The expensive step. It runs only on approved frames, only after a budget verdict, and effects happen here as motion, never in the still.

## When to use

- The shot has `MOTION-PASS`, or `KEY-PASS` with a recorded motion-test skip.
- A budget verdict covers this shot.

## Inputs

- `keyframes/<shot-id>.png`, the shot row (duration, Camera column, `MOTION:` note), the working motion prompt from the motion test. Paths are defaults; `.claude/content-ai-video.json` overrides them.
- The tool sheet: default video setting, motion-critical setting, submit, status and download commands.

## Steps

1. Confirm approval in `script/shots.md` and the state doc. No approval: stop and hand the shot back to the continuity-supervisor.
2. Confirm the budget verdict is APPROVED, or WARN-THEN-APPROVE with the human's yes. Re-read the balance. If it is below this shot's cost or the floor, stop and warn.
3. Pick the setting. Default video for most shots. Motion-critical only for fast or complex action the default cannot hold.
4. Write the motion prompt: camera move, subject action, effect. Reuse the motion-test prompt when one worked. Examples:
   - `slow push in, the subject turns toward the window, curtains stir`
   - `static wide, steam rises from the cup and thins out`
   - `slow pan left, leaves settle as the wind drops`
5. Never describe or change the face, hands, marks, wardrobe or set. The keyframe carries them.
6. Submit in the background. Record the job ID in the state doc. Never block on a synchronous wait.
7. Poll with the status command at a sensible interval. On a failed or refused job, reword the motion prompt or reselect the keyframe and resubmit.
8. Download to `video/<shot-id>.<ext>`.
9. Append a ledger line to `production/generations.jsonl`:
   `{"time","phase":"animate","shot","tool","setting","cost","job","local_path","prompt","source_frame"}`
10. Watch the clip. Check identity, hand, wardrobe, set and eyeline survive, and the effect reads. Set Status to `CLIP` and send it to the continuity-supervisor for the motion pass.

For a batch, run step 6 per shot, each in its own background job. Re-read the balance every few submissions.

## Output

```
SHOT <id>: video/<id>.<ext> | setting <s> | job <id> | <dur>s | cost <n>
Self-check: identity ok | hand ok | effect reads | <issue>
Balance after: <n> (floor <n>)
```

## Checks

- The clip exists, plays, and matches the shot's duration.
- The first frame matches the approved keyframe.
- No mirror-flip anywhere. A wrong hand or eyeline sends the keyframe back.
- A ledger line exists for every submitted job, including failed ones.
- The balance never crossed the floor without the human's yes.
