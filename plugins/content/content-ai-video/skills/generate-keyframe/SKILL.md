---
name: generate-keyframe
description: Generate one clean photoreal keyframe for a shot, anchored to the locked kit, with the tier picked by shot type and the tool's biases countered, then file and self-verify it. Use when keyframing a shot, re-deriving a frame after a continuity note, or making a first frame for animation.
---

# Generate keyframe

One clean still per shot, anchored to the kit, ready for continuity review and then animation.

## When to use

- A shot has `BOARD-PASS` and the animatic is approved.
- Continuity asked for a frame to be re-derived.

## Inputs

- The shot row in `script/shots.md`, its approved panel, the style guide, the tool sheet with its bias list. Paths are defaults; `.claude/content-ai-video.json` overrides them.
- The anchors the shot cites, from `kit/manifest.md`.
- A budget verdict from `price-batch`.

## Steps

1. Confirm every anchor the shot cites exists and is verified in the manifest. If one is missing, stop and hand it to the kit designers.
2. Pick the tier by shot type:
   - A recurring face: still with trained character reference.
   - Hand, forearm or mark close-up: derive from the hand or mark plate, using the blend tier or the reference-image tier with the plate as input. Never set handedness by prose.
   - Establishing, wide, place or prop insert with no anchored face: reference-image tier with the place plate.
   - One fix to a frame you like: single-attribute edit.
3. Feed a place or prop plate as an image reference only when it is the subject. When a character stands in a doorway or set, use the plate's one-line spec in text plus the character reference.
4. Build the prompt:
   - Honor the panel's framing and eyeline.
   - Cite anchors by reference. Do not describe a face, hand, mark, place or prop.
   - Add the location's lighting key and the style tag.
   - Add the tool's bias counters, for example "fully clothed, <wardrobe from card>", "one person, no duplicate", "rear view, back to camera", "no lettering", negated backdrops.
   - Keep it a resting still. An effect in a `MOTION:` note stays out.
5. Submit. For long jobs, record the job ID and poll. Never block on a synchronous wait.
6. For a handedness-critical or uncertain shot, generate a batch of about 4. Show a contact sheet. Select by the thumb test: palm down, fingers away from camera, a left hand shows its thumb on the right. Never mirror-flip.
7. File the pick as `keyframes/<shot-id>.png`. Take the path from the tool output, never from file time.
8. Self-verify (below). On a failure, select another take, or reset to base: return to the liked source and apply the whole wishlist in one or two edit passes. Never chain more than three single-attribute edits.
9. Append a ledger line to `production/generations.jsonl`:
   `{"time","phase":"keyframe","shot","tool","setting","cost","job","local_path","prompt","anchors"}`
10. Set Status to `KEY`. Record the file and anchors in the state doc.

## Output

```
SHOT <id>: keyframes/<id>.png | tier <tier> | anchors <list> | takes <n> | cost <n>
Self-check: pass | <axis failed and action taken>
```

## Checks

- Identity matches the kit plates and trained reference.
- The acting hand matches the card. Mark density sits on the named side.
- Wardrobe, props, place and eyeline agree with the panel and the neighbors.
- One of each character. No stray text. Clean anatomy. No baked effect.
- Aspect and color match the style guide.
