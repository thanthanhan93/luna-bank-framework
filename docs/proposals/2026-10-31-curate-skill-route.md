# Proposal: /curate routes moment-of-use lessons to learned skills

- **Status:** accepted 2026-10-31 ("cả 2 ok"); user chose 1A (extend the drafter) and 2A (full-body edits) 2026-10-31
- **Date:** 2026-10-31
- **Depends on:** [skills layer proposal](https://github.com/thanthanhan93/luna-bank-framework/blob/skills-layer-1030/docs/proposals/2026-10-30-skills-layer.md) (bank `skills/<scope>/<name>/SKILL.md`, `bank skills-sync`, skill frontmatter and description limits); build after it merges
- **Backlog:** `curate-skill-route-moment-of-use-lessons-reach-skills`

## Problem

The protocol says /curate routes a moment-of-use lesson to a skill edit or a new-skill proposal (`protocol/protocol.md:11`, `protocol/glossary.md:141`); the pipeline has no such route.
The drafter already recognises these lessons by rule condition 4 ("not demotable") but can only discard them as `skip: not-rule` (`agent-skills/curate/agents/curate-drafter.md:33`).
Apply accepts only `rules/` targets (`bin/curate-apply.mjs:83-94`), and the ledger only `rule|note` layers with `new|edit` on `rule` (`bin/curate-ledger.mjs:17,20`).
In the 2026-10-30 run, 5 of 15 lessons were skill-shaped and all were dropped: 3 `not-rule` skips ("demotable to a skill", one naming `implementer-brief`) and 2 `no-evidence` skips hinting "belongs in a skill" (`.cache/curate/20261030-185206-luna-bank-framework/drafts.json`).

## Goal

A moment-of-use lesson in a log reaches a learned skill in the bank through the same /curate run that drafts rules: drafted, shown as a diff, approved or declined by the user, and a declined skill is not proposed again.

## Decisions

**1A: the drafter picks the destination.**
The drafter keeps its one cross-batch grouping by root cause and gives each group one destination: a rule, a learned skill, or a skip.
A group whose trigger can be stated as a skill description line that fires at the right moment (rule condition 4 fails) goes to a skill instead of `skip: not-rule`.
`not-rule` stays for a lesson that is neither a rule nor a skill (no recurring moment, or nothing to do).
Rejected 1B (a separate skill drafter fed by `not-rule` skips): two agents could disagree on the destination, and one group would be split.

**Which skill.**
The drafter edits the learned skill whose `description` owns the moment; it drafts a new skill only when none does.
A system skill (`~/.agents/skills/`) or framework skill (`agent-skills/`) that owns the moment is never edited: if it already holds the lesson, skip as covered (`skip: no-evidence`, reason `covered by <skill>`); if not, the lesson goes to a learned skill whose `description` names that skill ("use with X").
A new skill also needs the ADR 0037 conditions: a recurring moment and enough content for a trigger description; a one-line lesson with no owner and no sibling lessons stays a skip.
Scope: by the trigger's recurrence domain, as for rules; a project skill loads through the session-start index.

**Inputs.**
`skills.txt` lists every skill with its owner: `bank:<scope>` (editable), `framework`, `system`; the bank skills come from `$MEMORY_BANK/skills/` (`bin/curate-inputs.mjs:64-67` today reads `agent-skills/` and `~/.claude/skills` only).
The drafter reads the body of a bank skill before editing it.

**2A: an edit stages the full new body.**
Same as a rule edit: the drafter stages the whole new `SKILL.md` body at `<run>/skills/<scope>/<name>/SKILL.md`, and `apply --show` shows `git diff --no-index` against the bank file (`bin/curate-apply.mjs:50-58`).
The drafter may merge or reword an existing line the lesson overlaps with; the user sees it in the diff.
Guard: `curate verify` warns when an edit removes more than half of the existing skill's lines.
`docs/spec/memory/curator.md:24` ("Edits are small itemized diffs") is corrected to the full-body behaviour for rules and skills.
Rejected 2B (append-only snippets): new apply code, and it cannot merge a lesson into the line it refines, so skills turn into lists.

**Draft schema.**
A skill entry in `drafts.json` is a draft entry with `target: skills/<scope>/<name>/SKILL.md` and one extra field `description` (≤250 characters); kind is derived as today (`NEW` or `EDIT` by file existence).
The staged body has no frontmatter; apply writes `name` (the folder), `description`, `source`, `created`, as `setFm` does for rules (`bin/curate-apply.mjs:167-195`).
An edit keeps `created` and appends the new quote to `source`, as for rules.
`verify` checks: target path shape, `name` = folder, `description` present and ≤250 characters, evidence quote present.

**Approval.**
Unchanged flow: `apply --show`, y/n/e per draft in batches, then `apply --yes ... --decline-reasons ...`.
The apply target guard admits `skills/<scope>/<name>/SKILL.md` besides `rules/`.
A new global skill takes effect next session through `bank skills-sync`; a project skill through the session-start index.

**Decision ledger.**
`layer` gains `skill`; `kind` `new|edit` is allowed on `rule` and `skill`; skill skips use `DRAFT_SKIPS`.
Declined skill drafts are recorded by apply (reason required, as for rules); drafter skips of skill groups by commit.
`inputs` writes a third slice, `decisions-skill.txt`, built by `sliceFor` like the others (90 days); the drafter gets it next to `decisions-rule.txt`.
A group matching a declined skill entry's root cause is still staged with `declined_before`, as for rules (`docs/spec/memory/curator.md:55`), so the user sees it was declined.

**Eval.**
Three drafter cases in `eval/curate-roles/cases.mjs`, each staging the skills it cites:
- `d-skill-new`: two lessons about one unowned moment produce one new skill draft.
- `d-skill-edit`: a lesson on a moment owned by a staged bank skill produces an edit of that skill, not a rule and not a new skill.
- `d-skill-system`: a lesson on a moment owned by a system skill that lacks it produces a learned skill, never an edit of the system skill.
Then one live smoke /curate run on real logs before merge.

## Changes

1. `agent-skills/curate/agents/curate-drafter.md`: destination choice, skill ownership rules, skill entry fields, staged path.
2. `bin/curate-inputs.mjs`: `skills.txt` with owner and bank skills; `decisions-skill.txt`.
3. `bin/curate-verify.mjs`: skill draft checks, half-deleted warning.
4. `bin/curate-apply.mjs`: `skills/` target guard, `setFm` for skills, decline recording with `layer: 'skill'`.
5. `bin/curate-ledger.mjs`, `bin/curate-commit.mjs`: `skill` layer, `new|edit` on skill, skill skips.
6. `agent-skills/curate/SKILL.md`, `docs/spec/memory/curator.md` (including line 24): the skill route.
7. Eval cases and tests.

## Deferred

- Writer `procedure` skips (`agent-skills/curate/agents/curate-writer.md:30`): a fact claim that is a procedure is dropped, not routed to a skill; the ledger has no `procedure` skip yet, so it waits for the first one.
