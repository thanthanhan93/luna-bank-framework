# Practices: eval, diagnosis and design review

## Purpose

These practices serve `docs/goals.md` § Framework by measuring behaviour, finding causes and recording design decisions.

## Terms

Shared backlog terms are defined in `prompts/protocol/glossary.md`.
A diagnosis identifies the first place a failure occurred; an eval measures behaviour; a design review settles how a change should work.

## Owners

- `prompts/protocol/backlog.md` § Backlog item format: fix-item fields.
- `docs/policies/design-standards.md` § Testing prompt changes: eval rung and comparison.
- `prompts/skills/utility/project-standard/SKILL.md` § ADR: when an ADR is needed.
- The `redesign` and `settle-decision` skills: design option and decision workflows.

## Interfaces

- **Reads**: goals, audit findings, failure evidence, current behaviour and design options.
- **Writes**: eval results, a fix item and its cause, or a recorded decision and an ADR when needed.
- **Audit**: uses eval results and fix-item causes; its contract is `docs/spec/audit/README.md`.
- **Memory eval**: case selection, execution and output are in `docs/spec/memory/eval.md`.

## Steps

### Eval

**Trigger/Input**: a success line needs a measurement or an agent-behaviour change needs evaluation; affected cases and a control.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| affected cases | normal | compare old and new under the same run conditions and classify failures | - | prompt: docs/policies/design-standards.md § Testing prompt changes |
| failed case | a failure occurs | classify it as definition, check, infrastructure or flaky | infrastructure failures are rerun | prompt: docs/policies/design-standards.md § Testing prompt changes |

### Diagnosis

**Trigger/Input**: a repeated symptom or an audit finding requiring a fix; occurrence evidence.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| fix item | normal | the item records `Cause: <path:line or PR n>` and `catchable: yes\|no` before closure, per `prompts/protocol/backlog.md` § Backlog item format | - | prompt: prompts/protocol/backlog.md § Backlog item format |
| fix item | either field missing at `backlog done` | stderr warns and the item still closes | missing evidence remains missing | test: bin/feature/backlog.test.mjs "backlog done: a kind fix item without Cause: or catchable: warns on stderr and still closes; with both it is silent" |
| fix item | either field missing at backlog sync | warning; merged item still closes | missing evidence remains missing | test: bin/feature/backlog-sync.test.mjs "sync: a merged kind fix item without Cause: adds a warn line; a kind fix item with both stays quiet" |

### Design review

**Trigger/Input**: a design question or a finding requiring a design change; the goal, current behaviour and candidate options.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| design question | normal | options are evaluated against the user's goal using the `redesign` skill | - | none |
| settled choice | normal | the `settle-decision` skill records the choice and whether an ADR is needed before dependent spec edits | - | none |
| choice | not settled | no decision is recorded as settled | the question remains open | none |

## Invariants

| Invariant | Proven by |
|---|---|
| A fix-item cause and catchability are retained in the item. | prompt: prompts/protocol/backlog.md § Backlog item format |
| The owner chooses the design. | none |

## Reference

- `docs/spec/audit/README.md`: audit questions and data.
- `docs/spec/memory/eval.md`: memory eval contract.

## Open

### Code versus intent

None found.

### Undecided

None.
