---
description: Run a production from premise to final cut through every phase in order, stopping for the human at every gate.
argument-hint: "[premise or title]"
---

Make a video, from premise to final cut: $ARGUMENTS

If empty, ask the human for a title and a one-line premise.

Paths are defaults; `.claude/content-ai-video.json` overrides them. Read `production/state.md` first. If it shows a phase in progress, resume at that phase instead of starting over.

Governing rules for the whole run:
- Anchor, don't describe. Kit first.
- Catch every error in sketches and stills. Never pay for video to find a problem.
- Every paid batch gets a `price-batch` verdict first.
- Every phase ends at a gate. Report the gate, then wait for the human's go. Never auto-advance.
- A red gate loops back to the cheapest phase that can fix it.

Run these in order. Each step follows its command's steps and gate.

1. `/content-ai-video:write-script`: story, shot list, anchor index. No spend.
2. `/content-ai-video:build-kit`: lock and verify every anchor. Training spend needs the human's yes.
3. `/content-ai-video:storyboard`: sketch panels, then a continuity review of the board.
4. `/content-ai-video:animatic`: pacing gate. Costs nothing.
5. `/content-ai-video:keyframes`: anchored stills, then a continuity review. The last cheap gate before video.
6. `/content-ai-video:motion-test`: pose tests, then proxies only where needed.
7. `/content-ai-video:animate`: final clips, load-bearing first, behind the hard budget gate, then the motion continuity pass.
8. `/content-ai-video:assemble`: rough cut, gap report, final cut on sign-off.

After each gate, have the `content-ai-video:bible-keeper` agent update the state doc: phase, gate result, balance, next step. The state doc is the next session's source of truth.

Report after each phase:

```
PHASE <n>/8: <name> | GATE: open | closed
Produced: <files>
Spent this phase: <amount> | balance: <n> (floor <n>)
Blocking: <item> -> <owner>
Next: <command>. Waiting for your go.
```
