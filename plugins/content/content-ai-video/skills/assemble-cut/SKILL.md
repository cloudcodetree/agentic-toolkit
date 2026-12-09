---
name: assemble-cut
description: Sequence approved clips into a review player and a single cut in shot-list order, re-encoding to one format, and report every gap, unapproved shot and runtime miss. Use when clips have passed continuity and the picture needs a rough cut or final cut.
---

# Assemble cut

Order comes from the shot list, never from file time. Assembly is local and spends nothing.

## When to use

- Clips exist in `video/` and some or all have `CLIP-PASS`.
- A re-render landed and the cut needs rebuilding.
- The picture is locked and needs the final file.

## Inputs

- `script/shots.md` (order, durations), `video/`, the ledger, the state doc (approvals, grade intent, runtime target). Paths are defaults; `.claude/content-ai-video.json` overrides them.
- `ffmpeg` and `ffprobe` on the path. If missing, build the player only and report that the concat could not run.

## Steps

1. Read the shot IDs in table order. That is the cut order.
2. Map each shot to its clip. Use the ledger's `local_path` for phase "animate", then confirm the file exists.
3. Classify each slot: present-approved (`CLIP-PASS`), present-unapproved, or missing.
4. Write `cut/rough-cut.html`, a self-contained player that:
   - Lists every shot in the shot list, present or not.
   - Plays present-approved clips in order and auto-advances.
   - Shows shot ID, duration and a MISSING or UNAPPROVED badge on gap slots.
   - Holds a black card with the shot ID for a gap's duration, so runtime stays honest.
5. Build `cut/concat-list.txt` from present-approved clips only, in shot order:
   `file '../video/<shot-id>.mp4'`
6. Concatenate, re-encoding to one format so clips from different settings splice clean:

   ```bash
   ffmpeg -f concat -safe 0 -i cut/concat-list.txt \
     -vf "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,fps=24" \
     -c:v libx264 -crf 18 -pix_fmt yuv420p -c:a aac cut/rough-cut.mp4
   ```

   Take resolution and frame rate from the style guide when it sets them. Never assume a stream copy works.
7. Measure: `ffprobe -v error -show_entries format=duration -of csv=p=0 cut/rough-cut.mp4`.
8. Watch the cut. Flag any join that reads wrong: screen direction, eyeline, grade jump.
9. Write the gap report to the state doc. Name re-render needs by shot ID with owner.
10. Only when every slot is present-approved and runtime is on target, write `cut/final-cut.mp4` the same way.

## Output

```
CUT: <scope> | <n> present-approved / <n> unapproved / <n> missing
Runtime: <m:ss> vs target <m:ss> (<over | under | on target>)
| # | Shot | Dur | Status |
Reads wrong: <shot A> -> <shot B>: <issue> -> <owner>
Re-render: <shot ID>: <reason> -> motion-supervisor
Files: cut/rough-cut.html, cut/rough-cut.mp4
```

## Checks

- Player order and concat list match the shot list top to bottom.
- Every spliced clip is present-approved.
- The concat exited 0 and `ffprobe` reports a duration.
- No clip was mirror-flipped to patch a hand or screen direction.
- The final cut was not written while any gap remained.
