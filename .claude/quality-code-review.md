# Review rules for this repo

This repo is public. Every pushed commit and its message stays public for good, so a privacy finding is a blocker, never a nit.

## High risk

- **Private projects described without their names.** A stand-in that someone who knows the project would recognise: "an audio app and its phone twin", "a land-search data product", a table of one project's piece counts, its stack, client, revenue, metrics or plans. Report it as `fail`.
- **Examples taken from a real project.** A story beat, scene, character trait, case fact, product promise, data value or customer detail used as an example in a plugin piece, even reworded. Examples must be invented for the piece. Report it as `fail` when the example is that specific.
- **People.** A real person's name outside an `author` field, a commit trailer or a cited public source. A character from a film, show or book.
- **Paths and accounts.** A home folder path, a machine name, an account or project ID, an internal hostname.
- **Scraped material.** A long verbatim quote from a forum post, a user name from a scraped thread, or anything from `docs/research/raw-reddit/`.

## Not a finding

- Generic method, engineering practice and tool names a piece is about (`git`, `adb`, Playwright).
- The author name in a plugin or marketplace manifest, and the LICENSE copyright line.
- The GitHub path `cloudcodetree/agentic-toolkit`.
