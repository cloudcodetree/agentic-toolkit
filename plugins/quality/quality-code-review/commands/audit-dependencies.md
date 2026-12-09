---
description: Audit the project's dependencies for known advisories, staleness and licence risk, and recommend upgrades.
argument-hint: "[optional ecosystem or manifest path]"
---

Audit the project's dependencies. Review only. Change no manifest or lockfile.

1. Find every manifest and lockfile: package, Python, Rust, Go, JVM, Ruby and others. Limit to `$ARGUMENTS` if given.
2. List direct dependencies with their pinned versions. Note any manifest with no lockfile.
3. Run the ecosystem's own audit tool where one is installed, for example `npm audit --json`, `pip-audit`, `cargo audit` or `govulncheck ./...`. Do not install anything. If a tool is missing, say so and name the install command.
4. For each direct dependency, check:
   - known advisories, from the audit tool, or a web search when a search tool is available
   - staleness: major versions behind, last release date, archived or unmaintained
   - licence fit against the project's licence, for example a strong copyleft licence in a permissive project
   - lockfile integrity: the lockfile matches the manifest
5. For anything that looks risky beyond the audit output, dispatch the `security-reviewer` agent on how the package is used.
6. For each issue, recommend an upgrade or replacement and flag breaking changes from the changelog.
7. Decide where the report goes:
   - Interactive run: print it.
   - Unattended or scheduled run: write it to the reports folder the project names in `CLAUDE.md`, default `docs/reports/deps-YYYY-MM-DD.md`, blockers first.

## Report

```
Ecosystems: <list> | Direct deps: <n> | Tools run: <list> | Tools missing: <list>

severity | manifest:line | package@version: what is wrong | upgrade to or replace with, breaking: yes or no
...

VERDICT: pass | pass with fixes | fail
```

`blocker` is a known exploitable advisory in a reachable path. `major` is an advisory with unclear reach, an unmaintained package, or a licence conflict. `minor` is staleness.
