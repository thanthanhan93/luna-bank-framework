# Pstack extension standards

Read this standard before changing a pstack extension, its installation, or an orchestration prompt that invokes pstack.

## Find the extension point

1. Read `prompts/pstack/version` and locate that version's installed `poteto-mode/SKILL.md` and relevant bundled playbook.
2. Trace when pstack loads the extension, which playbook it applies to, and which instruction owns the behavior you want to change.
3. State the outcome and the point in the run when the change must act.
4. Classify that point as a bundled playbook step, a rule in `poteto-mode/SKILL.md`, a routed skill, model configuration, or behavior outside pstack.
5. For a playbook step, use the extension contract in the installed `poteto-mode/SKILL.md` and anchor the change to the relevant bundled step.
6. If the change targets a rule outside playbook steps, verify that an extension can reach it before writing a prompt override.
7. If no supported extension point reaches the behavior, propose a pstack change or a tested adapter and state its maintenance cost.

## What each pstack file holds

Layer owners: `docs/adr/0046-protocol-owns-orchestration.md` (`Decision` table).

| File | Holds |
|-|-|
| `prompts/pstack/bank.md` | step patches that point a bundled playbook step to the bank protocol |
| `prompts/pstack/orca.md` | Orca mechanics any role runs the same way (flags per CLI, worker spec, run and worker starts, account switch steps) and step patches that route a bundled delegate to an Orca worker |
| `prompts/pstack/models.md` | model data per pstack role and CLI, effort ladders |

- A step one command role runs (dispatcher, lead, brainstormer) lives in its `prompts/commands/<role>/SKILL.md`; an orca mechanic names no role.
- A patch extends only a playbook a bank session runs; a playbook a command replaces is left out of `extends:`.

## Keep extensions reviewable

- Explain why the chosen extension point is reached in the target run; a valid anchor alone does not prove the extension loads.
- Put one change at the point where it acts, and cite the existing owner for definitions and lifecycle rules instead of copying them.
- When a new instruction replaces old behavior, remove or replace the competing instruction.
- When two systems track the same work, name the authoritative state and the rule for resolving differences.
- Keep the reason for a structural choice in an ADR, not in the extension prompt.

## Verify behavior

1. Run the installed pstack `check-playbooks.mjs` for changed playbooks; it checks anchors, not behavior.
2. Run Live smoke (`prompts/skills/evaluation/evaluate-prompt-change/`, `references/live-smoke.md`) with the pinned pstack version on each CLI where the behavior must hold, and report any CLI not tested.

The orchestration goal is in `docs/goals.md` under "orchestrate"; the behavior contract is in `docs/spec/orchestrate/README.md`.
