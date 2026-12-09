---
description: Prove each shot's action and camera move on cheap pose tests or proxy clips before any final render.
argument-hint: "[shot IDs, or load-bearing; default every KEY-PASS shot with action or a camera move]"
---

Motion-test scope: $ARGUMENTS (default: every shot with `KEY-PASS` that has action or a camera move).

Paths are defaults; `.claude/content-ai-video.json` overrides them.

1. Check that every shot in scope has `KEY-PASS`. If not, stop and run `/content-ai-video:keyframes`.
2. Have the `content-ai-video:motion-supervisor` agent list shots that need a test and shots that are pure holds. Have the `content-ai-video:showrunner` agent agree any skips. Record skips in the state doc.
3. Tier A for action questions: the motion-supervisor runs `run-motion-test` pose tests. These cost little. Run them freely.
4. Tier B only where the question needs real motion or a camera move:
   1. Have the `content-ai-video:line-producer` agent price the proxy batch with `price-batch`. Proceed on APPROVED, or WARN-THEN-APPROVE with the human's yes.
   2. The motion-supervisor renders proxies in the background on the proxy tier, never the final setting.
   3. Have the `content-ai-video:editor` agent string proxies into a moving animatic.
5. Review with the human. Motion reads: set `MOTION-PASS`. It does not: fix at the cheapest tier and test again.
6. Have the `content-ai-video:bible-keeper` agent record verdicts, working motion prompts and spend in the state doc.

Gate: every shot in scope has `MOTION-PASS` or a recorded skip. Only those shots may get a final render.

Report:

```
MOTION TEST: gate open | closed
| Shot | Tier | Verdict | Working motion prompt |
Skipped (holds): <shot IDs>
Kicked back: <shot ID>: <what did not read>
Spent: <amount> | balance: <n>
Next: /content-ai-video:animate
```
