---
name: build-animatic
description: Cut the approved storyboard to timing as a self-playing animatic so pacing, order and rhythm are judged before any keyframe or video spend. Use when the board has passed continuity and keyframes have not started, or to play key-pose sketches stepped for a motion test.
---

# Build animatic

The animatic is the storyboard played in shot order, each panel held for its real duration. It answers one question: does the cut work? It costs nothing and is the cheapest place to fix the edit.

It tests pacing only. Motion is tested later by `run-motion-test`.

## When to use

- Every panel in scope has `BOARD-PASS`.
- A re-timed or reordered board needs a fresh cut.
- A motion test needs key poses played stepped.

## Inputs

- `storyboard/<shot-id>.png` and `script/shots.md` durations. Paths are defaults; `.claude/content-ai-video.json` overrides them.
- Optional scratch audio the project supplies.

## Steps

1. Confirm every panel in scope has `BOARD-PASS`. If not, stop and run the continuity review on the board.
2. Assign a duration per shot from the shot list. Defaults when unset: 3.5 seconds, flash cuts 1.3 seconds. The closing shot may run longer.
3. Write `storyboard/animatic.html`, a self-contained page that:
   - Holds a list of `{ id, src, seconds, note }` in shot-list order, editable at the top of the file.
   - Plays the panels full-frame, advancing on each duration.
   - Shows the shot ID, elapsed time and total runtime.
   - Has play, pause, previous, next and a scrubbable timeline.
   - Plays an optional audio track in sync if one is given.
4. For a stepped pose test, use the same page with the pose images and a fixed hold, for example 0.4 seconds.
5. Open the file in a browser. The editor, showrunner and human watch it as a sequence.
6. Judge, and note each finding by shot ID:
   - Pacing and dead air.
   - Shots that land too long or too short.
   - Order.
   - Whether the open, the signature beat and the close land.
7. Gate. The cut works: record approval in the state doc and advance to keyframes. It does not: return to the storyboard to re-time, reorder, add or cut panels, then rebuild.

## Output

- `storyboard/animatic.html`.
- A note in the state doc:

```
ANIMATIC: runtime <m:ss> vs target <m:ss> | verdict: approved | rework
- <shot ID>: <pacing finding> -> <fix>
```

## Checks

- The page plays end to end with no missing image.
- Order matches the shot list top to bottom.
- Total runtime shown matches the sum of durations.
- No pacing problem was passed forward to keyframes "to fix later".
