---
name: trim-claude-md
description: Review and trim a CLAUDE.md to what belongs there - exact commands, invariants with their reason, gotchas and pointers - and move or delete the rest. Runs a checker, sorts every line into keep, move, harden or delete, and applies the change only after the user approves the diff. Use when a CLAUDE.md is long, ignored or stale, or asked to review, audit or shorten it.
---

# Trim a CLAUDE.md

A CLAUDE.md is advice read at the start of a session, and each extra line weakens the rest. Keep only project facts Claude cannot learn by reading the code.

## When to use

- A CLAUDE.md passes 100 lines, or Claude keeps ignoring a rule in it.
- The user asks to review, audit, clean up or shorten it.
- After a migration, a stack change or a model change.
- The `set-up-claude-code` skill found an existing CLAUDE.md.

## Inputs

- The file. Default: `CLAUDE.md` in the project root, then `.claude/CLAUDE.md`.
- `ai-setup-check-md` from this plugin's `bin/`.
- The project's settings, to know which guards and deny rules already enforce what.

## Steps

1. Run `ai-setup-check-md <file>`. Keep its findings: they are the floor, not the whole review.
2. Read the file once, start to end. Sort every line into one bucket:
   - Keep: an exact command (build, test, one test, lint, format, type-check, run), an invariant with its reason or the check that holds it, a gotcha, a decision not visible in the repo, a pointer to a deeper doc, a done-condition.
   - Move:
     - A rule for one area: `.claude/rules/<area>.md` with a `paths:` list.
     - A procedure: a skill.
     - History and dates: the decision log. Keep the rule, drop the story.
     - Machine or personal notes: `CLAUDE.local.md`.
     - Rules shared with other tools: `AGENTS.md`, imported with `@AGENTS.md`.
   - Harden: a rule that must never break but nothing enforces. Name the hook setting or permission deny rule that would. If the `quality-guardrails` plugin is enabled and already enforces it, the line goes.
   - Delete: anything Claude learns by reading the code (layout trees, file lists, stack descriptions), generic advice, repeated lines, stale paths.
3. Rewrite what stays in plain words. No capitals for emphasis, no persona, no jokes. One rule per line. Keep the owner and date notes the team wants as HTML comments: they are stripped before Claude reads the file.
4. Keep anything that must hold mid-task in the root file or a hook. Path-scoped rules may drop out of context after compaction.
5. Show the user the plan: line counts before and after, the moves with destinations, the hardening suggestions, then the full diff of CLAUDE.md.
6. On approval, write the new CLAUDE.md and each destination file. Never overwrite a destination that exists: add to it and show that diff too. Write no hook and no permission rule here; list them for the user.
7. Run `ai-setup-check-md` again.

## Output

```
CLAUDE.md: 240 -> 78 lines
Keep 61 | Move 54 | Harden 3 | Delete 122
Moves:
  UI house rules (31 lines) -> .claude/rules/ui.md (paths: src/ui/**)
  Release procedure (18 lines) -> skill: release
  Dated history (12 lines) -> docs/decisions.md
Harden:
  "never edit applied migrations" -> permission deny: Edit(/db/migrations/applied/**)
Check after: VERDICT: pass with fixes (2 minor)
```

Then the diff.

## Checks

- The new file is under 200 lines, and close to 100 or less.
- `ai-setup-check-md` reports no `major` finding.
- Every moved line exists at its destination. Nothing was deleted that is not derivable, generic, repeated or stale.
- Every exact command from the old file is still there or was proven stale.
