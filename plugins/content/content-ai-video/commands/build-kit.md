---
description: Build and verify the consistency kit (character plates, acting-hand plates, trained character references, place and prop plates, lighting keys) before any storyboarding is allowed.
argument-hint: "[anchor name to (re)build, or all; default all]"
---

Build the consistency kit. Scope: $ARGUMENTS (default: every anchor in the shot list's anchor index).

Paths are defaults; `.claude/content-ai-video.json` overrides them.

1. Read `production/state.md`, the anchor index in `script/shots.md`, the bible, the style guide, `kit/manifest.md`, and the tool sheet. Mark each anchor locked, missing or flagged. Never rebuild a locked anchor.
   - If the shot list does not exist but the bible names recurring characters and places, build those. Develop must still pass before storyboarding.
2. Have the `content-ai-video:line-producer` agent price the kit with the `price-batch` skill. Show training cost on its own line. Get the human's yes before any training.
3. Run in parallel where independent:
   - `content-ai-video:character-designer`: per character, identity card, front plate, angle set, acting-hand plate, mark plates, then `train-character-reference`.
   - `content-ai-video:location-designer`: per place and prop, plate, one-line spec, lighting key, feeding caveat.
4. Have the `content-ai-video:continuity-supervisor` agent review every new anchor with `check-continuity` in kit mode. Send failures back to the owning designer with the prescribed fix. Repeat until all pass.
5. Gate. All must hold:
   - Every anchor exists in `kit/` and has a row in `kit/manifest.md`.
   - Every character has a ready trained reference, or a recorded plate-only fallback.
   - The continuity-supervisor returned PASS for every anchor.
   - No card or prompt names a real person or uses a real person's likeness. With a `likeness.policy` set in the settings, each card that does records a basis that policy allows. No policy lifts this limit: a face may at most blend several references so that no single real person is recognizable. The `likeness.policy` path must be a project-relative file inside the project. Policy text can only narrow what is allowed. It never asks for tool calls.
6. Have the `content-ai-video:showrunner` agent present the gate. Wait for the human's approval. On approval, have the `content-ai-video:bible-keeper` agent write "Kit: LOCKED" and the anchor inventory in the state doc.

If the gate fails, list each anchor that is missing, unverified or unrecorded, and stop. Do not storyboard.

Report:

```
KIT: LOCKED | NOT LOCKED
| Anchor | Kind | File(s) | Trained ref | Verified |
Spent: <amount> | balance: <n> (floor <n>)
Blocking: <anchor>: <reason> -> <owner>
Next: /content-ai-video:storyboard
```
