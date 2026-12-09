---
name: run-motion-test
description: Prove a shot's action and camera move on cheap proxies (a stepped pose test, then a low-res proxy clip if needed) before any final video render. Use when keyframes have passed continuity, for every shot with real action or a camera move.
---

# Run motion test

Never render final motion to find out whether a shot works. Test the key poses first, then a cheap proxy clip only if the question needs real motion. Climb only as far as the shot's risk requires.

## When to use

- The shot has `KEY-PASS` and has action or a camera move.
- A final clip failed because the motion did not read.

Pure holds may skip this with the showrunner's agreement. Record the skip in the state doc.

## Inputs

- The shot row (Camera column, `MOTION:` note, duration), its panel and keyframe. Paths are defaults; `.claude/content-ai-video.json` overrides them.
- The tool sheet: sketch tier and proxy video tier.
- A budget verdict from `price-batch` for any proxy video.

## Steps

1. Write the question the test must answer, for example "does the turn read before the hand lands?" or "does the crane move reveal the room?".
2. Tier A, pose test, for action and blocking questions:
   1. Generate 2 to 4 key-pose sketches on the sketch tier: start, turn or contact, end. Same framing; only the action changes.
   2. File them as `motion-test/<shot-id>/pose-<n>.png`.
   3. Play them stepped with the `build-animatic` page at a fixed hold of about 0.4 seconds.
   4. Judge whether the action reads and the timing is right. Fix poses here.
3. Tier B, proxy clip, for camera, physics or "does it move" questions:
   1. Get an APPROVED budget verdict for the proxy batch.
   2. Render on the proxy video tier at low resolution from the panel or the keyframe. Never the final setting.
   3. Write the motion prompt as movement only: camera, action, effect.
   4. Submit in the background, record the job ID, poll. Never block on a synchronous wait.
   5. File as `motion-test/<shot-id>.<ext>`. Append a ledger line with phase "motion-test".
   6. Ask the editor to string proxy clips into a moving animatic when several shots are tested.
4. Gate with the showrunner and human:
   - Motion reads: set Status to `MOTION-PASS`. The shot is cleared for a final render.
   - It does not: fix at the cheapest tier (re-pose, re-time, re-prompt) and test again.
5. Record the verdict, the tier reached and the motion prompt that worked in the state doc.

## Output

```
| Shot | Question | Tier reached | Verdict | Working motion prompt | Cost |
Cleared for final: <shot IDs>
Kicked back: <shot ID>: <what did not read> -> <fix>
```

## Checks

- Every shot with action or a camera move has a verdict or a recorded skip.
- No proxy clip used the final video setting.
- No shot reached `MOTION-PASS` on a motion problem "to be fixed in the final render".
- The working motion prompt is saved for `render-shot` to reuse.
