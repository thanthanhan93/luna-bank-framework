# Work layer rework: findings (shared input for thinkers)

Date: 2026-11-07. Backlog item `discuss-rework-work-layer-entities`.

## Goal (user, Vietnamese, translated)

- "Backlog lifecycle - creating a backlog, closing a backlog, done, close log - is extremely tangled in orchestration; I need it simplified or more principled."
- "When one chat session uses /wayfinder it spawns many tickets: I don't know how many backlog items to create, items get claimed all over, I can't tell which are really open or closed."
- "session <> backlog <> orchestration/planning need a principled workflow so they don't overlap or block each other."
- "Backlog is stuck to the session as a claim, which makes everything wrong: the session can close but the backlog stays claimed; looks like the work layer needs a rework."
- "Rework all entities in work. It can be simplified, can be torn down and rebuilt; I need it more consistent."

## Entities today (counts from `find` under `~/bank/work`, 18 projects, 2026-11-07)

| Entity | Path | Count |
|---|---|---|
| Session log | `work/<p>/log/<date>-<HHMM>-<slug>.md` | 268 |
| Stub (hook placeholder log) | `work/<p>/log/<date>-<HHMM>-stub-<id>.md` | 541 |
| Backlog item (open) | `work/<p>/backlog/<id>.md` | 23 |
| Item claim | `work/<p>/backlog/<id>.claim` (content = branch name) | 7 |
| Done item | `work/<p>/backlog/done/<id>-<date>.md` | 245 |
| Handoff doc | `work/<p>/handoff/<branch>.md` | 5 |
| Work doc | `work/<p>/docs/<date>-<slug>-<type>.md` | 119 (51 plan) |
| Guard events | `work/<p>/guards/<date>.jsonl` | 78 |
| RENAMES.md | `work/<p>/RENAMES.md` | 2 |

Outside the bank but part of the same workflow:
- Plan / slice / task: plan files (bank work doc or repo `docs/plans/`), item header `Plan:` and `Slice: <plan> <n>`; `Task <N>: done <sha>` lines in the plan.
- Proposal: repo `docs/proposals/` (57 files) or bank work doc `*-proposal.md`.
- Wayfinder map and tickets: repo `docs/wayfinder/<topic>/map.md` + ticket files (rule: wayfinder files live in the repo); status in frontmatter or a `Claimed:` body line.
- Git: worktree `.worktrees/<slug>-<MMDD>`, branch, PR.

## Current state model (code)

- Item status derived from files, `bin/entity/backlog.mjs:72-87`: open = `.md` exists; taken = `.claim` exists; blocked = first open Todo has `(blocked:`; parked = every open Todo has ` when `; done = file in `done/`.
- Claim key = branch name, `bin/entity/backlog.mjs:9`. Created by `backlog claim` (atomic `linkSync`), removed only by `release`, `done`, `drop` (`bin/feature/backlog.mjs`). Main checkout refused.
- `done` is typed by hand after merge (`orchestrate/SKILL.md:57` asks the user); no code reacts to a PR merge.
- Log `closed:` set by `log-close` (only when the user says "close"), by the SessionEnd stub hook, or by the idle sweep. `curated:` set by `/curate`. A closed log edited after closed+5s is reopened (`bin/entity/log-list.mjs:25-33`).
- Liveness: no signal says "a session is alive on branch B". Logs: `fresh` = mtime < 45 min and not closed; stubs: transcript touched < 1h. Claims carry no session id.
- Session start (`bin/feature/context.mjs:36-62`): item claimed by this branch in full; other items one line each, taken first, cap 30; uncurated count; recent logs (2 days, max 10) with open/closed and their item's intent. Handoff, docs, wayfinder not shown.
- Links: item `Plan:`, `Slice:`, `Handoff:` (text, read by prompts; only `Handoff:` read by code); log `(backlog <id>)` tag (text); stub `backlog:` line (snapshot of title + intent, goes stale); claim -> branch; wayfinder map -> item only as a free-text Notes line.

## Observed problems (each verified 2026-11-07)

1. **Many creation triggers, no rule of when.** `backlog add` is ordered or suggested at 6 sites: `protocol/protocol.md:63`, `agent-skills/orchestration/orchestrate/SKILL.md:33`, `orchestrate/references/planning.md:10` (one item per slice), `agent-skills/user-invoked/handoff/SKILL.md:15`, `bin/feature/git-guard.mjs:67` (reminder), ADR 0034:37 (curate prune). Of 41 items done 2026-11-04..07, 29 were created and done the same day: items act as per-session tickets.
2. **One item, three roles.** Idea-for-later, session ticket (claim, Todo, handoff), and PR. Different lifecycles.
3. **Claim conflates "branch owns item" with "a session is working".** Shown as `[taken: <branch>]`. Example: `chore-revert-orchestrate-auto-trigger` taken by `revert-orchestrate-auto-trigger-1106`, a branch absent locally, PR 301 open: really "waiting for merge", nobody working. Worktrees `memory-systems-html-1104` and `background-curate-1031` serve open items that carry no claim.
4. **Closing is manual and split over 4 commands:** `backlog done` (user), `log-close` (user says close), worktree remove (by hand), handoff removed by `done`. PR merge closes nothing.
5. **Two trackers, drifting.** Wayfinder has its own claim and status vocabulary (closed, resolved, superseded, out-of-scope; frontmatter `status:/assignee:` in one map, body `Claimed:` line in another). No line in `protocol/` or orchestrate maps a ticket to an item. Drift: map `syzon-standards` status open while its item is done; map `guard-self-producing-effects` open while its item `feat-extract-graph-on-worktree-create` was deleted without a `done/` entry (bank commit 6c33adf); 5 orca tickets still `Claimed:` after their item was done.
6. **Parallel type vocabularies with little behaviour.** Item types `fix|feat|discuss|spec|chore` (`bin/entity/backlog.mjs:68`): only effects are the id prefix and orchestrate's gate refusing `discuss`. Wayfinder types `research|prototype|grilling|task` (how a ticket is resolved). Recent done split: feat 17, chore 17, discuss 4, fix 3, spec 1. The axis that changes the lifecycle is "ends in a PR merge" vs "ends in a recorded decision".
7. **Plan / slice / task overlap.** A slice is a backlog item (one PR per slice) or a Todo line (one PR). "Task" means plan task (one Agent call), parallel task with own worktree, and a wayfinder ticket type. Spec item format (`docs/spec/memory/README.md:104-118`) lacks `Plan:`, which `protocol/backlog.md:17` has.
8. **Proposal status free text.** 54 of 57 files in `docs/proposals/` carry a `Status:` line with 13 distinct first words (accepted most, then approved, implemented; superseded 1); 3 have none; no rule which means open.
9. **Handoff overlaps Todo and Plan:.** A second way to find the plan (`orchestrate/SKILL.md:34`); creates an item when none is claimed; `handoff/main.md` exists for an item with no worktree (claims refuse `main`).
10. **Session log state is three-valued and not monotonic** (open / closed / curated, reopen on edit), and has no link to the item except a hand-written `(backlog <id>)` tag.
11. **Duplicate definitions.** The work entities are defined in `protocol/glossary.md`, `protocol/backlog.md`, `docs/spec/memory/README.md`, ADR 0034 and skills, with differing clauses.

## External models (researcher, primary sources)

- **GitHub Issues:** `Closes #N` in a PR closes the issue on merge to default branch (docs.github.com linking-a-pull-request-to-an-issue). `gh issue develop` links a branch to an issue (claim-like, no expiry). Sub-issues (100/parent, 8 levels) and `blockedBy` dependencies exist. Projects v2 built-in workflows: PR merged / item closed -> Status Done. Repo luna-bank-framework is private, issues enabled, 0 issues; `gh issue list` 0.41 s.
- **Linear:** PR opened -> In Progress, merged -> Done by default; issue id in branch name or magic word; optional parent auto-close when all sub-issues done.
- **beads:** `bd update --claim` sets assignee + in_progress atomically; `bd ready` = no open blockers; `bd close` records `closed_by_session` from the session id (session is an attribute, not an entity). No claim expiry documented.
- **Backlog.md:** one markdown file per task, parent `-p`, `--dep`, computed `--ready`; docs advise one task per agent session and one PR per task; no locking.
- **Kanban:** workflow = states between started and finished, with WIP limits; no prescribed column set.
- **Event sourcing (Fowler):** state derivable from the event log; a cache of it is safe. Our two hand-set stores drifting is the failure it avoids.
- **Kubernetes Lease:** `holderIdentity`, `leaseDurationSeconds`, `renewTime`; heartbeat renews; released on exit, TTL as fallback.

Pattern summary: close on PR merge (strong, GitHub + Linear); computed ready queue (strong, beads + Backlog.md); claim = branch link (medium); claim expiry via lease (weak, one example); parent rollup optional (medium).

## Constraints and priced inputs (cost to change, not hard limits)

- ADR 0034 chose plain files in the bank with `linkSync` claims; it rejected GitHub Issues/Jira for network at session start and company text off-machine, listing GitHub as an upgrade path. A new design may supersede it with a new ADR.
- 13 projects in the bank have backlog dirs; most are company repos (e.g. `cds-morpheus`, `data-platform-pipelines`) where creating GitHub issues freely is not possible.
- Rule: wayfinder map files live in the repo under `docs/wayfinder/<topic>/`, not in the bank.
- Single user, single machine, several parallel agent sessions (Claude Code, opencode, pi), each in its own worktree; git-guard blocks branch switches on main.
- Readers of every entity are agents; session-start context must stay small.
- Code consumers of `bin/entity/backlog.mjs`: `context`, `log-stub`, `git-guard`, `serve`, `backlog`, `curate/commit`.
- Logs and stubs feed `/curate` (lessons, facts); the log layer must stay.
