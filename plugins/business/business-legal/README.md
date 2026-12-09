# business-legal

Legal risk review for software work, compliance built into the code, and discipline for stating legal information accurately. Everything here produces legal information, not legal advice. Each piece says when a licensed lawyer has to decide.

## Install

```
claude plugin install business-legal@agentic-toolkit
```

## Pieces

| Kind | Name | Use |
|---|---|---|
| Agent | `legal-counsel` | Risk read on a feature, data source, content use or contract, with the clause behind each concern |
| Agent | `trust-safety-reviewer` | Content policy, consent and age gates, and report, takedown and appeal paths for user or generated content |
| Agent | `compliance-engineer` | Builds per-source legal posture, runtime tier switches and the tests that prove them |
| Skill | `check-legal-claim` | Check a rule, deadline or number against its primary source before stating it |
| Skill | `check-source-compliance` | Go or no-go pre-flight for a new data source or third-party API |
| Skill | `check-license-and-terms` | Check a change against licences and third-party obligations with a tripwire register |
| Skill | `write-plain-legal-guide` | Write legal information for a non-lawyer under stress, as one sourced entry document |
| Skill | `review-legal-document` | Five independent adversarial reviews of a legal document before delivery |
| Command | `/business-legal:legal-review` | Run the right seats on a feature, diff or source and return one verdict |
| Workflow | `law-sweep` | Sweep every jurisdiction for laws that touch a product, then verify the ones that apply |

## Setup

None is required. The pieces read the project's CLAUDE.md to find:

- where decisions are recorded
- where legal notes or a knowledge base live, if the project keeps one
- the project's own licence
- a tripwire register, if one exists. `check-license-and-terms` creates one when it does not

## Notes

- `law-sweep` starts up to nine agents and uses web search. Run it on purpose, not by habit.
- `review-legal-document` starts five subagents.
- No piece here sends, files or accepts anything. They advise and report.
