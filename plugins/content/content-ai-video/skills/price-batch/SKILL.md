---
name: price-batch
description: Price a batch of paid image or video generations against the live balance and the project's floor, pick the cheapest setting that meets the need, and return APPROVED, WARN-THEN-APPROVE or HOLD. Use when about to storyboard, keyframe, motion-test, animate or train a character reference.
---

# Price batch

## When to use

- Before any batch that calls the image generation tool or the video generation tool.
- Before training a character reference.
- When a role asks for a costlier setting than the need seems to require.

## Inputs

- The tool sheet, default `production/tools.md`. Paths are defaults; `.claude/content-ai-video.json` overrides them.
- The floor: `budget.floor` in `.claude/content-ai-video.json`. Default: the cost of one clip at the default video setting, so one re-render is always possible.
- The batch: phase, shot IDs, tier per shot, takes per shot.
- `script/shots.md` status and the latest continuity verdict.

## Steps

1. Read the tool sheet. If it is missing, stop. Ask the human for each tier's tool, setting and unit cost, and the balance and cost commands. Write the sheet before any spend.
2. Read the balance now with the sheet's balance command. A number from earlier in the session does not count. If the tool has no balance command, ask the human for the figure and mark it "reported".
3. Confirm the unit cost with the sheet's cost command. If there is none, use the sheet figure and mark it "sheet, unverified".
4. Right-size each shot. Use the cheapest tier that answers the shot's question:
   - Composition: sketch tier.
   - Character still: still with trained character reference.
   - Place, prop or insert: still from reference image.
   - Placing a plate into a scene: blend tier.
   - One change to a good frame: single-attribute edit.
   - Does it move: proxy video.
   - Final: default video. Motion-critical video only for beats that need it.
5. Count jobs. Add select batches (for example 4 takes for a handedness-critical frame) and one expected re-roll per 5 jobs on video tiers.
6. Total = sum of jobs x unit cost. Projected = balance minus total.
7. Check the upstream gate for the phase:
   - Storyboard: kit verified.
   - Keyframes: `BOARD-PASS` and animatic approved.
   - Proxy video: `KEY-PASS` or `BOARD-PASS`.
   - Final video: `MOTION-PASS`, or `KEY-PASS` with an agreed motion-test skip.
   - Training: a locked, human-approved front face.
8. Decide:
   - APPROVED: gate met and projected at or above the floor.
   - WARN-THEN-APPROVE: gate met, projected below the floor but at or above zero. Needs the human's explicit yes.
   - HOLD: gate not met, or projected below zero.
9. On HOLD for money, propose the trade: fewer shots (load-bearing first), a cheaper tier, or a top-up.
10. Split a batch that would cross the floor mid-run into ordered sub-batches.

## Output

```
BATCH: <phase> | <shot IDs>
| Shot | Tier | Tool setting | Takes | Unit cost | Subtotal |
Unit cost source: live | sheet, unverified
Total: <n> | Balance: <now> (live | reported) -> <after> | Floor: <n>
Upstream gate: met | missing: <shot IDs>
VERDICT: APPROVED | WARN-THEN-APPROVE | HOLD: <what is missing>
Trade (on HOLD): <option> costs <what the film loses>
```

Record the verdict and balance in the state doc.

## Checks

- The balance was read in this step, not recalled.
- Every row names a tier, and no row uses a costlier tier than its need.
- Select takes and re-rolls are counted.
- No final video row lacks a continuity PASS.
- A WARN-THEN-APPROVE did not proceed without the human's yes.
