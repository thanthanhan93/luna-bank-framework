# Candidate 3: bank-owned backlog, one file per item, state = folder, claim = atomic link

## Problem
Open items have no durable home: they sit in session logs (deleted by /curate, curator.md:22) or in
state.md "Brainstorm later" (a 20-line handoff, B/work/luna-bank-framework/state.md:9-12). Parallel
sessions (worktrees, Claude Code + opencode) took the same item (duplicate of 63723e7) because the only
claim is a convention (bank-protocol.md:14) with no exclusivity. Non-git dirs resolve to project ''
(bank.mjs:13-17), so a workflow/tool/Trello-like project has no WORK at all. Constraints honored:
markdown source of truth in the bank (ADR:12, :25), sessions never commit (ADR:18), logic in bank.mjs
(ADR:19). Superseded: ADR:14/:18 gain one WORK folder that sessions write (price below).

## Usage (caller's view)
Session start (`context rules`, appended after state, max BACKLOG_SHOW lines, always exit 0):
```
Backlog luna-bank-framework: node ~/…/bin/bank.mjs item add|take|done|drop|list
Yours: claim-race  Two sessions take the same item (taken 2h ago)
Taken: stash-guard (spike-fts5, 3d) · fts5-index (stale: worktree gone)
Open 5: bank-commits-rule · stub-noise · project-collision · capture-eval · +1 (item list)
```
Finding something not done now (agent, any CLI, any project kind):
```
$ bank.mjs item add "Stubs inflate the curate nudge" --source "log/2026-10-17-0753:18"
added stub-noise          # id = slug of title; --id to override; body from stdin if piped
$ bank.mjs item add "Ask finance for Q3 numbers" --project q3-report   # non-code, no dir
```
Claiming before work (the only step that prevents duplicates):
```
$ bank.mjs item take stub-noise
taken stub-noise                      # exit 0; also exit 0 if already yours (idempotent)
$ bank.mjs item take stub-noise       # from another worktree / CLI
stub-noise taken by backlog (/…/.worktrees/backlog, 4m ago)   # exit 1 -> pick another item
```
Finishing / giving up: `item done stub-noise --ref 1a2b3c4` (from taken or open) · `item drop stub-noise` (back to open).
User: same commands, or just reads `~/bank/work/<p>/backlog/open/*.md` in any editor; files are the truth.
/curate: (1) every `Open:` line in a log and every list in state.md that is not done becomes `item add`
(idempotent by id, `source: log/<file>:<line>`) BEFORE the log may be deleted; (2) commit message lists
`done/` items, then deletes them (git keeps them, like logs); (3) per stale taken item asks
"release <id>? (y/n)" -> `item drop`.
Protocol (one line replacing bank-protocol.md:14 claim sentence, via /curate approval):
"Not doing it now: `item add`. Before working on an item: `item take <id>`; exit 1 = taken, pick another. Finished: `item done <id> --ref <sha|PR>`."

## Shape
Files (layer = folder = load mode; state = folder, so status has one source of truth):
```
work/<project>/backlog/open/<id>.md     # anyone may create (exclusive create), anyone may edit body
work/<project>/backlog/taken/<id>.md    # only the owner edits
work/<project>/backlog/done/<id>.md     # consumed by /curate
```
Item file (flat frontmatter, parsed by existing `parse()`):
```
---
created: 2026-10-17
source: log/2026-10-17-0753-weakness-review.md:18   # or commit, or user <date> "<quote>"
by: /Users/…/.worktrees/backlog backlog 2026-10-17T10:02   # taken only: dir, branch|-, time
ref: 1a2b3c4                                               # done only
---
# Stubs inflate the curate nudge
Optional context, ≤10 lines.
```
Why per-item files: adds never touch a shared file (two sessions adding = two new files, nothing lost).
Why folder-as-status + link: the claim is a kernel-atomic exclusive op, not a line edit. `linkSync(open/x,
taken/x)` fails with EEXIST if taken/x exists; the loser of a race gets ENOENT or EEXIST. No shared line
is ever read-modify-written, so "two actors write" yields exactly one winner (per separate-before-serializing).
`renameSync` was rejected: it silently overwrites an existing target (POSIX), link does not.

```js
const BACKLOG_SHOW = 4, STALE_DAYS = 7; // lines at session start; age flag for owners with no dir check
/** @typedef {'open'|'taken'|'done'} State
 *  @typedef {{id:string,title:string,state:State,created:string,source:string,
 *             by?:{dir:string,branch:string,at:string},ref?:string,body:string}} Item */

/** Project for cwd: git common-dir (as today) -> else knowledge/<p>/overview.md `dirs:` prefix match -> ''. */
function project(cwd = process.cwd()) { throw new Error('not implemented'); }

/** All items of a project. Merge at read: one id in several folders (crash between link and unlink)
 *  resolves done > taken > open. Pure read, never repairs. */
function items(proj) { throw new Error('not implemented'); }

/** Exclusive create in open/ ('wx'); refuses if id exists in taken/ or done/. Same id again -> returns existing, no write. */
function itemAdd(proj, title, { id, source, body } = {}) { throw new Error('not implemented'); }

/** The only state transition. take: open->taken, drop: taken->open, done: taken|open->done.
 *  linkSync(src,dst) (atomic, EEXIST-safe) -> unlinkSync(src) -> owner rewrites dst stamp via tmp+rename.
 *  Already in `to` and owned by me -> ok (idempotent). Returns {ok:true}|{ok:false, holder:Item}. */
function itemMove(proj, id, to, me /* {dir, branch} */, extra = {}) { throw new Error('not implemented'); }

/** Session-start lines: Yours (by.dir === me.dir), Taken (stale if by.dir missing or age > STALE_DAYS), Open. */
function backlogLines(proj, me) { throw new Error('not implemented'); }
```
CLI shell (thin): `item add|take|done|drop|list [--project p]`; `me = {dir: git toplevel || cwd, branch}`.
Exit 0 on success, 1 on lost claim / unknown id, 2 on usage; `context` stays exit 0.
`check` gains: item without `created`/`source`/H1 = bad; same id in two folders = warn.
Interface depth: four verbs hide exclusivity, idempotency, crash repair, staleness and project resolution;
callers never see paths or link/unlink. Identity = worktree dir, so it works across CLIs without session ids.

Non-git / non-code projects: one model, a project is a folder name under work/. Resolution adds one rung:
`knowledge/<p>/overview.md` frontmatter `dirs: [~/Documents/q3-report]` (overview already holds aliases and
repo path, README.md:100). No dir at all (pure workflow): address it by name with `--project`; session
start in an unmapped non-git dir stays silent (spec README.md:17 unchanged for that case).

## Tradeoffs accepted
- We accept no glanceable single file (`item list` or `ls` instead) in exchange for zero lost writes on add.
- We accept that a claim only binds agents that call `take` (convention) in exchange for no hook/daemon; the
  start line shows Taken items, so a skipping agent still sees them.
- We accept single-machine exclusivity (hard links on one filesystem; uncommitted tree is the shared state)
  in exchange for no server/sync; a second machine needs a pushed bank (roadmap "more than one writer").
- We accept no priority, dependencies or due dates: Open is listed oldest-first; order = user tells the agent.
- We accept sessions writing a third WORK path (ADR:18 amendment) in exchange for open items surviving /curate.
- Stale detection is a heuristic (owner worktree dir gone, or age); the curator asks before releasing.

## Alternatives considered
- One `work/<p>/backlog.md` with `- [ ] x [claimed: <branch>]` lines: glanceable, but claim and add are shared
  line edits; two sessions -> last write wins (the exact failure in the evidence). Lost.
- Claim via `state/<branch>.md` line 1 = item (today's rule, log 0753 option B): claim lives away from the item,
  two branches can name the same item, nothing exclusive. Lost; branch state stays a handoff note.
- Separate `claims/<id>` lock files (O_EXCL) next to stationary items: also atomic, but status then lives in two
  places (item + lock) that must agree (hand-synced). Folder-as-status keeps one source.
- Backlog.md (https://github.com/MrLesk/Backlog.md): markdown file per task, board TUI/web UI, MCP server,
  `--no-git` mode, cross-branch task view; no atomic claim/assignee command found in README (unverified beyond it).
  Gives a Kanban UI for non-code projects that this design lacks. Adds a global npm/bun binary per machine and
  its own folder layout/config inside the bank.
- beads (https://github.com/steveyegge/beads): `bd update <id> --claim` atomic assignee, `bd ready` dependency
  graph, hash ids, works without git, multi-machine sync via Dolt remote. Source of truth is Dolt (SQL), JSONL is
  only an export -> supersedes ADR:25 (needs a new ADR: Dolt is diffable but not reviewable as plain markdown).
- Switch when: dependencies/"ready" ordering are needed, >~50 open items per project, a second machine or human
  writes the bank, or a non-agent stakeholder needs a board. Backlog.md is the cheaper exit (same file-per-item
  markdown; a converter is a script); beads is the right exit when multi-machine claims matter.

## Open questions and risks
1. done/: consume at /curate (proposed, like logs) or keep a "Done" column for Trello-like projects?
2. Non-git mapping: `dirs:` in overview frontmatter acceptable, or prefer an explicit `--project` only?
3. Should `take` also write `state/<branch>.md` line 1, or drop that protocol rule (proposed: drop, derive "Yours")?
4. Ids are title slugs: two different items with the same slug collide (second add returns the first). OK?
5. Risk: an agent edits an open item's body while another takes it -> Edit fails on missing path; harmless, retry.

## Next implementation step
Write `itemMove` with link/unlink plus one assert self-check that spawns two concurrent `take`s and expects
exactly one exit 0.
