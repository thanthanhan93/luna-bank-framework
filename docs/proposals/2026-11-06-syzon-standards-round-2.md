# Syzon standards, round 2

Status: adopt applied in this PR (user 2026-11-06 "làm adopt 1 nào"); the rest skipped
Backlog: `discuss-syzon-standards-round-2`
Map: `docs/wayfinder/syzon-standards/map.md` (tickets 01-06 hold each decision, its evidence and what is unchecked).

## Problem

Syzon's `rules/`, `subagent/` and `skill-audit/` carry candidate standards for our subagent routing, critic and debugging flow.
Each is graded by evidence strength, not by whether we already have something similar (user 2026-11-05 "phải khách quan").
Evidence bar: adopt only on a measurement on our system, or a Syzon measurement whose conditions carry over; an incident or an assertion alone needs a matching incident of ours first.

## Decisions

1. **Adopt: read-only bug diagnosis runs in the L band through `researcher`** (ticket 03).
   Syzon measured opus at effort medium against sonnet at effort high on three already-fixed bugs, blind grader: 12/12 against 10/12, one sonnet fix wrong in a way that would have shipped, opus about 1.8 times the cost (`rules/Model_Selection_Policy.md:33`).
   Same model family and task class carry over.
   Weaknesses: n=3, an opus grader, effort levels we do not set per agent, measured on Anthropic models and not through 9router.
   Revert if a later diagnosis A/B goes the other way; no backlog item to run it (user 2026-11-05).
   Applying the fix stays an `implementer` call in the M band.
2. **One owner for model choice: new skill `pick-model`** (ticket 03, user 2026-11-05 and 2026-11-06).
   `subagent-delegation` left the repo for the bank, so the band table moves to `agent-skills/pick-model/SKILL.md` with one row per band: tasks, Claude Code alias, opencode refs, 9router group.
   `orchestrate/references/models.md` is folded into the same file and deleted: its band lists duplicated the table, and a 20-line skill needs no `references/`.
   `orchestrate` keeps one pointer line because its steps use band letters.
3. **Skip: our critic inflates findings** (tickets 01, 04).
   The one measurement attempt hard-coded its counts (`/tmp/audit_critic_script.js` reads no file), so there is no evidence either way.
4. **Skip: fresh-context re-derive step in `systematic-debugging`** (ticket 05).
   Syzon backs it with a rule and incidents, not a measurement (`subagent/rederive-max.md`).
   Our three looping incidents sit inside one subagent with a wrong brief, not a shipped fix the user saw fail; the tool-call cap guard and the brief lesson already cover them.
5. **Skip: whole-tree git command rule or guard** (ticket 06).
   Syzon's rule comes from one incident in a single repo shared by many tracks (`rules/Command_Safety_Rules.md:80-121`).
   No work was lost to such commands in 3,842 transcripts (ticket 02), and each plan here runs in its own worktree.

Reopen a skip on one real incident of its shape: a fix shipped and the user still saw the bug after three attempts (4); uncommitted work lost to a whole-tree git command (5).

## Edits (this PR)

| File | Change |
|---|---|
| `agent-skills/pick-model/SKILL.md` | new: band table with 9router group, harness line, opencode, 9router, Lumen and agent-name notes |
| `agent-skills/orchestrate/references/models.md` | deleted: band lists dropped as duplicates, the other facts live in `pick-model` |
| `agent-skills/orchestrate/SKILL.md` | `## Models` table and notes replaced by one pointer line to `pick-model` |
| `docs/wayfinder/syzon-standards/` | the map and six tickets |

Row L gains `read-only bug diagnosis (researcher)`; no other band row changes.

## Not checked

- The 9router column follows the combo ladder `role-fast` < `role-standard` < `role-strong` < `role-specialist` (user 2026-11-06 "A"); `role-lead` is unassigned.
  Claude Code via `claude-9r` maps only haiku, sonnet and opus (bank note `knowledge/global/claude-code-alias-to-9router-role.md`), so M runs on `role-strong` and L on `role-specialist` there; `pick-model` says so.
- Combo members were read from the 9router DB on 2026-11-06 and can change; which member serves a given call is not checked.
- No session eval ran: no eval case names `orchestrate` or a model band; `eval/run.mjs --dry` 35/35 and the unit tests pass.
