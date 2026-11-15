# Curate drafter wrongly rejects lessons

Backlog: `fix-curate-drafter-wrongly-rejects-lessons` (the fix), `chore-redraft-wrongly-skipped-lessons` (the redraft after the fix).
Found: 2026-11-02, while running `/curate` for run `20261102-065916-luna-bank-framework`.
Scope: the three curate runs of 2026-11-01 and 2026-11-02 for `luna-bank-framework`.
Status: audited by agents reading the logs and the bank; no person has re-checked the verdicts.

## Problem

The drafter skips lessons that pass the protocol's rule and skill conditions.
Run `20261102-065916` drafted 0 of 32 lesson claims: 19 groups were skipped as `no-evidence` and 5 as `not-rule`.
An audit of all three runs of the last two days found 19 of 69 skip groups (28%) wrongly rejected: 6 would be rules, 13 skills.
`bank curate commit` wrote these skips into `curate/decisions.jsonl`, so later runs read them as settled decisions.

## Findings

### F1 - The extractor drops the user quote

- The log line is `- (user 2026-11-01 "có hook log-close nữa", luna-bank-framework) <lesson>`; the quote is the witness.
- The extractor candidate schema is `{line, section, claim, label, scope, keep}` (`agent-skills/curate/agents/curate-extractor.md`, Output); it has no field for the quote.
- In run `20261102-065916`, 0 of 32 claims in `claims-lesson.json` carry a quote.
- The drafter receives a bare paraphrase and cannot cite `user <date> "<text>"`.

### F2 - The drafter's evidence rule is stricter than the protocol

- `agent-skills/curate/agents/curate-drafter.md:37` accepts a log citation only when it names a `Failures:` or user-correction line carrying its own `(source: ...)`, "never the claim's own `Lessons:` line".
- `protocol/protocol.md`, Rules, condition 3 accepts "a recorded miss (user correction, bug, waste), or a user order" as the witness.
- `protocol/log.md` requires every user correction in `Lessons:` as `(user <date> "<quote>", scope)` and requires a `Failures:` line to cite "cmd+output, file:line, or user quote with date", not a `(source:)` tag.
- Result: a lesson with a user quote, or a `Failures:` line without a tag, is rejected as `no-evidence`.
- One reason was false outright: for `skills/global/agent-supervision` (stalled writers) the drafter said the `Failures:` line has no tag, but the line carries a transcript source tag.

### F3 - "Already covered" is filed under `no-evidence`

- `DRAFT_SKIPS` is `no-evidence | not-rule | user-ordered` (`bin/entity/ledger.mjs:12`); drafter line 38 files "covered by <path>" under `no-evidence`.
- 22 of the 38 `no-evidence` groups were really "an existing rule or skill already holds it" (correct rejection, wrong label).
- Three of those named a wrong cover path: `discussion-mode.md` does not hold the lesson, and `rules/global/present-backlog-classified.md` does not exist.

### F4 - `not-rule` reads condition 1 as "one episode, so not recurring"

- 11 of 31 `not-rule` groups were wrongly rejected.
- The situation recurs by its nature: shell and macOS gotchas (`$?` after a pipe, zsh glob with no match, `sed -i`), hand-kept headers that go stale, and moments that return every cycle (the user says "merged", critic rounds).
- `framing-word-check` was rejected twice for "single episode".
- Source of this reading: the audit agent's reading of the drafter's reasons; check the exact wording in `curate-drafter.md` before changing it.

### F5 - Lessons with no real evidence are not the problem

- Of 59 lessons in 24 logs of the two days: 38 carry a user quote (U), 14 are self-written with a `Failures:` line (SF), 7 are self-written with no recorded miss (SN).
- The 7 SN lessons were checked one by one against the bank, the repo and same-day stubs: 0 have lost value (3 already held in knowledge notes, 4 enforced by tests or too thin).
- So the drafter rejects the SN group correctly; the loss sits in U and SF.

## Evidence

| Audit | Table | Result |
|---|---|---|
| `no-evidence` skips, 3 runs | `2026-11-02-curate-no-evidence-skips-audit.md` | 38 groups: 22 covered, 8 wrongly rejected, 8 correctly rejected; 25 sources carry a user quote |
| `not-rule` skips, 3 runs | `2026-11-02-curate-not-rule-skips-audit.md` | 31 unique groups: 11 wrongly rejected (5 rule, 6 skill), 10 covered, 5 fact, 5 correctly rejected |
| All lessons of the two days | `2026-11-02-curate-drafter-audit/2026-11-02-curate-lesson-witness-audit.md` | 59 lessons: 13 new rule or skill (22%), 26 covered (44%), 6 fact, 14 neither |
| The 7 SN lessons | `2026-11-02-curate-drafter-audit/2026-11-02-curate-self-lessons-value-audit.md` | 0 with value lost |

All tables sit in this docs folder.
Source data: `$MEMORY_BANK/.cache/curate/<run>/drafts.json` and `claims-lesson.json` for runs `20261101-120228`, `20261101-212706`, `20261102-065916` (cache, may be cleaned).
Counting unit is the skip group, not the lesson; a group can hold several claims.

## Wrongly rejected groups (input of the redraft item)

Runs: A = `20261101-120228-luna-bank-framework`, B = `20261101-212706-luna-bank-framework`, C = `20261102-065916-luna-bank-framework`.
Borderline groups are marked (b): thin body or weak recurrence; the user decides.

| Run | Target | Type | Note |
|---|---|---|---|
| A | `skills/global/pr-body-verified-numbers` | skill | PR body numbers from a command run this session |
| A | `rules/luna-bank-framework/tool-rule-name-the-command` | skill (b) | already fixed once in `CLAUDE.md` |
| B | `skills/global/agent-supervision` | skill edit | check `ListAgents` and the transcript before saying an agent still runs |
| B | `skills/luna-bank-framework/plan-gate-check-line` | skill (b) | read the check label in `bin/feature/check.mjs` first |
| C | `rules/global/boundary-scenarios-outside-project` | skill (b) | owner is a framework skill, lands as a new learned skill |
| C | `rules/luna-bank-framework/verify-before-user-decision` | rule | grep hooks and adapters before saying the CLI lacks a mechanism |
| C | `rules/global/review-round-count` | skill edit | edit `ready-to-merge-claim`: round count and commits per round |
| C | `skills/global/agent-supervision` | skill edit | per-agent timeout and an awake machine |
| A | `rules/global/list-all-open-prs-explicitly` | skill (b) | list existing PRs before opening a batch |
| A | `rules/global/zsh-pipe-exit-status` | rule | `$?` after `\| tail` is tail's status; edit `shell-wrappers-in-scripts` |
| A | `rules/luna-bank-framework/update-used-by-headers` | rule | update `Used by:` headers after importer changes |
| A, C | `rules/global/framing-word-check` | skill | rejected in two runs |
| A | `rules/global/check-scenario-before-blaming-skill` | skill | check the scenario before blaming a skill for non-activation |
| A | `rules/global/edit-tool-not-sed-i` | rule | `sed -i` fails on macOS; same lesson as the next row |
| B | `rules/luna-bank-framework/edit-tool-one-line-doc` | rule | same lesson, second log |
| A | `rules/luna-bank-framework/gh-pr-view-merged-before-release` | skill | confirm the PR is MERGED before releasing a claim |
| A | `rules/luna-bank-framework/quote-spec-before-finding` | skill | quote the spec sentence before a code-differs-from-spec finding |
| A | `rules/global/zsh-glob-no-match` | rule | zsh glob with no match aborts; use `find -delete` |
| B | `rules/global/hook-load-explain-blocks` | skill (b) | say what each hook-loaded block lets the agent do |

That is 19 groups; the two `sed -i` rows are one lesson, so 18 distinct lessons.
Run labels for the `not-rule` rows come from the audit table (run 1 = A, run 2 = B, run 3 = C).

## Handoff for the fix

Goal: a lesson that passes the protocol's rule or skill conditions is drafted, not skipped.
Smallest change, one problem each:

1. **Quote kept (F1).** Extractor keeps the user quote of a `Lessons:` line in the claim (new optional field), `validate` passes it through, the drafter reads it. Files to look at: `agent-skills/curate/agents/curate-extractor.md`, `bin/feature/curate/validate.mjs` and its tests.
2. **Evidence rule matches the protocol (F2).** In `curate-drafter.md:37`, accept `user <date> "<text>"` taken from the lesson line, and a `Failures:` line that cites cmd+output, file:line or a user quote, with no `(source:)` tag required. Keep `bin/curate-verify.mjs` checks (verify-time witness check) in step with it.
3. **Covered gets its own skip value (F3).** Add a value (for example `covered`) to `DRAFT_SKIPS` in `bin/entity/ledger.mjs:12`, to `report-format.md` line 14, `terms.md` line 11 and the verify checks; the reason names the covering path, which the drafter must have read.
4. **Condition 1 reading (F4).** In the drafter, a situation that recurs by its nature (a gotcha, a moment that returns every cycle) satisfies condition 1 with one witness. Check the current wording first (F4 source note).

Gotchas:

- Read `rules/DESIGN_STANDARDS.md` before editing any file under `agent-skills/` or `agents/` (product prompts); read `rules/CODING_STANDARDS.md` before editing `bin/`.
- Judge a failing eval or test against the current contract before calling code wrong.
- `agent-skills/curate/agents/` is symlinked live into `~/.claude/` after merge; a new agent file needs `bank setup` re-run.
- Run one live `/curate` on real logs before merge (live-smoke rule): the 2026-11-01 and 2026-11-02 logs are the test input, and the 19 groups above are the expected drafts.
- Compare against the audit tables, not against the drafter's own reasons; the audit agents judged on the protocol's terms.

Suggested skills: `editing-agent-files`, `writing-for-agents`, `tdd`, `review-by-probing`.

## Not decided

- Whether to add a skip value for "covered" or to keep `no-evidence` with a reason prefix.
- Whether the 5 borderline groups marked (b) in the table are drafted at all; the redraft item puts each to the user.
