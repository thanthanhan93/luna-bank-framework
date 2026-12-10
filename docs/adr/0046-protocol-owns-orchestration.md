# 0046: The bank protocol owns orchestration; pstack runs playbooks, adapters only point

- **Status:** accepted 2026-11-28 (implementation in progress: backlog `clarify-delegation-ownership`, `choose-models-by-task`); amended by [2026-12-06-prompt-layer-boundaries](../proposals/2026-12-06-prompt-layer-boundaries.md) and [0047](0047-subagent-first-unit-dispatch.md)
- **Date:** 2026-11-28
- **Source:** decisions of the user 2026-11-28 ("đồng ý đề xuất!"; "orchestration h mình tập trung cho protocol, adapter chỉ điều hướng + thay đổi model, còn role cũng sẽ theo protocol cho orchestration"; "preset sẽ là 1 reference ... trong protocol"; no fork, no edit of community skills); amends [0045](0045-orchestrator-picks-per-unit-effort.md)

## Context

In claude session `0151a8fb` (2026-11-28) the owner said "delegate task to opencode planner 5p3-flash"; the session spawned two in-session Claude subagents on `opus` and `sonnet`, then picked a model off the `Models` table because it had done well on an earlier thinker turn.
The root cause was ownership, not wording: three texts each claimed the delegate decision and none reached that run.
- poteto-mode `SKILL.md` Subagents: any subagent inside a playbook step is `pstack:poteto-agent`.
- `prompts/pstack/orca.md`: Orca only when the preset sends a role to another CLI; loaded in five playbooks only, never in an investigation turn, blind to a CLI the user names.
- `prompts/agents/lead.md`: every unit through Orca, even on the lead's own CLI.
Model choice had no owner either: poteto-mode "raise one step for the hardest or subtlest work" and `orca.md:11` let a session upsize on its own judgment.

## Decision

Orchestration decisions have one owner, the bank protocol; every other layer either runs work or points to it.

| Layer | Files | Owns | Never owns |
|-|-|-|-|
| pstack | the plugin, pinned by `prompts/pstack/version` | playbook flow and its quality | bank-specific routing; we never fork it or edit its skills |
| Adapter | `prompts/pstack/bank.md`, `prompts/pstack/orca.md` | replacing a pstack step's wording (`Replace`/`In`) so the step points to the protocol; Orca mechanics (flags per CLI, worker spec, role registration, quota) | any routing or model decision; a command role's steps (dispatcher, lead, brainstormer: `prompts/commands/`) |
| Model data | `prompts/pstack/models.md`, rendered into the pstack sheets by `bank setup` | model per pstack role and CLI, effort ladders, `default effort`, `session hook` | rules for choosing |
| Protocol | `prompts/protocol/protocol.md` `## Dispatch` plus a dispatch reference in `${BANK_REF}` | presets, the role registry, target CLI, subagent or Orca session, starting model, the evidence a deviation needs | model data |
| Role | `prompts/agents/*.md` | how one role works and judges | orchestration steps; a dispatching role (lead) points to the protocol |

Rules the protocol states:
- Target CLI = the CLI or agent the user names, else the role's `Presets` column.
- Same CLI as the session → in-session subagent; another CLI → Orca worker; an item lead → its own Orca session per item.
- Start from the role's `Models` cell; another model or effort above `default effort` needs a reason from the current task (another task's result is none), recorded as a `DEFAULT:` comment. Upsizing stays allowed.

The protocol wins over a conflicting pstack default through the owner-rules precedence line in `prompts/pstack/bank.md`, not by editing pstack.
Overriding one file of pstack (poteto-mode `SKILL.md` only, rest of the plugin untouched) is the next step only if a smoke proves precedence fails.

## Consequences

- The decision reaches every session that loads the protocol, including turns no extension playbook matches; worker roles do not load it and do not dispatch (guard `no-nested-subagent`).
- Presets and the role registry move out of `prompts/pstack/models.md` into a protocol reference loaded at dispatch time (`docs/policies/prompt-standards.md`: a one-moment instruction lives in the prompt loaded then); `bin/entity/pstack-models.mjs` and `bank check` read them from there.
- `orca.md` shrinks toward mechanics plus step anchors; a later split of the mechanics into a skill stays open once skill loading is measured.
- No check sees the model a session passes at dispatch; the `DEFAULT:` reason is the only audit trail.
- First smoke (2026-11-28, haiku tier, sandbox without the `orchestration` skill or pstack) did not change routing: the model read "opencode planner 5p3-flash" as a missing agent name, not a CLI. The reference must name the CLIs and how a model or provider name maps to one.

## Alternatives considered

- **Fork pstack or edit its skills:** full reach, but a resync on every upgrade; rejected by the owner.
- **Bank rule:** reaches every session, but rules hold behaviour, not the routing table that adapters and roles must point to.
- **Extend `orca.md` only:** never loads in investigation turns, where the failure happened.
- **Split `models.md` into four files (preset, effort, model, agent):** effort ladders and `default effort` render into the same pstack sheet as models, so splitting them adds a join without a new reader; two owners (pstack data, protocol reference) match the readers.
- **Name the reference `orchestration.md`:** collides with the Orca `orchestration` skill the routing text names.
