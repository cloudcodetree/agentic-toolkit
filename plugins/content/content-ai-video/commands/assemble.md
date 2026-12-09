---
description: Sequence approved clips into a review player and a cut in shot-list order, report gaps and runtime, and write the final cut only when nothing is missing.
argument-hint: "[act or shot-ID range; default the whole picture]"
---

Assemble scope: $ARGUMENTS (default: the whole picture).

Paths are defaults; `.claude/content-ai-video.json` overrides them. Assembly is local and spends nothing.

1. Read `production/state.md` (grade intent, runtime target), `script/shots.md`, and the ledger.
2. Have the `content-ai-video:editor` agent run `assemble-cut` for the scope: classify every slot, build `cut/rough-cut.html`, concatenate present-approved clips to `cut/rough-cut.mp4`.
3. Tell the human the player path and ask them to watch it.
4. Route issues by shot ID:
   - Missing or unapproved clip: `content-ai-video:motion-supervisor`, cost to `content-ai-video:line-producer`.
   - Wrong screen direction or hand: `content-ai-video:continuity-supervisor`. Never mirror-flip.
   - Grade inconsistency across a cut: `content-ai-video:cinematographer`.
5. Have the `content-ai-video:bible-keeper` agent write the shot order, runtime and gaps to the state doc.
6. Gate. All must hold:
   - Every slot in scope is present-approved.
   - The cut plays end to end with clean joins.
   - Runtime is on target, or the human accepts the difference.
   - No grade or continuity issue is open.
7. Have the `content-ai-video:showrunner` agent present the cut and wait for the human's sign-off. On sign-off, have the editor write `cut/final-cut.mp4`, and have the bible-keeper record what shipped, what is open, and lessons for the next production.

If the gate fails, stop. Do not write the final cut.

Report:

```
ASSEMBLE: gate open | closed
Slots: <n> present-approved / <n> unapproved / <n> missing
Runtime: <m:ss> vs target <m:ss>
Blocking: <shot ID>: <issue> -> <owner>
Files: cut/rough-cut.html, cut/rough-cut.mp4[, cut/final-cut.mp4]
```
