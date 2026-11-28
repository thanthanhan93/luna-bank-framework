# 0046: The bank protocol owns dispatch routing and model choice

- **Status:** accepted 2026-11-28
- **Date:** 2026-11-28
- **Source:** decision of the user 2026-11-28 ("đồng ý đề xuất!"); backlog items `clarify-delegation-ownership`, `choose-models-by-task`; amends [0045](0045-orchestrator-picks-per-unit-effort.md)

## Context

In claude session `0151a8fb` (2026-11-28) the owner said "delegate task to opencode planner 5p3-flash"; the session spawned two in-session Claude subagents on `opus` and `sonnet`, then picked a model off the `Models` table because it had done well on an earlier thinker turn.
Three texts claimed the routing decision and none reached that run:
- poteto-mode `SKILL.md` Subagents: any subagent inside a playbook step is `pstack:poteto-agent`.
- `prompts/pstack/orca.md`: Orca only when the preset sends a role to another CLI; loaded in five playbooks only, never in an investigation turn, and blind to a CLI the user names.
- `prompts/agents/lead.md`: every unit through Orca, even on the lead's own CLI.
Model choice had no gate: poteto-mode "raise one step for the hardest or subtlest work" and `orca.md:11` let a session upsize on its own judgment.

## Decision

- `prompts/protocol/protocol.md` `## Dispatch` owns the routing rule: target CLI = the one the user names, else the role's `Presets` column; same CLI → in-session subagent, another CLI → Orca worker, item lead → its own Orca session per item.
- The same section owns model choice: start from the role's `Models` cell; another model or effort above `default effort` needs a reason from the current task, recorded as a `DEFAULT:` comment. Upsizing stays allowed.
- `prompts/pstack/orca.md` keeps only Orca mechanics and its step anchors; `prompts/pstack/bank.md` and `prompts/agents/lead.md` point to the protocol section.
- pstack skills stay unmodified; no fork.

## Consequences

- The rule reaches every session that loads the protocol, including turns no extension playbook matches.
- The protocol text overrides the poteto-mode default where they disagree; that relies on the owner-rules precedence line in `prompts/pstack/bank.md`, not on editing pstack.
- Protocol grows ~600 chars; the session-start ceiling test fixture in `bin/feature/check.test.mjs` was rebalanced for it.
- No check sees the model a session passes at dispatch; the recorded `DEFAULT:` reason is the only audit trail.

## Alternatives considered

- **Bank rule:** reaches every session, but rules hold behaviour, not the routing table that `orca.md` and `lead.md` must point to.
- **Extend `orca.md` only:** never loads in investigation turns, where the failure happened.
- **Override poteto-mode `SKILL.md`:** reaches every poteto run, but costs a resync on each pstack upgrade; held back while protocol precedence works.
- **Split Orca mechanics into a skill:** deferred to a later PR, after measuring that the skill loads reliably (skill descriptions are over the listing budget).
