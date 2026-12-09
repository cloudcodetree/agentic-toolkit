---
description: Render a step-by-step slide deck in a real browser, screenshot every step, and critique each against a layout checklist.
argument-hint: "<path/to/deck.html>"
---

Verify an animated step deck. Target: `$ARGUMENTS`

Schema checks and code review cannot see overlap, ragged alignment, clipping or dead space. Only rendered pixels can. A deck is not done until every step has been seen.

1. If the target is empty, ask which deck file. Read the project's CLAUDE.md for how decks expose steps. Default: a page global with `go(n)`, `next()`, `prev()` and a `steps` count, or a message that sets the step.
2. Find a browser tool: a browser MCP server if one is available, else a headless browser the project already uses. If none exists, say so and stop.
3. Open the deck at its native aspect ratio. Resize the viewport to match it, for example 1280 by 720 for a 16:9 stage, so there is no letterbox. Confirm the window ratio.
4. Read the step count.
5. Walk every step from 0 to the last. Go to the step, wait for its animation to finish, take a screenshot. Never sample a subset.
6. Critique each screenshot and write down defects with the step number:
   - Overlap: no text crosses other text, art, or the counter.
   - Alignment: shared baselines, aligned labels and captions, equal-height cells for mixed-height art.
   - Dead space: content is balanced between title and counter.
   - Clipping: nothing important is cut by the stage edge.
   - Legibility: every label has enough contrast.
   - Z-order: glows and backplates sit behind their subject.
   - Focus steps: non-highlighted items recede cleanly.
7. Check reverse navigation. Jump to the last step, go back two, and screenshot. Nothing may stay hidden, dimmed or doubled.
8. Fix, reload, and re-walk every affected step. Repeat until clean.
9. Write a preview image from the most representative step. Hide the controls first and confirm there is no letterbox.

Report:

```
deck: <path>   steps: <n>
defects found: <step | defect | fix>
reverse nav: ok | <problem>
preview: <path>
status: clean | <steps still failing>
```
