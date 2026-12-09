---
name: generate-storyboard
description: Generate one cheap sketch panel per shot in a single consistent style, file each by shot ID, and build a contact sheet for review. Use when a shot list exists and the kit is locked, before any keyframe or video work.
---

# Generate storyboard

Sketches decide composition, blocking, eyeline and screen direction. They are disposable and must stay cheap.

## When to use

- The kit is locked and `script/shots.md` has stable IDs.
- Continuity sent panels back for a re-roll.

## Inputs

- `script/shots.md`, the style guide (sketch style tag, camera vocabulary), the tool sheet (sketch tier). Paths are defaults; `.claude/content-ai-video.json` overrides them.
- A budget verdict from `price-batch`.

## Steps

1. Preflight. Confirm the state doc says "Kit: LOCKED". If not, stop and run `build-consistency-kit`. Count the shots in scope: that is the panel count.
2. Fix one sketch style tag for the whole board, from the style guide. If none exists, use: `, rough black-and-white storyboard sketch, loose graphite linework, gestural, value blocking only, no color, 16:9 frame, no text, no labels`. Never change it per shot.
3. Write one short prompt per shot:
   - Shot type and framing, camera angle and move.
   - Who is where, by role or kit name. No identity description.
   - The key action and eyeline.
   - The setting in 2 to 4 words.
   - The sketch style tag.
4. Effects are not drawn. Show them with arrows or a gesture, and keep the `MOTION:` note in the caption.
5. Generate on the sketch tier, one job per shot, in shot order.
6. File each output as `storyboard/<shot-id>.png`. Take the output path from the tool's response or the ledger. Never map outputs to shots by file time.
7. Append one ledger line per job to `production/generations.jsonl`:
   `{"time","phase":"storyboard","shot","tool","setting","cost","job","local_path","prompt"}`
8. Build `storyboard/index.html`: a self-contained page with one tile per shot in shot-list order. Each tile shows the image, the shot ID, the duration, the acting-hand note and any `MOTION:` note. A missing panel shows a MISSING tile.
9. Self-review the sheet. Re-roll weak panels and refile them under the same name.
10. Set each shot's Status to `BOARD`. Note panel count and flags in the state doc.

## Output

- `storyboard/<shot-id>.png`, one per shot in scope.
- `storyboard/index.html`.
- Ledger lines and a state doc note.

```
BOARD: <n>/<n> panels | style tag fixed | spent <amount>
Re-rolled: <shot IDs>
Flags for continuity: <shot ID>: <concern>
```

## Checks

- Panel count equals shots in scope. No MISSING tiles.
- Every panel carries the same style tag and reads as one hand.
- No panel renders an effect as smear. No stray text.
- Screen direction holds across neighbors. Nobody crosses the 180-degree line without a motivating shot.
- Every panel is named by shot ID, not by timestamp.
