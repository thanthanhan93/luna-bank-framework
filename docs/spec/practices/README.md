# Practices: eval, diagnosis and design review

## Purpose

These practices serve `docs/goals.md` § Framework by measuring behaviour, finding causes and recording design decisions.

## Terms

Shared backlog terms are defined in `prompts/protocol/glossary.md`.
A diagnosis identifies the first place a failure occurred; an eval measures behaviour; a design review settles how a change should work.

## Owners

- `prompts/protocol/backlog.md` § Backlog item format: fix-item fields.
- `docs/policies/prompt-standards.md` § Testing prompt changes: suggested eval per change and comparison rules.
- `prompts/protocol/backlog.md` § Backlog item format: item Notes `Settled:` and `Rejected:`.
- `prompts/bots/bot.md` § Owner settles a decision or a text and `prompts/commands/lead/SKILL.md` step 2: a settled design choice whose wording later work must keep is written to its repo `docs/` owner, by the bot in its own PR or by the lead in the item's PR.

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
| affected cases | normal | compare old and new under the same run conditions and classify failures | - | prompt: docs/policies/prompt-standards.md § Testing prompt changes |
| failed case | a failure occurs | classify it as definition, check, infrastructure or flaky | infrastructure failures are rerun | prompt: docs/policies/prompt-standards.md § Testing prompt changes |

### Diagnosis

**Trigger/Input**: a repeated symptom or an audit finding requiring a fix; occurrence evidence.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| fix item | normal | the item records `Cause: <path:line or PR n>` and `catchable: yes\|no` before closure, per `prompts/protocol/backlog.md` § Backlog item format | - | prompt: prompts/protocol/backlog.md § Backlog item format |
| fix item | either field missing at `backlog done` | stderr warns and the item still closes | missing evidence remains missing | test: bin/feature/work/backlog.test.mjs "backlog done: a kind fix item without Cause: or catchable: warns on stderr and still closes; with both it is silent" |
| fix item | either field missing at backlog sync | warning; merged item still closes | missing evidence remains missing | test: bin/feature/work/backlog-sync.test.mjs "sync: a merged kind fix item without Cause: adds a warn line; a kind fix item with both stays quiet" |

### Design review

**Trigger/Input**: a design question or a finding requiring a design change; the goal, current behaviour and candidate options.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| settled choice | normal | the item Notes record `Settled:` and each `Rejected:` option; wording later work must keep is written to its repo `docs/` owner, by the bot in its own PR or by the lead in the item's PR | - | prompt: prompts/protocol/backlog.md § Backlog item format; prompt: prompts/bots/bot.md § Owner settles a decision or a text; prompt: prompts/commands/lead/SKILL.md step 2 |
| choice | not settled | the item Notes hold no `Settled:` line for it | the choice remains open | prompt: prompts/protocol/backlog.md § Backlog item format |

## Invariants

| Invariant | Proven by |
|---|---|
| A fix-item cause and catchability are retained in the item. | prompt: prompts/protocol/backlog.md § Backlog item format |
| The wording of a settled design choice that later work must keep has one owner in repo `docs/`. | prompt: prompts/bots/bot.md § Owner settles a decision or a text; prompt: prompts/commands/lead/SKILL.md step 2 |

## Reference

- `docs/spec/audit/README.md`: audit questions and data.
- `docs/spec/memory/eval.md`: memory eval contract.

## Open

### Code versus intent

None found.

### Undecided

None.
