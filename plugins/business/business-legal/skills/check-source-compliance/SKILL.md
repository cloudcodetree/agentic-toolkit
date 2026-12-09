---
name: check-source-compliance
description: Run the legal and technical pre-flight for a new data source or third-party API and return go or no-go. Use when about to build a connector, scraper or integration for a source the project has not used before, or when a source's access tier or terms have changed.
---

# Check source compliance

A connector that breaks a source's terms or ignores its limits is a liability, not a feature. This check runs before any code is written.

## When to use

- Before building a connector, scraper or integration for a new source.
- When an existing source changes its terms, its API tiers or its robots file.
- When the project starts using a source's data in a new way.

## Inputs

- The source, and the exact data wanted from it.
- What the project will do with the data: display, store, combine, resell, train on.
- Past decisions on sources, from wherever the project records them.

## Steps

1. **Access model.** Is there an official API or bulk feed? If yes, use it, and record its auth model, limits, permitted use and attribution rules. If the only route is scraping, stop here until step 2 is settled.
2. **Terms.** Fetch and read the terms of service and any developer terms. Is automated access permitted? Is there a limit on storing, reusing or combining the data? Quote the clause.
3. **Robots and access controls.** Read the robots file for the target paths. Note any login wall, bot check or signed request. Getting around one is a no-go.
4. **Rate limits and quotas.** Record them. The connector must encode them: a cap, a backoff, no retry storm, no request per row.
5. **Data rights.** Can the project store titles, text, images and prices? Can it build a derived dataset? What attribution is owed, and where must it show?
6. **Personal data.** Does the source carry personal data? Plan to avoid it, or to store the minimum, with a deletion path.
7. **Cost.** Call costs and quota tiers at the planned volume.
8. Rate each item green, yellow or red, with the clause or fact behind it.
9. For anything yellow or red, ask the `legal-counsel` agent. If it is not available, treat yellow as no-go until a person decides.
10. Record the outcome where the project keeps decisions, with the date the terms were read.

## Output

```
Source: <name>
Verdict: go | no-go

| Item | Rating | Clause or fact | What the connector must do |
|---|---|---|---|
```

Then the links to the governing terms, and the date each was read.

## Checks

- Every rating quotes a clause or states a fact with its source.
- The terms were fetched in this session, not recalled.
- A scrape-only source has an explicit decision on record, not an assumption.
- The limits in the table are the limits the connector's code will enforce.
