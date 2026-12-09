---
description: Generate clean photoreal keyframes anchored to the locked kit, then run a continuity review. No frame is animated until it passes.
argument-hint: "[shot ID, range, or all; default every shot with BOARD-PASS and no KEY-PASS]"
---

Keyframe scope: $ARGUMENTS (default: every shot with `BOARD-PASS` and no `KEY-PASS`).

Paths are defaults; `.claude/content-ai-video.json` overrides them.

1. Check preconditions. Stop and name the missing one:
   - "Kit: LOCKED" and "Animatic: approved" in the state doc.
   - Every shot in scope has `BOARD-PASS`.
   - Every anchor those shots cite is in `kit/manifest.md`. A missing anchor is `/content-ai-video:build-kit` work.
2. Have the `content-ai-video:line-producer` agent price the set with `price-batch`, including select batches for handedness-critical shots.
3. Have the `content-ai-video:cinematographer` agent review the prompts in scope for anchor re-description, baked effects and missing style tags.
4. Generate. For a handful of shots, have the `content-ai-video:keyframe-artist` agent run `generate-keyframe` per shot. For many shots, run the `keyframe-pass` workflow with `{ shots, budgetVerdict }`.
5. Have the keyframe-artist rebuild `keyframes/index.html`.
6. Run the continuity review: have the `content-ai-video:continuity-supervisor` agent run `check-continuity` in keyframes mode on every frame in scope, against the kit and the neighbors.
7. Send each failing shot back with its fix: frame defects to the keyframe-artist, anchor defects to the character-designer or location-designer, baked effects to the keyframe-artist with a `MOTION:` note. Reset to base instead of chaining edits. Never mirror-flip. Re-run the continuity review on fixed frames.
8. Set `KEY-PASS` on each shot the supervisor passed.
9. Gate: every shot in scope has `KEY-PASS`. Have the `content-ai-video:showrunner` agent present the sheet and wait for the human's approval. On approval, have the `content-ai-video:bible-keeper` agent record files, anchors and spend in the state doc.

Report:

```
KEYFRAMES: gate open | closed
KEY-PASS: <n>/<n>
Blocking: <shot ID>: <defect> -> <fix> -> <owner>
Spent: <amount> | balance: <n>
Sheet: keyframes/index.html
Next: /content-ai-video:motion-test
```
