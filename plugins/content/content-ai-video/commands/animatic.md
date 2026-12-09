---
description: Cut the approved storyboard to timing and review pacing before any keyframe spend.
argument-hint: "[act or shot-ID range; default all]"
---

Build and review the animatic for: $ARGUMENTS (default: the whole board).

Paths are defaults; `.claude/content-ai-video.json` overrides them.

1. Check that every shot in scope has `BOARD-PASS`. If not, stop and run `/content-ai-video:storyboard`.
2. Have the `content-ai-video:editor` agent run `build-animatic`: durations from `script/shots.md`, then `storyboard/animatic.html`.
3. Tell the human the file path and ask them to watch it as a sequence with the showrunner's notes.
4. Have the editor and the `content-ai-video:showrunner` agent judge pacing, dead air, order, and whether the open, signature beat and close land. List findings by shot ID.
5. Gate with the human:
   - The cut works: record "Animatic: approved" and the runtime in the state doc.
   - It does not: send the findings back to the storyboard. Re-time, reorder, add or cut panels. Rebuild and review again. Never carry a pacing problem into paid keyframes.

Report:

```
ANIMATIC: approved | rework
Runtime: <m:ss> vs target <m:ss>
Findings: <shot ID>: <finding> -> <fix>
File: storyboard/animatic.html
Next: /content-ai-video:keyframes
```
