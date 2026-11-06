# Proposal: dedupe, conflict-check and compress global + project rules

- Date: 2026-11-06
- Status: applied and closed 2026-11-06 - standard merged via PR 278; batch 1 + batch 2 applied in the bank; D6 closed false positive; scope moves rejected (section 1.5); R2 renamed to `worktree-git-hygiene.md`; the orphan C2 witness became `rules/global/plan-definition-one-owner.md`
- Item: discuss-dedupe-overlapping-global-rules
- Scope: `rules/global/` (23 files) + `rules/luna-bank-framework/` (14 files), 37 files total. Other projects' rules not touched.
- Sources: full read of all 37 files this run (file:line below); backlog item issues 2-4 (ctx-proxy log 2026-11-04). Second pass on the same file set after a model switch (files unchanged: 23 + 14, re-dumped 2026-11-06); second-pass findings marked **[2]**.

## 1.5 Scope audit (second pass)

The glossary sets scope = the trigger's recurrence domain; `rules/luna-bank-framework/` holds rules whose triggers recur in any project (no repo-specific code):

`merge-needs-approval`, `adr-proposal-in-item-worktree`, `explain-context-before-decisions`, `fixtures-stage-their-evidence`, `verify-before-user-decision`, `removal-checks-all-consumers`, `pull-main-before-bank-setup`, `orchestrate-planning-model-user-choice`, `curate-audit-read-apply-and-drafts`.

- By the book these are global; they sit project-scope because "unsure → project" at creation.
- Tradeoff: moving them to global loads them into every project's session prompt (token cost against the lean goal); leaving them keeps them out of other projects that also merge PRs.
- Recommendation: leave in place, note the mismatch; revisit only if a rule's miss actually repeats in another project.

## 1. Clean-rules standard (approved 2026-11-06; lands in `protocol/rule-skill.md`)

Core definition:

> A rule file owns one independently meaningful triggered behavior: one triggering situation, one observable outcome, and enough behavior to stand alone.

Tests, in order:

1. **Existence:** does the behavior deserve to be a rule at all (recurring, self-hidden trigger; changes what the agent does; verifiable outcome; not demotable)?
2. **Boundary:** does it have its own trigger and its own observable outcome?
3. **Ownership:** does a protocol, skill, CLAUDE.md or another rule already own it?

Split and merge rules:

- Keep together the conditions, steps and exceptions required to produce one outcome; sections are allowed as steps of one behavior.
- Split a clause when it can trigger independently or serves a different outcome.
- Merge files that fire on the same situation and outcome.
- Shared entities, vocabulary or workflow stages never justify merging.
- Do not create a rule merely because a clause can be separated: every resulting rule must independently satisfy the Rule criteria and have no better owner.

Phrasing:

- Body is imperative, checkable clauses only: no rationale, no history, no quoted debate. Rules stay lean, drop explanatory clauses.
- Frontmatter `source:` holds one distinct witness per clause; repeated quotes are pruned.
- `summary:` names the behaviour in at most 80 chars.
- Definitions state positive properties; rejections go to a Rejected list with reasons.

## 2. Duplicates (same behaviour, two owners)

| # | Topic | Files | Recommendation |
|---|-------|-------|----------------|
| D1 | Carry out a decision against dissent | `rules/global/pushback.md:8` vs `rules/global/discussion-mode.md:46` | Owner: `pushback.md` (covers all modes). Delete the clause from discussion-mode's After-decisions. |
| D2 | Merge approval | `rules/global/orchestrator-assistant-role.md:13` ("merge nothing unasked") vs `rules/luna-bank-framework/merge-needs-approval.md:6` | Drop the clause from orchestrator-assistant-role; merge-needs-approval owns it. |
| D3 | Filter feedback by goal | `rules/global/anchor-refinements-to-the-goal.md:6-10` vs `rules/global/discussion-mode.md:50` vs `rules/global/smallest-change-discipline.md:7` | Per the standard: the critic clause and the reviewer-filter clauses share trigger and outcome with `anchor-refinements` (filtering feedback on a settled design) and move there; `smallest-change-discipline` has a different trigger (grilling a fix) and outcome (smallest scoped fix), stays separate. |
| D4 | Show user a command/query multi-line | `rules/global/bash-call-readable-format.md` vs `rules/global/query-multiline-format.md` | Merged into `user-readable-commands.md`, both `source:` witnesses kept. Applied. |
| D5 | Scope a fix to the smallest change | `rules/global/discussion-mode.md:19` ("is the problem real, would doing nothing do") vs `rules/global/smallest-change-discipline.md:6-8` | Owner for fix requests: `smallest-change-discipline`. The clause moves with `decision-presentation` and stays there as its fix-request line. |
| D6 | Edit a definition | `rules/global/anchor-refinements-to-the-goal.md:8` ("imports mechanics into a definition") vs `rules/global/definitions-state-positive-properties.md:6-8` | False positive per the standard: same entity, different triggers (proposed refinement vs writing a definition) and different outcomes. Closed, no change. |

## 3. Conflicts and misattributions

- No true contradiction found. `wayfinder-maps-in-repo-docs.md:9` explicitly overrides the bank-docs default, so it does not conflict with `save-long-lived-artifacts-in-bank-docs.md`.
- C1 (clarity, not contradiction): `discussion-mode.md:19` proposes "doing nothing" for fix requests while `:20` bans offering "do nothing" for build/design. Reword both to name the request type.
- C2 (wrong witness): `rules/luna-bank-framework/removal-checks-all-consumers.md:3` cites user 2026-10-31 "sao có 2 định nghĩa vừa plan trong doc vừa plan ngoài doc?" - that miss is about a plan defined twice, not about removal consumers. Either the witness moves to its own (missing) rule or `source:` is corrected.

## 4. Compress candidates

| # | File | What | Gain |
|---|------|------|------|
| K1 | `rules/global/discussion-mode.md:2` | `source:` carries ~15 quotes, "đồng ý 7 8 sau đó clean rules" appears 3x; narrative clauses | Prune to one distinct witness per clause; ~10 lines saved |
| K2 | `rules/global/discussion-mode.md` body | 4 triggered behaviors in one file: decision gate, decision presentation, subagent progress, post-decision recording | Per the standard: split into `decision-discussion-gate.md` + `decision-presentation.md` (each passes all three tests); subagent progress joins `agent-skills/subagent-delegation/SKILL.md` "While it runs" (owner exists); post-decision clauses move to a new `agent-skills/settle-decision/SKILL.md` (moment-of-use, skill layer); the no-praise clause drops (CLAUDE.md owns it); `discussion-mode.md` is deleted. |
| K3 | `rules/global/shell-wrappers-in-scripts.md:2` | Repeated witness chain | Prune duplicates |
| K4 | `rules/global/worktree-from-origin.md:2` | 4 witnesses for 3 clauses | Prune to per-clause |
| K5 | `rules/global/smallest-change-discipline.md:12` | Boy Scout exception duplicates the CLAUDE.md Boy Scout rule | Drop the exception clause |
| K6 | `rules/global/user-list-scope.md` | Two unrelated behaviours in one file (Top N distinct; content list is a minimum) | Split into two files per the standard |
| K7 **[2]** | `rules/global/live-smoke-before-merge.md:4` | `summary:` runs far past 80 chars (two sentences) | One line, <=80 chars |
| K8 **[2]** | `rules/luna-bank-framework/removal-checks-all-consumers.md:4` | `summary:` runs past 80 chars | One line, <=80 chars |

## 4.5 Rename candidates (second pass)

- R1 **[2]**: `rules/global/shell-wrappers-in-scripts.md` - only 1 of 5 bullets is about wrapper binaries; the rest are zsh quirks and exit-code traps. Rename to `shell-pitfalls-in-scripts.md` (topic = shell pitfalls) or split.
- R2 **[2]**: `rules/global/worktree-from-origin.md` - also covers push rejection and branch naming, broader than "branch from origin". Minor; rename optional.
- Note **[2]**: `bash-call-readable-format.md:12` ("send independent commands as separate parallel calls") is a parallelism behaviour inside a formatting rule; move it out during the D4 merge. Resolution: it stays in `user-readable-commands.md` - under the final File boundaries standard a split part needs its own trigger, outcome and witness, and this clause has none of its own.

## 5. Findings, no change needed

- Families that look similar are distinct triggers, not duplicates: verify-at-source (`audit-findings-read-the-site`, `verify-before-user-decision`, `branch-compare-both-directions`, `back-compat-live-callers`, `removal-checks-all-consumers`) each fire on a different miss; keep separate.
- The 14 `luna-bank-framework/` rule bodies are one-topic and lean; open items on them are C2 (wrong witness), K8 (long summary) and the section 1.5 scope mismatch, not body rewrites.

## 6. Execution order

1. Applied: D1, D2, D4, K1, K3-K8, C1, C2, R1 (batch 1, in the bank).
2. Repo PR (this branch): `protocol/rule-skill.md` File boundaries standard; new `agent-skills/clean-rules/SKILL.md` (sweep procedure); new `agent-skills/settle-decision/SKILL.md` (post-decision workflow from discussion-mode's After-decisions, including dissent recording); `agent-skills/subagent-delegation/SKILL.md` progress clauses.
3. Bank batch 2 after that PR merges (definition + tool live): move D3 clauses into `anchor-refinements-to-the-goal.md`; create `decision-discussion-gate.md` and `decision-presentation.md`; delete `discussion-mode.md`.
4. D6 closed as false positive; scope moves rejected (stay project-scope, mismatch noted in section 1.5).
5. `bank sync` after batch 2; curate picks up the change.
