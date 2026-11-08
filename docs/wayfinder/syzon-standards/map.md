---
label: wayfinder:map
---
# Map: Syzon standards, round 2

## Destination

An approved proposal that records adopt, adapt or skip, with its evidence, for each Syzon candidate in `rules/`, `subagent/` and `skill-audit/`.
Each adopted candidate carries the table of line edits a later PR applies.
Nothing is edited on this map: agent files, skills, rules and CLAUDE.md change only after the proposal is approved.

## Notes

- Item: discuss-syzon-standards-round-2
- Source: `syzon-system/extracted/` in the main checkout (gitignored, not in this worktree); read it by absolute path `/Users/than.an/workspace/luna-bank-framework/syzon-system/extracted/`.
- Success is measured in this order: correctness of the outcome (a wrong fix shipped, a finding inflated or dropped, a file lost), then tokens, then the user's attention.
- Evidence bar: adopt only on a measurement on our system, or a Syzon measurement whose conditions carry over (same model family, same task class).
  A candidate backed only by an incident or an assertion needs a matching incident in our logs or transcripts first; none found means "unmeasured hypothesis" and a backlog item, not the proposal.
- Objectivity (user 2026-11-05 "tôi ko muốn bạn bias bảo hệ thống chung ta hay hơn, phải khách quan"): every agent brief carries this, and every candidate is graded by evidence strength, not by whether we already have something similar.
- Change by replacing or removing lines; a new line is allowed only when the same file loses or merges another.
- Round 1 decisions stand (`docs/proposals/2026-11-05-subagent-management.md`); reopen one only on a contradiction.
- Skills to consult: `grilling`, `domain-modeling`; `editing-agent-files` and `writing-for-agents` before drafting any prompt edit.
- Tracker: local markdown, this folder; one file per ticket; `blocked-by` and `priority` in frontmatter.

## Decisions so far

- [Our incidents matching Syzon's](02-our-matching-incidents.md): no work lost to whole-tree git commands; repeated failures were subagents looping on a wrong brief, not fixes the user saw fail.
- [Bug diagnosis on opus](03-bug-diagnosis-on-opus.md): adopt; read-only diagnosis runs in the L band via `researcher`; the model table and refs move to `subagent-delegation` as their one owner.
- [Fresh-context re-derive](05-fresh-context-rederive.md): skip; no incident of Syzon's shape and no measurement (user 2026-11-06).
- [Whole-tree git commands](06-whole-tree-git-commands.md): skip; no incident of ours and no shared-repo condition (user 2026-11-06).

## Not yet specified

- Whether a measured critic change also needs an eval case, and which.

## Out of scope

- Syzon `memory/` and `hooks-kit/` (user 2026-11-05 "lần này tập trung vào rules + sugbent + audit skills").
- Per-task permission labels (`Ai làm`), three plan tiers, effort-tiered workers, the core-instincts list: our equivalents exist (system prompt, `discussion-mode`, rules with the four-condition gate) and Syzon backs these with assertions only.
- Curate agents (backlog `fix-curate-agent-failures`).
- [Does our critic inflate findings](01-does-our-critic-inflate.md) and [Critic changes](04-critic-changes.md): the one measurement attempt was hard-coded, so there is no evidence our critic inflates; skipped (user 2026-11-05 "vậy chưa rõ thì mình bỏ qua").
- The 2026-11-01 Syzon carry list: dropped with its backlog item, wrong direction (user 2026-11-05).
