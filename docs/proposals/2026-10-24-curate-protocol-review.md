# Curate and protocol review (PR 96-102)

Status: proposed, no code changed.
Scope: `git diff c312f41 05c0cb0` (PR 96-100 merged, PR 101 and 102 open; tip of `curate-docs-1024`).
Goal (user): core functions of curator and protocol must work as described; only problems that make the system behave wrong; skip good-to-have.

## Method

Round 1: 4 critics (opus: script, skill roles, protocol; sonnet: end-to-end dry run on a fake bank).
Round 2: 2 verifiers (opus, sonnet) tried to refute each finding by repro under `mktemp -d` or exact code trace.
Only findings confirmed in round 2 are listed below.
The full test suite passes; none of these paths are covered by tests.
The happy path (prep, validate, stage, commit, restore, noise-only run) works as described.

## Findings

Line numbers refer to `curate-docs-1024` at `05c0cb0`.
Trigger = how likely in normal single-user use with parallel sessions.

| # | Problem | Effect | Trigger | Evidence |
|---|---|---|---|---|
| 1 | Commit stamps logs before `git commit` | Failed commit leaves run stuck | low-med | repro |
| 2 | Session-written bank files never committed | Dirty bank, `sync` exits 1 | med-high | repro |
| 3 | CORRECTS `<right>` and retarget lost | Corrected fact never written | med | trace |
| 4 | PROMOTE, DEMOTE, merge drafts | Commit halts | high | trace |
| 5 | Log point about another project | Validate fails, run stops | high | trace |
| 6 | Parallel session activity during run | Stage or commit halts | high | repro |
| 7 | Own or live session log stamped | Later log updates never curated | med | trace |
| 8 | `CORRECTS rules/...` has no handler | Wrong rule keeps loading | med | trace |
| 9 | Stub-only claims checked against the log | Valid claims rejected or misattributed | med | trace |
| 10 | Two definitions of `global` scope | Global lessons narrowed to project | high | trace |
| 11 | Re-validate keeps stale `facts/*.json` | Writers act on dead targets | low | repro |
| 12 | Edit after stage to a staged path | Committed old body, tree dirty | low | repro |
| 13 | Doc vs code mismatches | Agent reads wrong contract | low | trace |

### 1. Commit stamps logs before `git commit`

`bin/curate.mjs:272-279` writes `curated:` into unit files and `git add`s them, then runs `git commit`.
If the commit fails (hook, `index.lock` held by a parallel session, identity), nothing is undone.
Retry fails with `unit file edited during run`: `unitHash` (`:15`) ignores `curated:` only inside an existing frontmatter block, but `setFm` creates a new block on stubs (`# Log stub ...`) and rewrites CRLF frontmatter to LF.
A fresh prep prints `nothing to curate` because stamped files are skipped (`:145`).
The index keeps `A` entries, so the next run fails on `index has paths this run did not stage` (`:265`).
Repro: pre-commit hook that exits 1.
Fix: stamp and add logs only after a successful commit (amend or second step), or keep the pre-stamp text in memory and restore it plus `git reset` the paths on failure; normalise CRLF in `unitHash`.

### 2. Session-written bank files are never committed

Protocol lets a session write rules and knowledge on user order and commit only via /curate (`protocol/protocol.md:11,15,40,48`).
Such files are dirty at prep, land in `baseline-hash.json`, and `changes()` skips them (`:189`).
No step stages them; commit stages only approved rules (`:252-255`).
A writer that updates such a note halts stage with `baseline-dirty path also touched` plus a false `false receipt` (repro).
A todo on a backlog item dirty before prep halts stage (`:212`).
Result: the bank stays dirty and `bank sync` exits 1 on `dirty tracked files` (`bin/bank.mjs:974-979`).
Fix: prep treats files named by a unit log's `(bank: <path>)` and drafter `kept` rules as run inputs and commit stages them; or the protocol commits on user order directly, and the "commit only via /curate" line changes.

### 3. CORRECTS `<right>` value and retarget are lost

`agent-skills/curate/writer.md:19`: an `invalidated` writer sets only `invalid_at`; the new fact "gets its own writer on the next run".
Commit stamps the source log `curated:` (`curate.mjs:272`) and prep skips curated logs (`:145`), so no next run sees it.
Same for `retarget: <slug>` (`writer.md:21`).
Fix: the same writer writes the `<right>` note in the same run (report both paths), or stage fails when an `invalidated`/`retarget` report has no companion report.

### 4. PROMOTE, DEMOTE and multi-rule merge cannot commit

`decisions.json` holds one `path` per draft (`agent-skills/curate/SKILL.md:64`).
PROMOTE deletes `rules/<p>/x` and creates `rules/global/x`; a merge touches several rules; every path but the recorded one is outside the allow-list (`curate.mjs:70,202`), so commit halts (`:258`).
DEMOTE needs a `knowledge/` write, which the orchestrator may not do (`SKILL.md:18`); doing it after stage halts on `changed after stage` (`:259-260`).
Fix: `paths` array per decision; route DEMOTE to a writer before stage.
Simpler alternative: the drafter offers only NEW, EDIT, kept, no-op, framework until the multi-path case is built.

### 5. A log point about another project stops the run

Protocol Scope routes another project's fact or lesson to that project (`protocol/protocol.md:6`); `protocol/log.md:8` carries the scope.
Prep is per project; `validateBatch` accepts only `(<proj>|global)/<slug>` (`curate.mjs:32,50`); `allowed()` only this project (`:69-70`).
`extractor.md` and `labels.md` give no rule for it, so an extractor that follows the protocol fails validate, is respawned once, then the run stops (`SKILL.md:34-35`).
Fix: labels.md drops such points with `other-project:<p>` and the log stays uncurated for that point, or the run allows targets in other projects.

### 6. Parallel session activity halts stage and commit

Any change after the baseline is checked against the allow-list; only other projects' logs are exempt (`curate.mjs:201`).
A parallel `backlog claim/done`, a `handoff/` write, an unapproved `rules/` edit or a user-ordered `knowledge/` edit halts with `backlog item not a todo target`, `path outside allow-list` or `changed without a writer report` (`:202,229`; repro for backlog).
Recovery is a full rerun of prep, extractors and writers.
Parallel sessions are the norm (repo `CLAUDE.md`).
Fix: check only paths the run writes (todo targets, writer report paths, approved rules) and stage exact paths; ignore the rest.

### 7. Own or live session log gets stamped

`docs/spec/memory/curator.md:19` says prep skips its own session's log, and `SKILL.md:22` tells the orchestrator to skip it, but no code does: units are fixed at prep (`:142-151`), validate needs candidates per unit (`:38`), commit stamps every unit (`:263`).
A live session whose log is older than 45 minutes is also a unit.
After the stamp, prep skips the file forever (`:145`), but `protocol/protocol.md:34` makes the session keep updating that log; those updates are never curated.
Stubs reset `curated:` when content changes (`bin/bank.mjs:740`); logs do not.
Fix: `prep --skip-session <id>`; store a content hash in `curated:` and treat a log whose hash moved as uncurated.

### 8. `CORRECTS rules/...` has no handler

PR 100 allows `CORRECTS <path>` for rules (`protocol/log.md:9`, `protocol/protocol.md:44,46`: "/curate fixes it").
`labels.md:10,32` and `writer.md:19` handle only `CORRECTS knowledge/...`; `drafter.md` has none.
A rule correction is routed as a fact to a knowledge writer or dropped; the wrong rule keeps loading.
Fix: labels.md maps `CORRECTS rules/...` to `lesson`, target = that rule, `match: existing`; drafter turns it into an EDIT.

### 9. Stub-only claims are validated against the log

`extractor.md:19` says use the stub line with `log` = the stub file.
The validator checks the line against the log's length (`curate.mjs:169,43`), rejects a batch keyed by the stub (`:35`), and overwrites `log` with `u.log` (`:57`); stub text is not numbered in the prompt (`:28`).
Fix: number stub lines in the prompt; validate and keep `log` when it equals `u.stub`.

### 10. Two definitions of `global` scope

`protocol/protocol.md:6`: global = applies in any project and needs no specific repo's code.
`drafter.md:18` and `curator.md:50` add "evidence includes a user quote asking for the wider scope".
Self lessons the session tags `global` (`log.md:8`) are narrowed to the project.
Fix: drop the extra condition in drafter.md and curator.md, pointing at `protocol.md:6`.

### 11. Re-validate keeps stale `facts/*.json`

Validate writes fact files (`curate.mjs:176`) but never clears `facts/`; the skill spawns a writer per file (`SKILL.md:37`); stage only warns (`:233`).
Fix: clear `facts/` at the start of validate.

### 12. Edit after stage to an already-staged path

Commit's `late` check (`curate.mjs:259`) covers only unstaged paths; a staged path edited again commits the index version and leaves the tree dirty, which blocks `bank sync`.
Fix: in commit, fail if `git diff --name-only` (worktree vs index) intersects `staged`.

### 13. Doc vs code mismatches

- `docs/map.md:113`: writer report `slug` = `<project|global>/<slug>`; code and `writer.md:34` use a bare slug with scope in `path` (`curate.mjs:80-91`).
- `bin/bank.mjs:1146` usage omits `[--project p]` for `curate restore`, which `curator.md:77` and `curate.mjs:287` support.
- `labels.md:3,6` cite old `protocol/log.md` line numbers.

## Refuted in round 2

- Work sub-paths in `protocol/protocol.md:18-23` read as bank-root paths: they are indented under `work/<project>/`.
- Multi-log `src` lost in commit body: `curate.mjs:107` handles arrays.
- `git add` of a deleted path fails: git 2.x stages the deletion.
- New backlog item from `stage` not staged: `changes()` runs after the todo loop.

## Recommendation

Fix 1, 2, 4, 5, 6 before the next real /curate run on `~/bank`: each one stops a run or leaves the bank dirty.
1 and 6 together are the most likely to bite now, given parallel sessions.
3, 7, 8 lose data silently; fix next, with a test per case.
9-13 are small edits; batch them in one PR.
Land fixes on top of PR 101 and 102 (they touch the same files), after those merge.
Each fix needs a `bin/curate.test.mjs` case reproducing the failure first.

## Open questions

1. Finding 2: should the session commit its own user-ordered bank writes (change `protocol.md:48`), or should curate pick them up?
2. Finding 4: build multi-path decisions now, or restrict the drafter to single-path outcomes for now?
3. Finding 5: drop other-project points with a reason, or let one run write to several projects?
