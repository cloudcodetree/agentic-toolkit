---
name: check-license-and-terms
description: Check a change against the project's licence and third-party obligations using a tripwire register. Use when a change adds a dependency or a bundled asset, touches code that calls a third-party API, changes what telemetry sends, adds an app permission, or alters marketing copy about another company.
---

# Check licence and terms

Obligations are easy to honour on the day you read them and easy to break six months later. A tripwire register ties each obligation to the kind of change that can break it.

## When to use

- A new dependency, or a version bump that changes a licence.
- A new binary asset: audio, images, fonts, models, data files.
- A change to code that calls a third-party API, or a new endpoint of that API.
- A new telemetry event, SDK or app permission.
- Copy, a logo or a store listing that mentions another company.

## Inputs

- The diff.
- The project's own licence, and whether part of the code is under a different licence.
- The tripwire register, if the project keeps one. The project's CLAUDE.md says where. If there is none, create one from the table below.

## Steps

1. List which tripwires the diff touches.

   | Tripwire | Obligation to check |
   |---|---|
   | Dependency manifest or vendored code | The licence is compatible with the project's licence, and its licence file stays in the tree |
   | Proprietary and open parts in one repository | Nothing copyleft links into the proprietary part |
   | Binary asset added | The project made it, or its licence allows shipping it. The licence text sits beside the files and the credit is shown |
   | Third-party API call added or changed | The endpoint is in the tier the project is entitled to |
   | Storing or serving third-party data | The terms allow it. No server-side mirror, preload or re-hosting unless they do |
   | A surface that shows third-party content | Required attribution, names, metadata and licence tags are preserved |
   | Loop that fetches per row or per card | It stays inside the documented rate limit, with a budget and no retry storm |
   | API keys | Only publishable keys are embedded. Secret keys are never read, compiled in or logged |
   | Marketing copy, logo, store listing | No implied partnership, endorsement or certification without written approval. Brand assets used as their guidelines allow |
   | Telemetry event, SDK or permission | The privacy policy and each store's data declaration still describe exactly what is sent |

2. For each touched tripwire, open the governing text and quote the clause.
3. Give each dependency or asset a verdict: `PASS`, `FAIL` or `NEEDS LAWYER`, quoting its licence file.
4. Judge content fetched at run time apart from code and assets that ship. Different rules apply.
5. A component that conflicts with a store's or a licence's terms is dropped. Do not design a way around it.
6. Where a mechanical check exists (a licence scanner, a permission allowlist), run it. Where one could exist, say so.
7. When a tripwire fires and the answer is not obvious, stop. Quote the clause to the owner and record their decision.

## Output

```
| Tripwire | Component | Verdict | Clause quoted | Action |
|---|---|---|---|---|
```

Then any new tripwire the register should gain.

## Checks

- Every verdict quotes text you opened in this session.
- No `NEEDS LAWYER` item was shipped on a guess.
- The register is updated when the diff adds a new kind of obligation.
- The privacy policy and store declarations match what the build sends.
