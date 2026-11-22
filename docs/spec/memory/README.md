# Memory: bank

## Purpose

The bank serves the goal in `docs/goals.md` section "bank-memory": it holds the rules, skills, knowledge and work state of every project in one git repo, loads the right part into each session, and lets the agent find, record and share the rest.

## Terms

- **Bank**: the data repo, first match of `paths.memory_bank` (env `MEMORY_BANK`), `~/.config/luna-bank/bank` (link made by `bank setup`), `~/bank` (`bin/infra/roots.mjs:11-13`).
  This repo holds code only; nothing from the bank is committed into a project repo.
- **Project**: the basename of the parent of `git rev-parse --git-common-dir` of the cwd, so every worktree of a repo has one name; a submodule takes its module name, a bare `x.git` gives `x`; outside a git repo it is `''` and only global content applies (`bin/infra/git.mjs:15-19`).
- **Scope**: `<project>` or `global`, the folder under a layer; membership tests per layer: `protocol/protocol.md` and `protocol/glossary.md`.
- **Uncurated**: a log or stub in `work/<p>/log/`; curate moves resolved files to `work/<p>/log/archive/` ([curator](curator.md)).

### Layers

| Folder | Holds | Reaches a session | Lint by `check` |
|---|---|---|---|
| `rules/<scope>/<slug>.md` | how to behave, every session | session start: Claude Code reads `rules/global/` through the `~/.claude/rules/bank` link (`bin/feature/setup.mjs:148`), `context rules` prints the project scope; opencode gets both through `context rules --global` | `ruleProblems()` |
| `skills/<scope>/<name>/SKILL.md` | how to act at a moment of use | global: linked into the CLI skills dir by `skills-sync` ([adapters](adapters.md) step 3); project: one index line each in `context skills` | `lintSkills()` |
| `knowledge/<scope>/<slug>.md` | durable facts | INDEX at session start (global + project); bodies by `search` | `noteProblems()` |
| `guards/<scope>/<id>/` | one enforced behaviour each | the dispatcher ([guards](guards.md)) | `guardProblems()` |
| `work/<project>/` | task and session state; not a layer (`bin/entity/layers.mjs:15`) | claimed item and backlog list in `context works`; logs by `recent` and curate | log format warns only |

`curate/decisions.jsonl` (curate ledger) and `.cache/` (self-gitignored, rebuildable) are not layers and never load.

### Bank layout

```
rules/<scope>/<slug>.md
skills/<scope>/<name>/SKILL.md
knowledge/<scope>/<slug>.md            # knowledge/<project>/overview.md: project pointers (protocol/knowledge.md)
guards/<scope>/<id>/                   # GUARD.md, check.mjs, fixtures/ (guards.md)
work/<project>/log/<YYYY-MM-DD>-<HHMM>-<slug>.md
work/<project>/log/<YYYY-MM-DD>-<HHMM>-stub-<id8>.md
work/<project>/log/archive/            # curated logs and stubs
work/<project>/backlog/<id>.md         # open item
work/<project>/backlog/<id>.claim      # item link
work/<project>/backlog/done/<id>-<YYYY-MM-DD>.md
work/<project>/docs/<item-id or date-slug>/<date>-<slug>-<type>.<ext>
docs/<project>/                        # durable docs, mirrors repo docs/ (repo takes no docs PRs)
work/<project>/RENAMES.md
curate/decisions.jsonl
.cache/                                # bank.db, backlog-sync.json, sync-fail, context-off, context-off-subagent, sweep-seen, curate/
```

### File formats

Writing rules for each file are owned by the protocol references (`protocol/knowledge.md`, `protocol/log.md`, `protocol/backlog.md`, `protocol/rule-skill.md`); this table states only what code reads or rejects.

| File | Fields code reads | Rejected or warned by |
|---|---|---|
| Note | frontmatter `created`, `summary` required (`source` in frontmatter for `overview.md`/legacy, or per-fact `(source: ...)` in body); `invalid_at` in frontmatter drops note from INDEX, search and stale-ref lint; per-fact `invalid_at:` drops line from search and stale-ref lint | `bin/entity/note.mjs` |
| Rule | frontmatter required with `source` (not a url) and `created`; `paths:` is an error | `bin/entity/rule.mjs:16-22` |
| Learned skill | `name` equal to the folder, `description` one line in double quotes, at most 250 chars, `source` (not a url), `created`; optional `match-command` (glossary Learned skill), a valid regex | `bin/entity/skill.mjs:48-67` |
| Log | headings `Done:`, `Failures:`, `Lessons:`, `Facts:`, `Open:` in order, plain; `session:`, `cwd:`, `closed:` frontmatter | warn only, `bin/feature/check.mjs:73-79` |
| Stub | header line, `session:`, `transcript:`, `cwd:`, `branch:`, `item:`, `user turns:`, `tool uses:`, `user:`, `denied:`, `bank writes:`, `files modified:`, `files read:`, `bank items used:`, `signals:`; frontmatter `closed:`, `started:` (content below) | written only by `log-stub` (`bin/entity/stub.mjs:112-118`) |

Stub content (`bin/entity/stub.mjs`, `bin/feature/log-stub.mjs`):
- **Header and pointers**: `# Log stub (<event>): session wrote a log; transcript for signals only` or `session left no log`, then `session:`, `transcript:`, `cwd:`, `branch:` and, when the branch claims an item, `item: <id>`.
- **User excerpts**: `user:` holds turn 1 (`- L<n>: <text>`), later turns (`- L<n> mid: ...` or `- L<n> after interrupt: ...`), each clipped to 160 chars and redacted by `SECRETS`; over `USER_MAX` (8) lines, the middle becomes one `- (+k omitted)` line, keeping turn 1 and the latest. `denied:` holds up to 10 denied tool calls, 100 chars each.
- **Bank writes**: `bank writes:` lists the bank commands and bank-file writes the session made.
- **Files sections**: `files modified:` (`- <path> t<turn> L<line>`, or `- <path> (sub)` for a subagent write) and `files read:` (at most `READ_MAX` 15 paths) share `FILES_CAP` 4,096 bytes, modified first; an over-cap section keeps its first and last entries and one `- (+k omitted)` line.
- **Bank items used**: `bank items used:` lists `<layer>/<scope>/<name>: read|skill|search|injected` per bank item the session used, sharing its own cap `ITEMS_CAP`; the Used row of the audit spec owns the scope.
- **Signals**: `signals:` is written when the session counted at least one tool error (`ERROR_AT`): `- tool errors: <n>` and up to 3 distinct error lines. An end event writes it; opencode writes it on every run.
- **Curator hint**: the last line tells the curator to read only the signals when the session wrote a log, else to triage from `user:`, `denied:` and `bank writes:`.

### Backlog item format

The item format is owned by `protocol/backlog.md`; code reads these parts.

| Part | Form | Read by |
|---|---|---|
| Id | file name; new id `^[a-z0-9][a-z0-9-]*$`, at most 60 chars | `okNewId()`, `bin/entity/backlog.mjs:116-121` |
| `kind:` | frontmatter, one of `fix`, `feat`, `chore`, `decision`; any other value reads as no kind | `bin/entity/backlog.mjs` (`KINDS`) |
| `status:`, `assignee:`, `waits-on:`, `dispatch:` | frontmatter explicit lane (`STATUSES`), Orca agent id, blocker item/condition (`todo` only), Orca dispatch id (`running`) | `bin/entity/backlog.mjs`, `bin/feature/backlog.mjs` |
| Title | first `# ` line; the id when absent | `bin/entity/backlog.mjs` |
| `Intent:` | first `Intent:` header line (before `## `) | `intentOf()`, `bin/entity/backlog.mjs` |
| `Parent:` | a `Parent: <id>` line in the header before `Todo:` or `## ` | `parentOf()`, `bin/entity/backlog.mjs` |
| `Plan:` | first `Plan:` header line (before `## `) | `planOf()`, `bin/entity/backlog.mjs` |
| Open Todo | each `- [ ]` line; numbered 1..N in `show`, updated by `backlog todo` | `bin/entity/backlog.mjs` |
| `## Notes` | optional item context (work doc pointer, gotchas), updated during work | `notesOf()`, `bin/entity/backlog.mjs` |
| `## Comments` | append-only `- YYYY-MM-DD HH:MM <author>: <text>` lines | `commentsOf()`, `appendComment()`, `bin/entity/backlog.mjs` |
| Link `<id>.claim` | line 1 branch, `checkout: <git common dir>`, `linked: <ISO time>`; `ownerOf()` compares line 1; `linkOf()` requires all 3 fields | `bin/entity/backlog.mjs` |
| `Done:` line | `Done: <evidence>[, branch <b>]`, appended in `done/`; the last one gives the branch | `bin/entity/backlog.mjs` |
| `Cause:` and `catchable:` lines | on a `kind: fix` item: `Cause: <path:line or PR n>`, `catchable: yes\|no`; kept in `done/`; `backlog done` and `backlog sync` warn when missing | `causeWarning()` in `bin/entity/backlog.mjs` |

- **Item status and drift**: explicit `status:` (`triage`, `todo`, `ready`, `running`, `review`, `blocked`, `done`) owned by `protocol/glossary.md` "Item status". `itemState()` (`bin/entity/backlog.mjs`) keeps derived lifecycle facts (`done`, `in review`, `in worktree`, `idle`, `open`) only as `[drift: ...]` when `status:` disagrees with link, cache or `git worktree list`, plus flag `gh as of <age>`.
- **Sync cache**: `.cache/backlog-sync.json`, `{"<project>/<id>": {pr, prState, base, at, ghOk}}`, written only by `backlog sync`; a missing or corrupt file reads as `{}` (`bin/entity/cache.mjs:22-42`).
- **Context switch**: `.cache/context-off` (main: `rules`, `index`, `skills`, `works`) and `.cache/context-off-subagent` (`rules`, `skills`), one name per line, missing file = all on (`bin/entity/context-switch.mjs:7-24`).

## Steps

Each step has one failure table: Input | Rejects/failure | How (exit, message, skip) | Check owner | On failure (state left, what resumes, what the user sees).
Citations are against `main` at commit f1746963; `ctx` stands for `bin/feature/context.mjs`, `bl` for `bin/feature/backlog.mjs`.
Which CLI event runs which command is owned by [adapters](adapters.md); this spec owns what each command does.

Failures shared by every command:

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| `config/defaults.json` | missing or unparsable | stderr `bank: config: ...`, exit 1 | `bin/bank.mjs:7-11` | nothing runs until the checkout is repaired |
| command name | unknown | usage on stderr, exit 2 | `bin/bank.mjs:24-27` | none |
| stdin of `log-stub`, `context-check`, `git-guard`, `guard run` | a TTY | usage, exit 2 | `bin/bank.mjs:34-38` | none |

### 1. Session-start inject

- **Run by**: the adapters at session start, `/clear` and `/compact`; Claude Code `resume` re-runs only rules, works and skills ([adapters](adapters.md) step 2).
- **Input**: cwd (gives project and branch), the bank, the context switch file, `protocol/glossary.md`, `protocol/protocol.md`.
- **Accepts**: `bank context <sub>` prints one block to stdout and always exits 0 (`ctx:214-249`).

| Sub | Prints | Bound |
|---|---|---|
| `glossary`, `protocol` | the file with `${MEMORY_BANK...}`, `${BANK_BIN}`, `${BANK_REF}` replaced by real paths (`ctx:29-33`) | `cap()` |
| `rules` | `# Bank rules: ...` then every project rule body in name order; `--global` puts every `rules/global` body first; nothing is shed (`rulesOutput`) | Claude Code: whole rules under `OUT_MAX`; the rule that would pass it and every later one are listed by absolute path under `# Bank rules past the output cap: Read each file now and follow it`, never cut mid-rule; `--global` uncapped |
| `index` | `INDEX_HEADER` (search command, fallback `rg`), then `## <scope>` and `- <slug>: <summary>` per valid note with a summary, project then global, each row clipped to 80 chars (`ctx:130-149`, `bin/entity/note.mjs:22-30`) | over 119 rows: the current project's rows stay in full and global folds to one line `- knowledge/global: <n> notes (<slugs>)` clipped to 80 chars; when the project rows alone still pass the cap, each scope folds to one line (`indexOutput`) |
| `skills` | `# SKILLS: ...` then `- <name>: <description> (<path>)` per project skill with a description (`ctx:153-169`) | `SKILLS_MAX` 40 lines and under 9,000 chars, then `- (+n more not listed)` |
| `works` | `# Bank works: ...`: the item linked to this branch (path, title, `Status:` when set, `Intent:`, open Todo lines, a pointer to its `## Notes` for item context and the previous session log's `Handoff:`), the uncurated count with "→ user can run /curate", one curate notice line, the other open items one `itemLine()` each sorted by `byTaken()` (explicit status lane `review`, `running`, `blocked`, `ready`, `todo`, `triage`, then unset by derived state, then id), with an `intent:` line, then a `Cleanup` block (`ctx:108-137`) | `BACKLOG_MAX` 30 items then `…n more`; `CLEANUP_MAX` 10 lines then `…n more cleanup lines`; `cap()` |

- **Cleanup lines** (`ctx:43-62`): `idle link:` for idle items the 30-item cap cut; `worktree of done item:` and `worktree without item:` for worktrees of this repo, never the main one or the current branch's; `<id>: all children done`; up to 5 open Todo lines of each item done in the last 2 days.
- **Sync notice**: while `.cache/sync-fail` exists, `works` prints one line `bank not synced: <reason>` before the curate notice, until a sync succeeds and removes the file.
- **Curate notice**: the `works` block tells the user "→ user can run /curate" (`ctx:121`); `protocol/protocol.md` "Log" tells the agent only the user starts /curate and never to offer it.
- `cap(s)` keeps output under `OUT_MAX` 10,000 chars by cutting at 9,960 and appending `[truncated to output cap]` (`bin/infra/fs.mjs:29-34`).

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| sub | unknown | usage on stderr, exit 0 | `ctx:231-233` | nothing injected |
| sub | switched off | prints nothing, exit 0 | `ctx:235` | the part is absent until `context on` and the next start |
| bank | missing | `rules` prints the `NO_BANK` line on stderr, stdout empty; `protocol`, `glossary`, `works` print nothing; `index`, `skills` find no files and print nothing | `contextMain` | no bank text reaches the model on any CLI |
| `protocol/glossary.md`, `protocol/protocol.md` | missing or empty | prints `bank: <file> missing at <path>` | `ctx:32-33` | the session gets no protocol; `check` errors |
| a rule, note or skill file | unreadable | stderr `bank: skipped <file>`, file left out | `bin/infra/fs.mjs:26` | other files still print |
| skills dir (`skillsHome()`) | unreadable | `bank check` warn `skills: cannot read <dir> (<code>); description budget not checked`; the budget total counts what was read before the error | `bin/entity/skill.mjs:93` (`skillsWarnings`) | other `bank check` findings still print; fix the dir permissions and rerun |
| project | none (not a git repo) | `rules` prints nothing; `index` prints global only; `skills` nothing; `works` only the curate notice | `ctx:37,132,154,102` | global content only |
| backlog read | throws | `works` prints `backlog: unavailable` in place of item and list | `ctx:118` | the session sees no backlog this start |
| cleanup | throws | the block is dropped, the list stays | `ctx:115-116` | no cleanup lines |
| curate notice | any error | line dropped | `ctx:79` | none |
| any sub | exception | stdout `bank: context <sub> failed: <msg>`, exit 0 | `ctx:247` | that line is injected in place of the block |
| rules over 10,000 chars (Claude Code) | cap | rules past the cap listed by path | `rulesOutput` | the agent Reads the listed files |
| INDEX over 119 rows | cap | global folded to one line | `indexOutput` | the agent sees global counts and a few slugs; project summaries stay |

- **Not checked**: the total size of the inject at load time; `check` warns when the whole session-start load passes `CONTEXT_WARN` (step 10).
- The subagent inject (`context subagent --cli <cli>`) is owned by [adapters](adapters.md) step 4; `context agent <role>` by [curator](curator.md).

### 2. Context switch

- **Run by**: the user, `bank context off|on [--subagent] [name...]` and `bank context status`; `bank ui` writes the same files.
- **Accepts**: no name means all names of the group; prints the new on and off lists, the moment it applies (next session start, `/clear` or `/compact`; next subagent start with `--subagent`) and a note that global rules on Claude Code and CLI-dir skills are not switched; exit 0 (`ctx:175-192`).

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| bank | missing | stdout `NO_BANK`, exit 0 | `ctx:176` | none |
| `works` with `--subagent` | not in the subagent group | stderr `bank: works never goes to subagents`, exit 0 | `ctx:179` | file unchanged |
| name | unknown | stderr names the valid ones, exit 0 | `ctx:180-181` | file unchanged |
| switch file | write fails | stdout `bank: context <sub> failed: <msg>`, exit 0 | `ctx:190` | previous state kept |

### 3. Backlog verbs

- **Run by**: the agent and dispatcher per `protocol/protocol.md` "Backlog item" and `protocol/backlog.md`.
- **Input**: `bank backlog <verb> [args] [--project p]`; project from `--project` or cwd (`bin/feature/backlog.mjs`); branch from cwd (or `--branch`/`--checkout` for `claim`).
- **Accepts**:
  - `list`: one `itemLine()` per open item (`- <id>[: <title>] [<kind>] [<status>] [waits-on: ...] [drift: ...] [gh as of ...] @<assignee> <owner> PR <n>`), plus `parent: <id> (open|closed)` and `blocked: <last comment>` when `status === 'blocked'`.
  - `show <id>`: bounded read view (`formatShow()`: frontmatter, Intent, Parent, Plan, numbered open Todo lines, Notes clipped to 8 KB, latest 30 comments each clipped to 2 KB with `N older comments` when more exist).
  - `add "<title>" --kind <k> [--intent "<finish line>"] [--parent <id>] [--id <id>] [--source <s>] [--assignee <agent>] [--waits-on <item|condition>]`: writes the item with `created:`, `kind:`, `status:` (derived via `deriveLane()`: `triage` without `--intent`, `todo` with `--waits-on`, else `ready`), optional `assignee:`, `waits-on:`, `source:`, `# <title>`, `Intent:`, `Parent:`, `Todo:`, with exclusive create; removes a leftover link of that id; prints the id.
  - `status <id> [<status>] [--intent <s>] [--waits-on <item|condition>] [--dispatch <id>] [--comment "<text>"] [--by <author>]`: validates explicit status transitions (`triage`, `todo`, `ready`, `running`, `review`, `blocked`; `done` refused; `<status>` optional when `--intent` or `--waits-on` is given, deriving pre-dispatch lane via `deriveLane()` while keeping `running`/`review`/`blocked`/`done` dispatcher-set) and required `Intent:`/`assignee:` (`running` only)/`waits-on:`/`--comment`; updates frontmatter (`waits-on` cleared off `todo`) and appends optional comment.
  - `assign <id> <agent> [--reason "<text>"] [--comment "<text>"] [--by <author>]`: sets `assignee:` and appends an assignment comment (no-op when already assigned to `<agent>` with no reason).
  - `comment <id> "<text>" [--by <author>]`: appends a dated comment line under `## Comments` (author defaults to `assignee:`, else `dispatcher`).
  - `todo <id> (--add "<text>" | --done <n> | --replace <n> "<text>")`: marks 1-based open Todo lines done (`--done` repeatable or comma-separated), replaces 1-based open Todo line text in place without changing checkbox state (`--replace` repeatable, rejects overlap with `--done`), and/or appends open lines (`--add` repeatable), rejecting unknown or foreign flags and preserving `## Notes` and `## Comments`.
  - `claim <id> [--branch <b> --checkout <dir>]`: from a linked worktree on a branch (or from main checkout with `--branch` + `--checkout`), writes the 3-line link by `linkSync` under `withItemLock()` (atomic, one winner); a re-claim by the same branch succeeds.
  - `release <id>`: removes the link; `drop <id>`: removes item and link.
  - `done <id> [--evidence <path>]`: runs `closeItem()` under `withItemLock()` — sets `status: done`, clears `waits-on:`, preserves `## Notes` and `## Comments`, appends `Done: <evidence>, branch <owner>` (`Done: closed by hand` without `--evidence`), writes a temp file and links `done/<id>-<today>.md` exclusively (`linkSync`), unlinks the open item, removes the link, warns on stderr (`causeWarning()`) when `kind: fix` lacks `Cause:` or `catchable: yes|no`, and prints `done <id> -> <path>` plus a reminder to update the session log.

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| bank | missing | stderr `NO_BANK`, exit 2 (`sync --bg`: exit 0, silent) | `backlogMain` | none |
| verb | missing or unknown (`rename` removed) | usage, exit 2 | `backlogMain` | none |
| project | missing or not `^\w[\w.-]*$` | stderr, exit 2 | `backlogCmd`, `bin/entity/project.mjs` | none |
| id or title | missing | stderr, exit 2 | `backlogCmd` | none |
| `add` `--kind` | not a kind | usage, exit 2 | `addVerb` | none |
| `add` title | empty, or over 5 slug words | stderr, exit 2 | `addVerb` | none |
| `add` id | bad format or over 60 chars | stderr, exit 2 | `addVerb` | none |
| `add` `--parent` | not an open or done item | stderr, exit 2 | `addVerb` | none |
| `add` `--intent` | flag passed empty | stderr, exit 2 | `addVerb` | none |
| `add` `--assignee` / `--waits-on` | empty/invalid token, list `--waits-on`, `--waits-on` without `--intent`, self or done target | stderr, exit 2 | `addVerb` | none |
| `add` id | file exists, also by a race | `<id> exists; pick another --id`, exit 2 | `addVerb` | none |
| `status` transition | invalid status, `done`, missing `Intent:`/`assignee:` (`running`)/`waits-on:`/`--comment`, open `waits-on`, malformed list | stderr, exit 2 | `statusVerb` | item unchanged |
| `assign`, `comment`, `todo` | missing/invalid `<agent>`, `<text>`, `--done` index, `--add`, `--replace` index or text, `--done`/`--replace` overlap, or unknown/foreign `todo` flags | stderr, exit 2 | `assignVerb`, `commentVerb`, `todoVerb`, `updateTodos` | item unchanged |
| other verbs, id | no open item | `unknown item <id>; run backlog list`, exit 2 | `backlogCmd` | none |
| `claim` cwd | main checkout (without `--branch` + `--checkout`) | stderr with the `git worktree add` command, exit 1 | `resolveClaimTarget` | not linked |
| `claim` branch | detached HEAD or no git | stderr, exit 1 | `resolveClaimTarget` | not linked |
| `claim` `--branch` / `--checkout` | paired flag missing, bad branch, nonexistent or non-git dir | stderr, exit 2 | `resolveClaimTarget` | not linked |
| `claim` link | held by another branch | stdout `<id> taken by <owner>`, exit 1 | `claimVerb` | the other link stays |
| `claim` item | done while linking | link removed, exit 2 | `claimVerb` | not linked |
| `release`, `drop`, `done` | link held by another branch, no `--force` | stdout `<id> taken by <owner>`, exit 1 | `releaseVerb`, `dropVerb`, `doneVerb` | unchanged |
| `done` `--evidence` | no path after it | stderr, exit 2 | `doneVerb` | not done |
| `done` | `done/<id>-<today>.md` exists | `<id> already marked done`, exit 2 | `doneVerb` | item stays open |
| `done` without `--evidence` | accepted | `Done: closed by hand` | `doneVerb` | none |
| any verb | unexpected exception | stderr `bank: backlog: <msg>`, exit 2 | `backlogMain` | `mutateItem()`/`closeItem()` keep item writes atomic under `withItemLock()` |

- **Not checked**: `claim` in two sessions of one worktree, or after `git worktree add -f` on the same branch; legacy one-line `.claim` files are ignored by `linkOf()` (3-line link required).

### 4. Backlog sync

- **Run by**: `bank backlog sync --bg` at session start (detached, [adapters](adapters.md) step 3), or by hand without `--bg`.
- **Input**: open items with a link; per link `gh repo view` and `gh pr list --head <branch>` in the recorded checkout (`bin/infra/gh.mjs`); the sync cache.
- **Accepts** (`bin/feature/backlog-sync.mjs`): a landing PR is one whose base is the default branch.
  An open landing PR caches `prState: OPEN`.
  A landing PR merged after `linked:` closes the item atomically via `closeItem()` (`bin/entity/backlog.mjs`, `failOpenLockSetup: true`): under `withItemLock()`, sets `status: done`, clears `waits-on:`, preserves `## Notes` and `## Comments`, appends `Done: PR <n> merged <date>, branch <b>`, writes a temp file and links `done/<id>-<today>.md` exclusively (`linkSync`), unlinks the open item, and removes `.claim`. `syncBacklog()` drops the cache entry, emits `moved <id>: PR <n> merged <date>, <k> open Todo lines left`, and appends `causeWarning()` if `kind: fix` lacks `Cause:` or `catchable: yes|no`.
  Otherwise the newest landing PR (or none) is cached; the cache is written once, by temp file and rename.
  After closing landed items, `syncBacklog()` scans open `todo` items whose `waits-on:` names a done item id (`okId()` and `!isOpen()` and `doneChecker()`): under `mutateItem()` (`failOpenSetup: true`), derives the next lane via `deriveLane()` (`ready`, or `triage` without Intent), clears `waits-on:`, and emits `<id>: todo -> <next> (<waitsOn> done)`.

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| project | none | stderr, exit 0 | `syncVerb` | none |
| `--bg` | spawn fails | stderr, exit 0 | `syncVerb` | next session start retries |
| item | no link | cache entry removed | `syncBacklog()` | state `open` |
| link | checkout missing | skipped | `syncBacklog()` | drift `checkout missing` |
| `gh` | missing, error, timeout, bad JSON | cache entry kept with `ghOk: false` | `syncBacklog()`, `bin/infra/gh.mjs` | flag `gh as of <age>` in `list` and `works` |
| `done/` file | exists | no move | `closeItem()`, `bin/entity/backlog.mjs` | cache entry removed; the item stays open with its link |
| close / unlink | temp write, `linkSync`, or source unlink fails (non-ENOENT unlink rolls back `dest`) | throws, caught per item; stderr `bank: backlog sync: <id>: <msg>` | `closeItem()`, `syncBacklog()` | open item, link and cache kept; other items go on |
| lock setup | cache dir setup fails | fails open and runs `closeItem()` unlocked | `withItemLock()` (`failOpenLockSetup: true`) | atomic `linkSync` prevents duplicate `done/` files |
| one item | exception | stderr `bank: backlog sync: <id>: <msg>` | `syncBacklog()` | other items go on |
| cache | write fails | stderr `bank: backlog sync: cache: <msg>`, exit 0 | `syncBacklog()` | old cache read next time |

- With `--bg` the child's stdout and stderr go nowhere; the user sees a move only as a `done` item in the next `works` cleanup.

### 5. Session log and close

- **Run by**: the agent writes and updates one log per session per `protocol/protocol.md` "Log" and `protocol/log.md`; `/log final` runs `bank log-close <file>`.
- **Accepts**: `log-close` stamps `closed: <now>` into the file's frontmatter, so curate takes it without the fresh wait (`bin/entity/log.mjs:19-23`).
  At an end event `log-stub` stamps `closed:` (last record time), `session:` and `cwd:` into each log the session wrote with Write or Edit, and `session:`, `cwd:` only into a log found by Bash redirect or heading match (`bin/feature/log-stub.mjs:222-225`).

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| `log-close` file arg | missing | usage on stderr, exit 0 | `bin/cmd/log-close.mjs:7-10` | not closed |
| file | does not exist | stderr `bank: log-close: file not found`, exit 0 | `bin/entity/log.mjs:21`, `bin/cmd/log-close.mjs:13-15` | not closed; curate waits for the fresh window |
| log headings | missing or out of order | `check` warns | `bin/feature/check.mjs:73-79` | log kept; curate reads it as is |
| `closeLogFile` or stamp write at an end event | throws | swallowed, no message | `log-stub.mjs:223-224` | the log is left unstamped (no `closed:`); curate waits for the fresh window |

### 6. Stub and sweep

- **Run by**: `log-stub` at session end and compaction, `log-sweep --bg` at session start ([adapters](adapters.md) steps 3, 9 and 10, which own their failure rows).
- **Accepts**: one stub per session with user text, also when the session wrote a log, rewritten in place on every run through a temp file and rename (`bin/feature/log-stub.mjs:210-242`); content per File formats; user text and paths redacted by `SECRETS` (`log-stub.mjs:54`); no assistant text, no LLM.
  An end event sets `closed:` to the last record time; `signals:` lists up to 3 tool error lines when at least one counted error occurred (`log-stub.mjs:220-227`).
  The sweep replays at most 20 idle Claude Code and opencode sessions of the last 7 days whose end hook never ran (`bin/feature/log-sweep.mjs:85-112`).
  Per-CLI transcript reading and the shared rows of `log-stub` (hook JSON, bank, cwd, temp dir) are owned by [adapters](adapters.md) step 10.

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| session id | not `[\w-]{8,}`, or no source applies | returns, no stub | `log-stub.mjs:211-214` | none |
| transcript | read fails (records null) | pointer stub written | `log-stub.mjs:218-219` | the stub names the transcript only |
| transcript | read ok but no user text | no stub | `log-stub.mjs:219` | nothing to curate |
| stub file | temp write or rename throws | stderr `bank: log-stub: <msg>`; the dot-name temp file is never listed | `log-stub.mjs:240-241`, `bin/cmd/log-stub.mjs:7` | the previous stub stays whole |
| `log-stub` | any failure | exit 0 | `bin/cmd/log-stub.mjs:7-8` | the hook never blocks the session |
| sweep bank | missing | returns, nothing scanned | `log-sweep.mjs:89` | none |
| sweep lock | held, or cache dir not writable | returns, nothing scanned | `log-sweep.mjs:90-91` | the next session start retries |
| sweep writer | throws or writes no record | counted skipped; session ledgered by transcript mtime | `log-sweep.mjs:102-106` | not replayed until its transcript changes |
| sweep | unexpected exception | stderr `bank: sweep: <msg>`; lock released in `finally` | `log-sweep.mjs:107-111` | sessions after the failure wait for the next run |
| `log-sweep` | any failure, or `--bg` spawn fails | stderr, exit 0 | `bin/cmd/log-sweep.mjs:10-19` | none |

### 7. Recent

- **Run by**: the agent per `protocol/protocol.md` "Log" Read.
- **Accepts**: `recent [--days N]` (default 2): per project, current first, one line per log newest open time first: open time, close time or `open <age>` or `curated, no close time`, slug, and the Intent of the item its first `(backlog <id>)` tag names; stubs are not listed (`bin/feature/recent.mjs:9-12`, `bin/entity/log-list.mjs:77-84`).
  `recent --file <path>`: up to 8 sessions of the current project whose stub lists the path as modified or read, modified and narrow sessions first, each with branch and why (`bin/feature/recent.mjs:17-22`, `bin/entity/file-history.mjs:84-95`).
  Output is capped by `cap()`.

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| args | other than `--days <n≥1>` or `--file <path>` alone | usage, exit 2 | `recent.mjs:28-29` | none |
| bank | missing | stderr `NO_BANK`, exit 2 | `recent.mjs:30` | none |
| `--file` cwd | not a git repo | stderr, exit 1 | `recent.mjs:32` | none |
| any | exception | stderr `bank: recent: <msg>`, exit 1 | `recent.mjs:33,36` | none |
| result | empty | `no sessions logged` or `no sessions touched this file`, exit 0 | `recent.mjs:11,21` | none |

### 8. Search

- **Run by**: the agent per the INDEX header and `protocol/protocol.md` "Knowledge" Read; `bank ui`.
- **Input**: `bank search <terms...> [--k N] [--fts-only|--sem-only] [--json]`, or `bank search --index`; notes under `knowledge/`; ollama at `paths.ollama_host`, model `paths.embed_model` (`config/defaults.json`).
- **Accepts** (`bin/feature/search.mjs:196-262`): every call re-indexes changed notes by content hash into `.cache/bank.db` (FTS5 over the whole file, vectors per heading chunk); notes with `invalid_at` in frontmatter are dropped, and fact lines with `invalid_at:` are stripped before indexing.
  Hybrid ranks by reciprocal rank fusion of the BM25 list and the cosine list (cosine below 0.43 dropped unless FTS matched); terms are quoted and ORed, and in a mixed Vietnamese and English query only the English words go to FTS (`search.mjs:43-54`).
  Output per hit: `path<TAB>via<TAB>cos=|bm25=<n><TAB>summary` and `  > snippet`; `# no matches` when empty; `# mode: <status>` first when degraded; `--json` prints `{mode, status, results}` (`search.mjs:279-285,299`).
  Search covers `knowledge/` only (`knowledgeFiles()`, `search.mjs:131`; `protocol/protocol.md:54`): lessons of other projects are found with `rg -i` over `rules/`.
  Default k is 5; the embed step shares one 5 s budget (`timeouts.embed_budget_ms`); `--index` embeds every note with no shared budget and prints `indexed <n> notes, <m> chunks embedded`.

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| bank | missing | stderr `NO_BANK`, exit 2 | `search.mjs:294` | INDEX header tells the agent to fall back to `rg` |
| `node:sqlite` | cannot load | stderr `bank: search: <msg>`, exit 2 | `bin/cmd/search.mjs:5-8` | same fallback |
| terms | none usable (empty or only `AND OR NOT NEAR`) | usage on stderr, exit 0, no stdout | `search.mjs:297` | none |
| `--k` | not an integer ≥ 1 | stderr warning, k = 5 | `search.mjs:291` | none |
| ollama | down, slow, bad reply, model missing, budget spent | stderr warning; FTS only; `# mode: fts-only (<reason>)` | `search.mjs:219-222` | the agent translates terms to English (INDEX header) |
| `OLLAMA_HOST` | not loopback | refused, FTS only | `search.mjs:22` | note text never leaves the machine |
| embedding | stops part way | `# mode: hybrid (partial index: <n> notes not embedded)` | `search.mjs:210-218` | next call embeds the rest |
| cache | not writable | stderr warning; in-memory index for this call | `search.mjs:116-120` | slower call, no persistence |
| cache | busy | stderr warning; existing index used | `search.mjs:199` | changed notes indexed next call |
| cache | corrupt or old schema | `bank.db*` deleted, rebuilt once | `search.mjs:245-252` | a second failure exits 2 |
| any | unexpected exception | stderr `bank: search: <msg>`, exit 2 | `search.mjs:301` | `rg` fallback |

### 9. Sync

- **Run by**: `sync --bg` at Claude Code `SessionEnd` and opencode `location.shutdown` ([adapters](adapters.md) step 10); `curate commit` with `--msg`; the user.
- **Accepts** (`bin/feature/sync.mjs:15-180`): stages every changed bank file with `git add -A`, un-stages each file whose text matches a `SECRETS` pattern, commits with the `--msg` file or `bank: <project> <YYYY-MM-DD>`, then fetch, `rebase --autostash` when behind, push; prints `bank sync: pulled <n>, pushed <m>` or `up to date`.
  `--bg` spawns `sync` detached with stdio ignored and returns after 50 ms (`bin/cmd/sync.mjs:11-18`).
  Every `sync` run ends by writing the one-line reason to `.cache/sync-fail` when a file was held back or a step failed (no repo or detached HEAD, unresolved conflict or merge in progress, commit, fetch, rebase, autostash or push), and by removing the file when nothing was left behind (pushed, up to date, no remote); `bin/entity/cache.mjs` owns the file, so the `--bg` child with no stdio still leaves its failure where the next session start reads it (`context works` prints `bank not synced: <reason>`, step 1).

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| `--msg` | no path, or file unreadable | stderr, exit 1 | `bin/cmd/sync.mjs:10`, `sync.mjs:31-35` | nothing committed |
| bank | missing or not a repo | stderr, exit 1 | `sync.mjs:17-29,39-40` | none |
| bank HEAD | detached | stderr, exit 1 | `sync.mjs:43-47` | none |
| bank | unmerged paths or merge in progress | stderr, exit 0, nothing staged | `sync.mjs:50-59` | resolved by hand |
| a changed file | possible secret | stderr `held back <file> (possible secret <name>)`; left uncommitted | `sync.mjs:68-74` | stays local until edited; `.cache/sync-fail` names it |
| commit | fails | stderr, exit 0 | `sync.mjs:81-84` | changes stay staged; next sync retries |
| remote | none | `no remote, push skipped`, exit 0 | `sync.mjs:102-105` | local commit only |
| fetch | fails | an empty remote gets a first push; else stderr, exit 0 | `sync.mjs:107-121` | commit local; next sync retries; `.cache/sync-fail` names the reason |
| rebase | conflict or untracked files in the way | rebase aborted, stderr names the files, exit 0 | `sync.mjs:145-156` | commit local; resolved by hand |
| autostash | apply conflict | stderr names files and the stash sha, exit 0, no push | `sync.mjs:157-163` | changes kept in the stash |
| push | fails | stderr, exit 0 | `sync.mjs:169-175` | commit local; next sync retries; `.cache/sync-fail` names the reason |

### 10. Check

- **Run by**: the user, `bank setup` (end), `curate commit` (as warnings), `bank ui` (Bank check card).
- **Input**: the bank; scope is global plus the current project, or every project outside a git repo (`bin/feature/check.mjs:141-148`); `protocol/`; the Claude Code settings and plugin install.
- **Accepts**: prints `bank check: ok` or `<n> error, <m> warn`, the errors, the warnings grouped, and a size table per scope; exit 1 on any error, else 0 (`check.mjs:246-268`).

| Kind | Finding | Citation |
|---|---|---|
| error | `protocol.md` or `glossary.md` missing; a `${BANK_REF}` ref missing or a ref file not named in `protocol.md`; a curate role heading missing | `check.mjs:38-70,152-155` |
| error | an unreadable layer file; note, rule, skill or guard lint problem | `check.mjs:157-166` |
| error | a possible secret in any layer, `work/`, bank `docs/<p>/` (may be absent), guard code, fixtures or the ledger (path:line and pattern name, never the match) | `check.mjs:182-196` |
| error | `pstack/models.md` or `pstack/version`: a registry row whose file is missing, a preset naming an unknown role or CLI, an empty Models table or cell, a model name outside the Models table in `agents/`, `pstack/` or the rest of `models.md`, or a missing/empty/invalid `pstack/version` | `check.mjs:160-161` |
| error | a ledger line that does not parse | `check.mjs:194` |
| error | a capped context output at 10,000 chars or more; INDEX over 120 lines | `check.mjs:199-200,224` |
| error | a guard's fixtures fail (`bank check` only) | `check.mjs:271-277` |
| warn | a capped output at 9,000 chars; `rules/global` or `rules/<p>` bodies over 10,000; learned skill descriptions over 10,000; the whole session-start load (glossary, protocol, global rules and skill descriptions, printed project rules, index, skills, works) over `CONTEXT_WARN` 45,000 per scope; INDEX collapsed | `check.mjs:201,205-225` |
| warn | in `work/<p>/docs/`: a loose file (`loose file; move it into an item or session folder`), a folder that is neither an open or done backlog item id nor `<YYYY-MM-DD>-<slug>` (`folder names no backlog item or session`); a missing `work/<p>/docs/` gives none; where docs go: `protocol/protocol.md` "Work doc" | `check.mjs:181,232-243` |
| warn | log headings; a guard with no dispatcher record; settings permission counts; plugin not installed; skill name clashes and description budget; knowledge refs with line numbers, missing paths (a `work/<p>/log/<name>` source also resolves at `log/archive/<name>`, where curate moves it) or unknown commits | `check.mjs:167-179,223-224,277-311` |

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| bank | missing | stderr `NO_BANK`, exit 1 | `bin/cmd/check.mjs:4`, `bin/bank.mjs:29-31` | none |
| any error finding | found | listed, exit 1 | `check.mjs:266` | the bank is unchanged; the user fixes the file |
| any warn finding | found | listed, exit 0 | `check.mjs:266` | none |

- **Not checked**: another project's files when run inside a repo.

### 11. UI

- **Run by**: the user, `bank ui [port] [--no-open]` (`bin/cmd/ui.mjs`, `bin/feature/serve.mjs`); default port 4777, bound to `127.0.0.1` (`serve.mjs:25,168`); keeps running.
- **Input**: the bank (`BANK`, real path), the trash dir `paths.trash_dir` or `~/.cache/bank-ui-trash` (`serve.mjs:24`).
- **Accepts**: lists every bank file under `KINDS` (`rules`, `knowledge`, `work`, `docs`, `skills`; `bin/entity/layers.mjs:17`): a file is a bank file when it is `.md`, or any kind under `work/<p>/docs/` or `docs/`, and no path part starts with `.` (`bankFile()`, `bin/entity/layers.mjs:19`), with item state, search, the Bank check card and the context switch (steps 2, 8, 10).
  `safe()` serves or deletes any bank file under `KINDS`, including `work/<p>/log/`, and refuses a symlink (`serve.mjs:87`); delete refuses a log or stub in `work/<p>/log/`.
  `GET /api/file` always answers `text/plain`, so a non-`.md` doc shows as source; `GET /api/open` serves an `.html` doc as a page under `Content-Security-Policy: sandbox allow-scripts` (null origin, no API access), opened in a new tab from its Open in browser button.
  `DELETE /api/file` moves the file to `<trash>/<ms timestamp>/<path>` and `POST /api/restore` moves it back (`serve.mjs:101-109,134-136`); nothing purges the trash (`serve.mjs:23`).
  `POST /api/commit` commits every changed bank file through `snapshotBank()` as a local snapshot and never pushes (`serve.mjs:154-159`, `bin/feature/sync.mjs:15-85`).
  The unpushed badge shows `ahead`, the count of `@{u}..HEAD`; null without an upstream (`serve.mjs:82-83`, `serve.html:1630-1634`).

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| bank | missing | uncaught `ENOENT` from `realpathSync`, exit 1 | `serve.mjs:22` | no server |
| port | in use | stdout `port <n> busy, assuming it is already running`, opens that URL | `serve.mjs:167` | the old server keeps serving |
| `Host` header | not `127.0.0.1:<port>` or `localhost:<port>` | 403 `bad host` | `serve.mjs:115` | none |
| mutating request | no `x-bank: 1` header | 403 `missing x-bank header` | `serve.mjs:117` | none |
| delete path | not a real `.md` under `KINDS`, or a symlink | 404 `not found` | `serve.mjs:87,135` | file unchanged |
| delete | move throws (cross-device copy fails) | 500 with the message; a failed copy removes the partial target | `serve.mjs:29,162` | file stays in place |
| delete | file is a log or stub (`work/<p>/log/*.md`, not `archive/`) | 403 `a log or stub leaves log/ only through curate` | `serve.mjs` `DELETE /api/file` | file unchanged |
| restore | bad id or path | 400 `bad id or path` | `serve.mjs:102` | none |
| restore | not in trash | 404 `not in trash` | `serve.mjs:104` | none |
| restore | target exists again | 409 `<p> exists again; delete or rename it first` | `serve.mjs:105` | trash copy stays |
| restore | a parent dir is a symlink | 400 `symlinked dir` | `serve.mjs:106` | trash copy stays |
| commit | bank not a repo, detached HEAD, unmerged paths, merge in progress | 500 (code 1) or 409 (code 0) with the sync messages | `serve.mjs:157`, `sync.mjs:39-58` | nothing committed |
| commit | file matches a `SECRETS` pattern | held back, listed in `held`; others committed | `sync.mjs:68-74` | held file stays uncommitted |
| commit | `git commit` fails | 409 with the message | `sync.mjs:80-84` | changes stay staged |
| any route | unexpected exception | 500 with the message | `serve.mjs:162` | none |

- **Not checked**: the trash size.

## Invariants

- Bank code writes no file into a project repo, except the git-excluded skill links of `skills-sync` ([adapters](adapters.md) step 3).
- `context`, `log-stub`, `log-close`, `log-sweep`, `skills-sync` and `backlog sync` exit 0 on every runtime failure; a hook never blocks a session on bank state.
- Only `bin/feature/sync.mjs` commits in the bank (`syncBank()`, and `snapshotBank()` for `bank ui`, which never pushes); a session never runs git in the bank (`protocol/protocol.md` "Bank").
- A file matching a `SECRETS` pattern is never committed by sync (`sync.mjs:68-74`).
- A note with `invalid_at` is in neither INDEX nor search (`bin/entity/note.mjs:13,26`, `search.mjs:134`).
- An item link is created only by `linkSync`, so two claims of one id never both succeed (`bl:88-98`).
- A stub is replaced only by rename of a complete temp file (`log-stub.mjs:239-241`).
- No bank command deletes a log or stub; `bank ui` delete refuses them (step 11); curate moves them to `log/archive/` ([curator](curator.md) Invariants).

### Who writes what

| File | Created by | Changed by | Removed by |
|---|---|---|---|
| Rule, learned skill | the session on explicit user order; curate `apply` | same | same |
| Note, overview | the session (protocol `Knowledge` Write); curate writer; `/overview` | same; `invalid_at` on user order or by curate | `rm` only on user order |
| Log | the session | the session; `log-stub` stamps `session:`, `cwd:`, `closed:`; `log-close` stamps `closed:` | never by a session; curate moves it to `archive/`; `bank ui` delete moves it to trash |
| Stub | `log-stub` (also via the sweep) | `log-stub` | never by a session; curate moves it to `archive/`; `bank ui` delete moves it to trash |
| Backlog item | `backlog add` | `backlog status\|assign\|comment\|todo`; `## Notes` updated in place during work; `done` and `backlog sync` move it | `backlog drop` |
| Item link | `backlog claim` | - | `release`, `drop`, `done`, `backlog sync` |
| Work doc, Bank docs, `RENAMES.md` | the session | the session | the session |
| Git history | `bank sync` | - | - |

## Interfaces

- **Adapters** ([adapters](adapters.md)): call every command named here on each CLI's events and own the subagent inject; read the stdout blocks of step 1.
- **Guards** ([guards](guards.md)): own `guards/`, `bank guard`, the dispatcher and `git-guard`; `check` runs their lint and fixtures (step 10); `git-guard` reads item links through `claimedBy()` (`bin/entity/backlog.mjs:76-82`).
- **Curator** ([curator](curator.md)): reads `work/<p>/log/`, `knowledge/`, `rules/`, `skills/`, `curate/decisions.jsonl`; writes `knowledge/`, `rules/`, `skills/`, `log/archive/`, the ledger; commits through `bank sync --msg`; its notice line appears in `context works` (`ctx:69-80`).
- **Orchestrate**: uses items, links and worktrees through the backlog verbs (step 3) and their status lanes.
- **Protocol** (`protocol/`): the agent-facing rules for every write named here; `glossary.md` and `protocol.md` are printed at start, the other files read on demand through `${BANK_REF}`.
- **External tools**: `git` (bank commits, project and branch names, worktree lists), `gh` through `bin/infra/gh.mjs` only (backlog sync and `git-guard`), ollama on loopback (search embeddings), `node:sqlite` (search index).

## Reference

| Item | Value |
|---|---|
| Goal | `docs/goals.md` "bank-memory" |
| Decisions | `docs/adr/0032-memory-bank.md` (one bank, layers, budgets as constants), `0034-backlog-replaces-state.md`, `0039-work-layer-derived-states.md` (links, derived states), `0036-ollama-embeddings.md` (search), `0037-layer-membership-definitions.md` and `0040-rule-skill-boundary-retrieval-reachability.md` (what belongs in which layer) |
| Map | `docs/map.md` (code per command, data layout, exit codes); `docs/project-index.md` |
| Explainers | `docs/overview/01-component-map.html`, `06-curate.html`, `11-backlog-orchestrate.html`, `12-retrieval.html`, `14-claude-context-load.html` |
| Limits | `bin/feature/context.mjs:21` (`INDEX_MAX`, `SKILLS_MAX`, `SKILLS_DESC_WARN`, `OUT_WARN`, `RULES_WARN`, `CONTEXT_WARN`), `bin/feature/context.mjs:22` (`BACKLOG_MAX`, `CLEANUP_MAX`, `DONE_DAYS`, `TODO_MAX`), `bin/infra/roots.mjs:8` (`OUT_MAX`); tunables in `config/defaults.json` |
| Measures | `eval/README.md`, [eval](eval.md) |

## Open

### Code versus intent

One line each: where, what the code does, what was intended, which `docs/goals.md` "bank-memory" line it works against.


### Undecided

1. INDEX over 119 rows: settled by the owner on 2026-11-14: the current project's INDEX rows in full, global collapsed.
   Changes: done; `indexOutput` folds global scopes first and keeps the current project's rows (`bin/feature/context.mjs:146-149`).
2. Session-start ceiling: settled by the owner on 2026-11-14 (one decision with [adapters](adapters.md) Undecided U2): the ceiling counts the whole session-start load (glossary, protocol, works, rules, index, skills), stays a warning only, and its threshold is re-baselined first.
   Re-baseline means measuring the whole load on this bank and setting the threshold from that measure before the check counts the whole load, since 20,000 was set for rules, index and skills alone.
   Changes: done; `check` sums the whole session-start load as `session` (`bin/feature/check.mjs:222`) and warns when it passes `CONTEXT_WARN` (`:223`).
3. Rule over-budget procedure: settled by the owner on 2026-11-14: the `clean-rules` skill owns it, with a new "turn a rule into a mechanical check" finding next to merge and demote.
   Changes: done; `agent-skills/user-invoked/clean-rules/SKILL.md` holds the "turn a rule into a mechanical check" finding.
4. Agent offers curate: settled by the owner on 2026-11-14: the agent never offers to run curate; the notice reaches the user only.
   Changes: done; `protocol/protocol.md:59` says only the user starts /curate and the agent never offers it.
5. Global minimum project count: settled by the owner on 2026-11-14: no minimum project count for a global rule or note; unsure goes to the project scope.
   Changes: none; `protocol/protocol.md:16` already says "unsure → project" and sets no minimum.
