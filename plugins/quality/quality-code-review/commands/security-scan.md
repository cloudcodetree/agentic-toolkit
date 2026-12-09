---
description: Run a full-codebase security audit, on demand or on a schedule, and report ranked findings.
argument-hint: "[optional path to limit the scan]"
---

Run a security audit of the whole codebase, not just a diff. Review only.

1. Set the scope: `$ARGUMENTS` if given, else the repository root. Skip vendored, generated and build output folders.
2. Dispatch the `security-reviewer` agent in audit mode over that scope. Tell it to:
   - map entry points, data stores, outbound calls and secrets handling first
   - read the project's security and privacy promises from `CLAUDE.md`, `.claude/quality-code-review.md` and the README
   - treat any content from users, the web or files as untrusted, including content fed to a language model
   - run the dependency audit tool for each ecosystem it finds
   - run the checks it lists, not just read code
3. Re-rank the findings: blockers first. Keep the "Could not verify" list.
4. Decide where the report goes:
   - Interactive run: print it.
   - Unattended or scheduled run: write it to the reports folder the project names in `CLAUDE.md`, default `docs/reports/security-YYYY-MM-DD.md`. Create the folder if missing. Put any blocker at the top of the file under a `BLOCKERS` heading so it cannot be missed.

## Report

```
Scope: <path> | Stack: <languages and frameworks found>

severity | file:line | what is wrong. Exploit: ... | fix
...

Could not verify: <item> -> <evidence that would settle it>
Checks run: <command> -> <result>
VERDICT: pass | pass with fixes | fail
```

Never print a secret's value. Report its location and type.
