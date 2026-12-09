---
name: check-continuity
description: Check kit plates, storyboard panels, keyframes or clips against the locked kit and their neighboring shots on a fixed checklist, and return a per-shot verdict with the proper fix and owner. Use when a phase is about to advance, and as the gate before any frame is animated.
---

# Check continuity

Catch continuity errors in the cheap layers. This skill judges and prescribes. It never regenerates or edits a frame.

## When to use

- Kit mode: each new anchor before the kit locks.
- Storyboard mode: the board before the animatic.
- Keyframes mode: every keyframe before a motion test or render. Also as an artist's self-check.
- Clips mode: every clip before the cut.

## Inputs

- The frames in scope, `script/shots.md`, `kit/manifest.md`, `kit/characters/*.md`, the style guide, the tool sheet bias list, the ledger. Paths are defaults; `.claude/content-ai-video.json` overrides them.

## Steps

1. Build or open the contact sheet for the batch so neighbors sit side by side.
2. Per shot, open the frame, the kit plate it must match, the shot row, and the shots before and after. Never judge from memory.
3. Run the checklist. Storyboard mode runs items 5 to 9 and 12 only, plus staging logic. Identity is not judged on sketches.
   1. Acting hand: matches the card. Use the thumb test: palm down, fingers away from camera, a left hand shows its thumb on the right.
   2. Marks: tattoos and scars on the right side and region, right density, not mirrored, not missing, not invented.
   3. Identity: bone structure, eyes, complexion, hair match the plates. No drift from chained edits.
   4. Wardrobe: same garments through the scene. No undressing or costume swap between neighbors.
   5. Place and props: match their plates. Scale and material hold. A door keeps its hinge side through a sequence.
   6. Eyeline and screen direction: gazes, exits and entrances agree across the cut. No unmotivated 180-degree cross.
   7. Duplicates: exactly the intended count of each character. No clone in the background.
   8. Anatomy: finger count, joints, limbs, teeth, eyes.
   9. Stray text: no invented lettering, signage, watermark or glyphs.
   10. Style: lighting key, color rule and aspect match the style guide.
   11. Anchored, not described: the ledger prompt cites the anchor and does not re-describe it.
   12. Motion not in stills: no effect rendered as smear in a still.
4. Clips mode adds: identity, hand, wardrobe and eyeline survive the motion; the effect reads; no morphing; duration matches; the first frame matches the approved keyframe.
5. Prescribe the fix for each failure:
   - Wrong hand: derive from the hand plate, or batch and select. Never mirror-flip.
   - Identity drift: reset to base. Return to the liked source and apply the whole wishlist in one or two passes.
   - Re-described anchor: replace the prose with the kit reference.
   - Effect in a still: regenerate a clean still. Move the effect to a `MOTION:` note.
   - Tool bias (duplicate, wardrobe, inflated set, invented backdrop, lettering): re-roll with the counter phrase from the tool sheet.
   - Anatomy or text: regenerate. Never retouch a broken render into the pipeline.
6. When one defect recurs across shots, find the tool setting or prompt pattern in the ledger. Prescribe a recipe fix and add the counter phrase to the tool sheet bias list.

## Output

```
SHOT <id>: PASS | CHANGES REQUESTED | UNCERTAIN
severity | <frame path> | <shot id>: <axis>: <what you see> vs <plate> | <fix> -> <owner>
RECURRING: <defect> x<n>, from <setting or pattern> -> <recipe fix>
GATE: open | closed. Blocking: <shot IDs>
VERDICT: pass | pass with fixes | fail
```

Severity: blocker (wrong hand, wrong identity, duplicate, effect in still), major (wardrobe, place, eyeline, anatomy, text), minor (style drift a grade can absorb).

## Checks

- Every frame in scope was opened, with its plate and neighbors.
- Every non-PASS line names a fix and an owner.
- No fix prescribes a mirror-flip.
- The gate is open only when every shot is PASS.
- The calling command sets `BOARD-PASS`, `KEY-PASS` or `CLIP-PASS` only for PASS shots.
