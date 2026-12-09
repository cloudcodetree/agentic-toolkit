---
description: Run the continuity review gate on kit plates, storyboard panels, keyframes or clips and report a per-shot verdict with fixes and owners.
argument-hint: "[kit | storyboard | keyframes | clips] [optional shot-ID glob, e.g. ACT1_S0*]; default keyframes"
---

Run the continuity review on: $ARGUMENTS (default: keyframes, all shots in scope).

Paths are defaults; `.claude/content-ai-video.json` overrides them. The default verdict is CHANGES REQUESTED until the evidence says clean.

1. Read `production/state.md`, `script/shots.md` and `kit/manifest.md`. Unless the mode is kit, confirm "Kit: LOCKED". If not, stop: the review cannot run without a locked kit.
2. Pick the frames:
   - kit: new or flagged files in `kit/`.
   - storyboard: `storyboard/<shot-id>.png`.
   - keyframes: `keyframes/<shot-id>.png`.
   - clips: `video/<shot-id>.*`.
   Filter by the glob if given.
3. Rebuild the contact sheet for that set so neighbors sit side by side. Report its path and the image count.
4. Have the `content-ai-video:continuity-supervisor` agent run `check-continuity` in that mode on every frame. It opens each frame with its kit plate and neighbors.
5. Route each CHANGES REQUESTED or UNCERTAIN by shot ID with its fix:
   - Staging or logic in a panel: `content-ai-video:storyboard-artist`.
   - Frame defect in a keyframe: `content-ai-video:keyframe-artist`.
   - Wrong anchor: `content-ai-video:character-designer` or `content-ai-video:location-designer`.
   - Clip defect: `content-ai-video:motion-supervisor`, or the keyframe-artist when the source frame is wrong.
6. Set `BOARD-PASS`, `KEY-PASS` or `CLIP-PASS` on passing shots in `script/shots.md`. Leave failing shots unchanged.
7. Add any recurring bias the supervisor found to the tool sheet's bias list.

Gate: open only when every frame in scope is PASS, with no UNCERTAIN left. On open, tell the `content-ai-video:line-producer` agent which shots are now eligible to spend on. On closed, stop. Fixing in stills is cheap; fixing in video is not.

Report:

```
DAILIES <mode>: gate open | closed
PASS: <n>/<n>
| Shot | Verdict | Axis | Fix | Owner |
Recurring: <defect> from <setting or pattern>
Sheet: <path> (<n> images)
```
