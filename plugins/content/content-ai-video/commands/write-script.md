---
description: Develop the story: logline, three-act outline and a bible-consistent shot list that names every anchor the kit must lock. No generation, no spend.
argument-hint: "[premise or title; omit to refine the existing script]"
---

Run the Develop phase for: $ARGUMENTS

Paths are defaults; `.claude/content-ai-video.json` overrides them. Nothing is generated and nothing is spent in this phase.

1. Read `production/state.md`, the bible, the style guide, the project's CLAUDE.md, `kit/manifest.md` if present, and any existing `script/story.md` and `script/shots.md`. If `$ARGUMENTS` is empty and no script exists, ask the human for a premise.
2. Have the `content-ai-video:showrunner` agent set direction: what the piece is about, the emotional arc, the one image the audience leaves with, the runtime target (default 2 to 3 minutes, 20 to 30 shots), and the definition of done.
3. Ask the human the load-bearing open questions, one at a time: who appears, the ending, the one moment that breaks the color rule. Do not invent canon.
4. Have the `content-ai-video:screenwriter` agent write or revise the logline and outline in `script/story.md`.
5. Have the `content-ai-video:bible-keeper` agent vet the outline against the bible. Loop steps 4 and 5 until it returns canon clear. New facts go into the bible first.
6. Have the screenwriter write `script/shots.md` in its documented table format, with `MOTION:`, `HAND:` and `NEEDS KIT:` notes and the anchor index.
7. Have the bible-keeper vet the shot list. Have the `content-ai-video:cinematographer` agent fill the Camera column and confirm the style tag. Create the style guide first if it is missing.
8. Gate. All must hold:
   - A one-sentence logline exists.
   - The outline is canon clear.
   - Every shot has an ID, type, duration, camera move, action and eyeline, and a prompt that cites anchors instead of describing them.
   - Shot count fits the runtime target.
   - The anchor index lists every recurring character, place and prop.
9. Have the showrunner present the gate. Wait for the human's approval. On approval, have the bible-keeper record "Develop: done" and the anchor list in the state doc.

Report:

```
DEVELOP: gate open | closed
Logline: <sentence>
Shots: <n> | runtime <m:ss> vs target
Anchors to lock: <characters> | <places> | <props>
Open questions: <list or none>
Next: /content-ai-video:build-kit
```
