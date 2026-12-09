---
description: Render final clips from approved keyframes, load-bearing shots first, behind a hard budget gate, then run the motion continuity pass.
argument-hint: "[shot IDs or all; default every MOTION-PASS shot]"
---

Animate scope: $ARGUMENTS (default: every shot with `MOTION-PASS` or a recorded motion-test skip).

Paths are defaults; `.claude/content-ai-video.json` overrides them. This is the most expensive phase.

1. Read `production/state.md`, `script/shots.md`, the tool sheet and the ledger. Build the queue from the scope. Drop any shot without `MOTION-PASS` or a recorded skip, and name it.
2. Have the `content-ai-video:showrunner` agent rank the queue: load-bearing shots first (opening, signature beat, close). Never animate every shot by reflex.
3. Have the `content-ai-video:line-producer` agent run the hard gate with `price-batch`: fresh balance, live unit cost, whole-batch math, floor check. No render starts without APPROVED, or WARN-THEN-APPROVE plus the human's yes. On HOLD, show the trade and ask the human to pick.
4. Have the `content-ai-video:motion-supervisor` agent run `render-shot` per approved shot in ranked order. Each job runs in the background. Record every job ID in the state doc so a later turn can resume polling.
5. For effect beats, render a small batch and select the take that reads.
6. Run the continuity review in clips mode: have the `content-ai-video:continuity-supervisor` agent run `check-continuity` on each finished clip. A wrong hand or eyeline sends the keyframe back. Never mirror-flip.
7. Set `CLIP-PASS` on passing clips.
8. Have the line-producer reconcile the ledger against the plan.
9. Have the `content-ai-video:bible-keeper` agent record animated shots, polling job IDs, bounces and the new balance in the state doc.

Gate: every shot in scope has `CLIP-PASS`, or the human accepted a cut-down scope. Still polling counts as open work, not a pass.

Report:

```
ANIMATE: gate open | closed
| Shot | Setting | Job ID | Status | Clip | Cost |
Polling: <job IDs>
Bounced: <shot ID>: <reason> -> <owner>
Spent: <amount> | balance: <n> (floor <n>)
Ledger: matches plan | drift: <detail>
Next: /content-ai-video:assemble
```
