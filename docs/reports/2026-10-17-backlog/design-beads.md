# Candidate 2: beads (`bd`) as the WORK backlog, one workspace per project in the bank

## Problem
Open items have no durable home: logs are deleted by /curate, and state.md "Brainstorm later" misuses a 20-line handoff file (grounding §5).
Parallel sessions took the same item (duplicate of 63723e7). The current claim is a convention ("create state/<branch>.md first",
bank-protocol.md:14) with no atomicity, no stale detection, and code that prints only file names (bank.mjs:75-76).
A "project" can be a repo or a non-code effort, and a non-git cwd has no WORK today (bank.mjs:71).
The hard part is atomic claim plus a dependency-aware "what is ready". Both are solved problems, so the case is: don't write them, adopt `bd`.
Constraints honored or explicitly superseded: ADR 0032 :12, :14, :18, :19, :25 (see Shape §4).

## Usage (caller's view)
Session start (Claude Code hook / opencode adapter). `context rules` appends at most `BACKLOG_MAX=8` lines:
```
Backlog (bd, work/luna-bank-framework/.beads): 4 ready, 1 in progress
  in progress: luna-bank-framework-k3x9 [backlog] durable backlog in bank
  ready: luna-bank-framework-a1b2 P1 claim marks for parallel sessions
  ready: luna-bank-framework-c3d4 P2 git stash guard: lesson or hook?
  ready: luna-bank-framework-e5f6 P2 bank commits rule vs state commits
bk: claim `bk update <id> --claim` · found item `bk create "<title>" -p 2` · done `bk close <id> "<sha>"`
```
Agent finds an item mid-task (any CLI, any worktree): `bk create "stubs inflate curate nudge" -p 2 --deps discovered-from:<my-id>` (dep flag form unverified).
Agent claims, in worktree `.worktrees/backlog` (actor = branch `backlog`):
```
$ bk update luna-bank-framework-a1b2 --claim     # CAS: first wins
$ bk update luna-bank-framework-a1b2 --claim     # from branch spike-fts5 -> error: already claimed by backlog, exit !=0
```
Agent finishes: `bk close luna-bank-framework-a1b2 "done in 4e1c2aa"`; the state/<branch>.md handoff stays as it is today.
User wants an overview: `bk ready`, `bk list`, `bk dep tree <id>`. Non-code project: `bk --project acme-onboarding create "brief vendor" -p 1`.
/curate: open items left in logs become `bk create`; claims held by merged or deleted branches are released or closed (y/n);
then `bk export -o work/<p>/backlog.jsonl` is staged in the single curate commit, so `git diff` shows the backlog change per run.

## Shape
**1. Storage (verified).** bd 1.3.1 (2026-09-30, MIT, repo moved to github.com/gastownhall/beads). Dolt is the only backend; SQLite was removed
(docs/cli-reference/init.md). Embedded mode (the default) is "Dolt runs in-process, data lives in `.beads/embeddeddolt/`, single writer, file-locked"
(README "Storage Modes", docs/architecture/dolt.md "Lock Contention"). "The local Dolt database is the source of truth";
"`.beads/issues.jsonl` is an export ... not the canonical cross-machine sync channel", and JSONL import is "upsert-only" with no deletes
(docs/core-concepts/sync-concepts.md). Per docs/reference/git-integration.md, never track `embeddeddolt/` in git; `bd init` writes `.beads/.gitignore` for that.
**2. Location (verified).** "`BEADS_DIR` tells bd where to put the `.beads/` database directory, bypassing git repo discovery", and
"Beads works without git" with `--stealth` = `no-git-ops: true` (README "Git-Free Usage"). Worktrees: "All worktrees in the same repository use
the same beads workspace unless you override discovery with `BEADS_DIR`" (docs/reference/worktrees.md). So the layout is:
```
~/bank/work/<project>/
  state.md, state/<branch>.md, log/*.md     # unchanged
  .beads/config.yaml, metadata.json, .gitignore   # bank-tracked
  .beads/embeddeddolt/                     # gitignored by bd; THE source of truth for items
  backlog.jsonl                            # written by /curate only (bd export); review + restore, never read by sessions
```
Nothing goes into project repos. We don't run `bd setup claude` or `bd setup opencode`, and init uses `--stealth --skip-agents --skip-hooks`.
**3. Claim semantics (verified in source).** internal/storage/issueops/claim.go is a CAS
`UPDATE ... SET assignee=?, status='in_progress' WHERE id=? AND row_lock=? AND status IN (...)`. It returns `ErrAlreadyClaimed` when another
actor holds the claim and is idempotent for the same actor. Load-bearing: the actor defaults to `git config user.name` (docs/reference/configuration.md
"Actor Identity Resolution"), so two sessions of one user would both "win". `bk` therefore pins `BEADS_ACTOR` = branch, which matches the existing
"one worktree per plan" rule. A non-git session uses `session-<CLAUDE_SESSION_ID or ppid>`. Two sessions on one branch count as one plan, by the rule.
**4. bank.mjs: one wrapper (policy, not pass-through) and one renderer.**
```js
const BACKLOG_MAX = 8; // ponytail: constant like the others; context line budget for the backlog block
/** Actor for claims: git branch, else session id. Never git user.name (two sessions of one user would both win a claim). */
const actor = () => { throw new Error('not implemented'); };
/** `bank.mjs bd [--project <p>] <args>` (installed as `bk`): resolve project (git, else --project, else non-git rule §6),
 *  set BEADS_DIR=work/<p>/.beads + BEADS_ACTOR=actor(), first use runs `bd init --quiet --stealth --skip-agents --skip-hooks
 *  --init-if-missing -p <p>`, refuse `remember|memories|prime|setup` (KNOWLEDGE/adapters own those), exec bd, return bd's exit code.
 *  On embedded lock error: retry 3x with 200ms backoff. TODO: verify the lock error text/exit code. */
function bd(args) { throw new Error('not implemented'); }
/** Backlog block for `context rules`: `bd list --status in_progress --json` + `bd ready --json -n 5`, ≤BACKLOG_MAX lines,
 *  rows clipped to INDEX_W. '' when work/<p>/.beads is missing; one line `backlog: bd unavailable (<reason>)` on any failure; never throws (context exits 0). */
function backlogOutput(proj) { throw new Error('not implemented'); }
```
`rulesOutput` pushes `backlogOutput(proj)` after the state text, which is a one-line change. `bk` is a 2-line `~/.local/bin/bk`
(`exec node "$BANK_FRAMEWORK/bin/bank.mjs" bd "$@"`) installed by each adapter, so both CLIs get the same command, the same actor policy and the same BEADS_DIR.
We don't use `bd prime`: it is about 1-2k tokens of generic command reference (docs/integrations/claude-code.md), and our block is 8 lines.
**5. Protocol and curator edits.** bank-protocol.md: replace the ":14 Taking an item ... create that file first" sentence with
"Items: `bk` only. Claim before starting (`bk update <id> --claim`); a refused claim means pick another item. New open item → `bk create`, not state or log."
curator.md adds step 1b: unresolved `Open:` lines in logs → `bk create` (then the log can be deleted). Step 2b: an in_progress item whose assignee branch
is merged or gone → ask y/n to close it with the merge sha, else `bk update <id> --status open --assignee ""`. Step 7 stages `bk export -o backlog.jsonl`.
That clears the gap "unresolved items have no home when the log is deleted" (grounding §3).
**6. Non-git / non-code projects.** `--project <p>` for one-off commands. For session start (ADR :14 amendment): when cwd isn't git and
`work/<basename(cwd)>/.beads` exists, project = basename(cwd). It's opt-in by the dir existing, so there is no config file.
**7. Superseding ADR (00xx-beads-backlog), exact lines:**
- "Backlog items are WORK and live in a beads (`bd`, Dolt) workspace at `work/<project>/.beads/`. Its Dolt database is the source of truth for items only, gitignored in the bank. `/curate` commits `bd export` as `work/<project>/backlog.jsonl` for review and restore. Markdown stays the source of truth for RULES, KNOWLEDGE, state and logs." (supersedes :12 and :25 for items)
- "Sessions write items through `bk` (bank.mjs wrapper); bd's Dolt auto-commits are not bank commits; only `/curate` commits to the bank's git." (clarifies :18)
- "Item logic (claim, dependencies, ready) is delegated to `bd`; bank.mjs owns only project/actor resolution and the context block." (amends :19)
Does beads violate :25? **Yes.** The source of truth is a database, not markdown, and per-change history lives in Dolt, not git. The reason given in :25,
"not diffable or reviewable in git", is met only partly: `backlog.jsonl` gives a git diff at each /curate, and `bd`/Dolt keep a cell-level history in between.

## Tradeoffs accepted
- We accept a second source of truth (Dolt) for one data type in exchange for an atomic CAS claim, a computed `ready` over a typed dependency graph
  (`blocks`, `parent-child`, `related`, `discovered-from`), and hash IDs that don't collide across parallel sessions (FAQ). Building those ourselves costs more.
- We accept that review happens per /curate, not per change. Between runs the backlog is inspectable only with `bk`, not git.
- We accept a single-writer file lock on each project's DB. Sessions serialize per command (ms), and the server mode stays an upgrade path (`bd init --server`).
- We accept an external binary: brew install, darwin_arm64 release tarball 48 MB (GitHub release asset size), Go, plus the upgrade discipline
  (schema version guard: an older binary refuses a newer DB, README "Schema Version Guard"). The repo is pushed daily, so pin a version per machine.
- We accept that `bk` is a wrapper that looks like a pass-through. It isn't: actor pinning is the whole claim guarantee, and it is the single place for BEADS_DIR.
- Restore is `bd init --from-jsonl` from the last export, which loses claims and changes made since that /curate. `bd dolt push` to the bank origin's
  `refs/dolt/data` would fix that (sync-concepts.md) but adds a second sync channel, so it stays out until a second machine exists.

## Alternatives considered
- **Markdown backlog plus an mkdir/O_EXCL claim lock in bank.mjs.** It keeps ADR :12/:25 intact and is diffable per change. We would hand-write claim, release,
  stale detection, dependencies and ready; that is a shallower interface built at our own cost, and it repeats what bd already ships and tests.
- **bd's default `.beads/` inside each project repo.** It violates ADR :12 ("nothing from the bank is committed into project repos") and has no home for non-code projects.
- **One bank-wide workspace (`work/.beads`) with a `project:` label.** Cross-project deps would be native, but it breaks "scope = folder" (README:15) and puts every project behind one lock.
- **JSONL as the git-tracked source, re-imported each session.** The docs reject it: import is upsert-only and cannot express deletes (sync-concepts.md).
- **`bd setup claude` + `bd prime` + AGENTS.md.** These are per-CLI, generic, 1-2k tokens, and write into project repos. We already own the session-start hook.

## Open questions and risks
1. Does embedded mode wait on the file lock or fail at once ("database is locked")? Unverified. It decides whether `bk` retries or we move to `--shared-server`.
2. Is the 48 MB binary plus Dolt on each machine acceptable for the "no complexity" goal, versus about 40 lines of mkdir-lock markdown?
3. Do we keep `backlog.jsonl` in the bank (git diff per /curate) or use `bd dolt push` to the bank remote (full history, a second sync channel)?
4. Accept the non-git rule in §6 (basename(cwd) when `work/<name>/.beads` exists), or require `--project` every time?
5. Risk: bd's surface is huge (molecules, wisps, gates, federation). The protocol lists 4 commands, and `bk` refuses only memory/setup verbs.
6. Unverified: the `bd create --deps discovered-from:<id>` flag form; the exact `--json` field names (`id,title,priority,status,assignee`); the opencode
   agent's env for `CLAUDE_SESSION_ID` (falls back to ppid).

## Next implementation step
Spike in `/tmp` (not the bank): `BEADS_DIR=/tmp/b/.beads bd init --stealth`, two shells racing `bd update X --claim` with different
`BEADS_ACTOR`, plus a concurrent write to see lock behavior. This settles Q1 before `bank.mjs bd` is written.
