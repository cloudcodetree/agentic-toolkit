---
description: Generate the sketch storyboard for the shots in scope, then run a continuity review on it. Keyframes stay blocked until every panel passes.
argument-hint: "[act or shot-ID range, e.g. ACT1 or ACT1_S01-S08; default all]"
---

Storyboard scope: $ARGUMENTS (default: every shot in `script/shots.md`).

Paths are defaults; `.claude/content-ai-video.json` overrides them.

1. Check preconditions. Stop and name the missing one:
   - The state doc says "Kit: LOCKED". Otherwise run `/content-ai-video:build-kit`.
   - `script/shots.md` lists the shots in scope with IDs and prompts. Otherwise run `/content-ai-video:write-script`.
2. Have the `content-ai-video:line-producer` agent price the board with `price-batch`. Proceed on APPROVED, or on WARN-THEN-APPROVE with the human's yes.
3. Have the `content-ai-video:storyboard-artist` agent run `generate-storyboard` for the scope.
4. Run the continuity review: have the `content-ai-video:continuity-supervisor` agent run `check-continuity` in storyboard mode on every panel in scope.
5. For each CHANGES REQUESTED or UNCERTAIN, send the shot ID and fix back to the storyboard-artist. Re-roll only those panels. Re-run the continuity review on them. Never mirror-flip a panel.
6. Set `BOARD-PASS` on each shot the supervisor passed.
7. Gate: every shot in scope has `BOARD-PASS`. Have the `content-ai-video:showrunner` agent present the board (`storyboard/index.html`) to the human and wait for approval.
8. On approval, have the `content-ai-video:bible-keeper` agent record the cleared shots and spend in the state doc.

Report:

```
STORYBOARD: gate open | closed
Panels: <n>/<n> | BOARD-PASS: <n>
Blocking: <shot ID>: <defect> -> <fix>
Spent: <amount> | balance: <n>
Sheet: storyboard/index.html
Next: /content-ai-video:animatic
```
