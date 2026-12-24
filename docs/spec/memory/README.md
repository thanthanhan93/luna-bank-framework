# Memory: bank

## Purpose

The bank CLI serves `docs/goals.md` "bank-memory": it loads the right part of the bank into each session, and lets the agent find, record, track and share the rest.

## Terms

Shared terms (Bank, Project, Scope, the five layers, Log, Stub, Backlog item, Item link, Item status, drift, Work doc, Bank docs, INDEX, Invalidate) are owned by `prompts/protocol/glossary.md`.

- **Context block**: the text one `bank context <sub>` call prints for the CLI to inject; subs `glossary`, `protocol` (`--part 1|2` prints one of two halves), `rules`, `index`, `skills`.
- **Context switch**: the bank-wide list of context blocks turned off, one list for the main session and one for subagents; a missing list means all on.
- **Sync cache**: the per-item record of the last `gh` read for an item link (PR number, state, base, time, whether `gh` answered); rebuildable.
- **Landing PR**: per `prompts/protocol/glossary.md` "Item status" (drift paragraph).

## Owners

| Behaviour | Owner |
|---|---|
| What each layer holds, scope choice, per-layer read and write | `prompts/protocol/protocol.md` § Bank, Rules, Knowledge, Skills, Guards, Work |
| Note, overview and fact format, `invalid_at` | `prompts/protocol/knowledge.md` |
| Log format and headings | `prompts/protocol/log.md` |
| Backlog item format, link format, verbs and lanes the agent uses | `prompts/protocol/backlog.md`; lanes: `prompts/protocol/glossary.md` "Item status" |
| Rule and learned skill format | `prompts/protocol/rule-skill.md`; skill frontmatter: `prompts/protocol/glossary.md` "Learned skill" |
| Only the user starts /curate; the agent never offers it | `prompts/protocol/protocol.md` § Log |
| A session never runs git in the bank | `prompts/protocol/protocol.md` § Bank |
| Turning an over-budget rule into a mechanical check | `prompts/skills/audit/clean-rules/SKILL.md` |
| Which CLI event runs which command; subagent inject | [adapters](adapters.md) |
| Which role receives which context part per CLI (observed, target) | [role context](role-context.md) |
| Guards, dispatcher, `git-guard` | [guards](guards.md) |
| `bank ui` server, views, Kanban board, file management, trash, freshness chip, dashboard API | [UI](ui.md) |
| Curate (reads logs and stubs, writes layers, archives logs) | [curator](curator.md) |

## Interfaces

- **Adapters** ([adapters](adapters.md)): call the commands below on CLI events; inject the stdout of step 1 and step 4 Subagent start of that file.
- **Guards** ([guards](guards.md)): `bank check` runs guard lint and fixtures (step 10 here); `git-guard` reads item links.
- **Curator** ([curator](curator.md)): reads logs, stubs, `knowledge/`, `rules/`, `skills/`, the decision ledger; writes layers and `log/archive/`; commits through `bank sync --msg`; `bank ui` shows its notice line.
- **Orchestrate**: reads and moves items through the backlog verbs (step 3) and their lanes.
- **Protocol** (`prompts/protocol/`): `glossary.md` and `protocol.md` are printed at start; the other files are read on demand.
- **External**: `git` (bank commits, project and branch names, worktrees), `gh` (backlog sync, `git-guard`), ollama on loopback (search vectors), SQLite (search index).
- **Writes**: only inside the bank, except the git-excluded project skill links of `skills-sync` ([adapters](adapters.md)).

## Steps

Which event runs which step is owned by [adapters](adapters.md); this file owns what each command does.

### 0. Every command

**Trigger/Input**: `bank <command> [args]`; `config/defaults.json`.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| command | normal | the command runs; `--help` / `-h` prints grouped top-level usage on stdout (exit 0), and `<cmd> --help` / `-h` prints per-command help on stdout (exit 0) | - |
| command | unknown or missing | grouped top-level usage on stderr, exit 2 | nothing runs |
| `config/defaults.json` | missing or unparsable | one stderr line naming the file, non-zero exit | nothing runs until the checkout is repaired |
| bank | missing | the missing-bank message on stderr; exit code per command (stated per step); exception: `bank context` prints it on stdout, exit 0, except `context rules`, which prints it on stderr, exit 0, because Claude Code adds hook stdout to the model context | none |
| stdin of a hook command | a TTY | usage on stderr, exit 2 | none |

### 1. Session-start inject

**Trigger/Input**: `bank context <sub>`; cwd (project, branch); the bank; the context switch; `prompts/protocol/glossary.md`, `prompts/protocol/protocol.md`.
Every sub exits 0.
Every block except `rules` is cut under the configured output cap with a truncation marker.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| `glossary`, `protocol` | normal | the file with bank, CLI and protocol paths resolved | - |
| `protocol` | `--part 1` or `--part 2` | one slice of the resolved protocol, split at a `## ` section boundary to balance the parts; the two parts join to the whole output | invalid part: usage on stderr, exit 0, empty stdout |
| `glossary`, `protocol` | file missing or empty | one line `bank: <file> missing at <path>` (with `--part`, part 1 prints it and part 2 prints nothing) | session gets no protocol; `check` errors |
| `rules` | normal | every project rule body in name order; `--global` puts global bodies first and is uncapped | - |
| `rules` | bodies pass the configured output cap | whole rules only; the rule that would pass and every later one listed by absolute path under a "Read each file now" heading | agent Reads the listed files |
| `index` | normal | the INDEX header (search command, `rg` fallback), then per scope (project, then global) one row per live note with a summary, clipped to the INDEX width | - |
| `index` | many notes | every row is listed; no line cap, fold or count line | - |
| `skills` | normal | one line per project learned skill: name, description, absolute path | - |
| `skills` | listing reaches the configured slice warning threshold (`context.slice_max_chars` x `context.warn_percent`) | the list is cut to fit; last line `- (+n more not listed)` | unlisted skills unseen |
| any sub | session has registered projects in `.cache/session-projects/<key>.json` | `rules`, `index`, `skills` and `context subagent` load for every registered project instead of cwd project alone | - |
| write target (`backlog`, `ledger`, `handoff`, `recent`, skills sync) | a command writes under one project and no `--project` is given | the cwd git project first; only when cwd is in no project, the first project registered for the session; none: empty name. `--project` overrides it where a command takes the flag. Reads above use every registered project first, cwd project only when none is registered | cwd project wins for writes, session list wins for reads |
| any sub | cwd not in a git repo and no registered session projects | `rules`, `skills` nothing; `index` global only | global content only |
| any sub | bank missing | `rules`: the missing-bank message on stderr, empty stdout; others print nothing | no bank text reaches the model |
| any sub | switched off | prints nothing | absent until `context on` and next start |
| a rule, note or skill file | unreadable | stderr names it; it is left out | others print |
| any sub | unknown sub | usage on stderr, exit 0 | nothing injected |
| any sub | exception | stdout `bank: context <sub> failed: <msg>` | that line is injected |

### 2. Context switch

**Trigger/Input**: `bank context off|on [--subagent] [name...]`, `bank context status`; `bank ui` writes the same lists.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| names | normal | no name means all of the group; prints the new lists and when they apply (next start, `/clear`, `/compact`; next subagent start) | - |
| name | unknown | stderr names the valid ones, exit 0 | list unchanged |
| bank | missing | stdout missing-bank message, exit 0 | none |
| list | write fails | stdout `bank: context <sub> failed: <msg>`, exit 0 | previous list kept |

Global rules loaded by Claude Code from its own rules dir and skills in CLI skill dirs are not switched.

### 3. Backlog verbs

**Trigger/Input**: `bank backlog <verb> [args] [--project p]`; the agent and dispatcher per `prompts/protocol/backlog.md`.
Verbs, flags and lane derivation are owned there.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| `add` | normal | item written by exclusive create under the project key lock with `key: <PREFIX>-<n>` (initials or overview `## Aliases` `Key prefix:`, 1 + max across open and `done/`), `created:`, `kind:`, derived `status:`; prints the id | - |
| `add` | parent lacks color | assigns an unused palette color under the project lock, including groups with open children of done parents | palette exhausted: exit 2, no child |
| `tag add\|rm` | valid lowercase slug | adds or removes one tag; duplicate add and absent removal leave the item unchanged | invalid input: exit 2 |
| `tag add\|rm` | key or id shared by open and done items | a key changes only its own item file; an id names the open item, else the latest done file | unknown ref: exit 2 |
| `migrate-colors` | all projects | backfills missing colors for referenced parents, including done items; rerun changes nothing | missing parent, palette exhaustion or active groups sharing a color: exit 2, stderr names each, no project written |
| `add` | derived or overview `Key prefix:` outside 2–6 uppercase letters | stderr naming `Key prefix:` in overview, exit 2 | no file |
| `add` | no `--kind`, empty or over-5-word title, bad id or over 60 chars, `--parent` not an item | stderr, exit 2 | no file |
| `add` | id exists, also by a race | `<id> exists; pick another --id`, exit 2 | no file |
| `add`, `status` | bad `--waits-on` (list, self, done item, without `--intent`) | stderr, exit 2 | item unchanged |
| `list` | normal | one line per open item (`- <key> <title>` when keyed, `- <id>` when unkeyed) with kind, status, waits-on, drift, flags (`gh as of <age>`, plus Orca worker flags `[lead stopped]`, `[N worker dead]`, `[no live worker]` on `running` items), assignee, owner, PR; `[idle <n>d]` suffix when the idle age reaches `idle.amber_days` (7); `parent:` and `blocked:` sub-lines; uncapped `Cleanup` block (idle links, parents whose children are all done, open Todo lines of items done in the configured recent-done window) | - |
| `list`, UI | `running` or `review` item with Orca workers | worker `cli` and `role` come from the dispatch ledger row when it holds a known value, else from Orca `task show` (role also from the task spec); `model` comes from the ledger row when non-empty, else Orca; start time comes from Orca `dispatchedAt`, else the ledger time; a dispatch chain takes these from its root dispatch | - |
| `list` | done dir unreadable | cleanup block dropped | items still listed |
| `show` | normal | bounded view: frontmatter, `# <key> <title>` (or `# <title>` without key), Intent, Parent, Plan, numbered open Todo, Notes, latest comments with an older-count line | - |
| any id verb (`show`, `status`, `assign`, `comment`, `todo`, `claim`, `release`, `drop`, `done`) | item key given (case-insensitive) | resolves key to slug before running; unknown key fails `unknown item <key>; run backlog list`, exit 2; `--parent` and `--waits-on` stay slug-only | - |
| `backfill-keys` | normal | assigns `key:` in `created:` order to open items lacking one under the project key lock; skips `done/`; rerun is a no-op | - |
| `status` | normal | lane set per `prompts/protocol/backlog.md`; optional comment appended | - |
| `status` | `done`, invalid lane, missing Intent, assignee, waits-on or comment | stderr, exit 2 | item unchanged |
| `assign`, `comment` | normal / bad input | append-only comment, Notes kept / stderr, exit 2 | item unchanged |
| `todo` | normal | `--add`, `--done`, `--replace` on 1-based open lines; Notes and Comments kept | - |
| `todo` | bad index, overlap of `--done` and `--replace`, unknown flag | stderr, exit 2 | item unchanged |
| `claim` | normal, from a linked worktree or with `--branch` + `--checkout` | 3-line link written atomically; re-claim by the same branch succeeds | - |
| `claim` | main checkout without flags, detached HEAD, no git | stderr, exit 1 | not linked |
| `claim` | link held by another branch | stdout `<id> taken by <owner>`, exit 1 | other link stays |
| `start <id> --assignee <agent> [--by <author>]` | normal, run in the ticket's repo | `git fetch origin`, worktree `.worktrees/<id>` on branch `<id>` off `origin/<default-branch>`, then claim, assign and `running` through the existing claim/assign/status paths; absolute worktree path printed last | step failure: exit non-zero naming the step and what is already done |
| `start` | item unknown, without `Intent:`, waiting on an open item, or linked to another branch; `--assignee` missing | exit 2 before anything changes | item, link and git state unchanged |
| `start` | rerun after a partial or full start | finished steps kept, same path printed, no second claim or assign comment, exit 0 | existing `.worktrees/<id>` on another branch or a checked-out branch `<id>`: exit non-zero, never reset or deleted |
| `release`, `drop`, `done` | link held by another branch, no `--force` | stdout `<id> taken by <owner>`, exit 1 | unchanged |
| `done` | normal | `status: done`, `waits-on:` cleared, Notes and Comments kept, `Done:` line, moved to `done/`, link removed, log reminder printed | - |
| `done` | `kind: fix` without `Cause:` or `catchable:` | stderr warning; still closes | - |
| `done` | `--evidence` without a path | stderr, exit 2 | not done |
| `done` | today's done file exists | `<id> already marked done`, exit 2 | item stays open |
| verb | missing, unknown or removed (`rename`, `clean`) | usage, exit 2 | files untouched |
| any write | concurrent writers | every update kept, no torn file | - |
| `status`, `assign`, `comment`, `todo` | normal | every item change writes a `touched:` ISO frontmatter stamp; idle age = whole days since the newest of `touched`, the comment timestamps and `created` (local midnight), null without any | - |
| bank | missing | missing-bank message, exit 2 (`sync --bg`: silent exit 0) | none |

Not checked: two sessions in one worktree claiming the same item.

### 4. Backlog sync

**Trigger/Input**: `bank backlog sync [--bg]`; open items with a link; `gh` in each link's checkout; the sync cache.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| linked item | landing PR merged after link time | item closed as in step 3 `done` with `Done: PR <n> merged <date>, branch <b>`; cache entry dropped; prints `moved <id>: ...` | - |
| linked item | landing PR merged and the body has open `- [ ]` Todo lines | item stays in the backlog with its link; cache entry dropped; prints `not moved <id>: PR <n> merged <date>; <count> open Todo lines left` (`backlog done` by hand still closes) | - |
| linked item | open landing PR | cache records OPEN and PR number | - |
| linked item | PR merged before link time, or into a non-default base | not closed | - |
| `todo` item | its `waits-on:` item is done | lane derived again, `waits-on:` cleared, prints `<id>: todo -> <lane>` | - |
| merged `kind: fix` | no `Cause:` or `catchable:` | warning line | still closes |
| item | no link | cache entry removed | lists open |
| link | checkout missing or legacy link | no `gh` call | drift shown |
| `gh` | missing, error, timeout, bad JSON | nothing moved; entry kept with `gh` failed | flag `gh as of <age>` in `list` |
| done file | already exists | no second move | item stays open |
| one item | throws | stderr names the id; exit 0 | other items go on |
| cache | write fails | stderr line, exit 0 | old cache read next time |
| project | none | one stderr line, exit 0 | none |
| `--bg` | normal | returns before `gh` finishes; child output discarded | user sees moves in the next `list` |

### 5. Session log and close

**Trigger/Input**: the agent writes one log per session per `prompts/protocol/log.md`; `/log final` runs `bank log-close <file>`; an end event runs `log-stub`.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| `log-close <file>` | normal | `closed: <now>` stamped once, so curate takes it without waiting for session end | - |
| `log-close` | no file arg, or file missing | stderr usage or `file not found`, exit 0 | not closed; curate waits for session end (dead pid or 2h idle fallback) |
| end event | a log the session wrote with Write or Edit | `closed:`, `session:`, `cwd:` stamped | - |
| end event | a log found by Bash redirect or heading match | `session:`, `cwd:` stamped, not `closed:` | - |
| compaction | any log | not closed | - |
| stamp | throws | swallowed | log unstamped; curate waits for session end (no live pid in project and 2h idle fallback) |
| log headings | missing or out of order | `check` warns (step 10) | log kept |

### 6. Stub and sweep

**Trigger/Input**: `log-stub` (hook JSON on stdin) at session end and compaction; `log-sweep [--bg]` at session start.
Per-CLI transcript reading and hook rows: [adapters](adapters.md).
A stub holds, in order: header and pointers (`session:`, `transcript:`, `cwd:`, `branch:`, `item:`), counts, `user:`, `denied:`, `bank writes:`, `files modified:`, `files read:`, `bank items used:`, `signals:`, and a curator hint; [curator](curator.md) parses these section names.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| session with user text | normal | one stub per session, also when a log exists, rewritten in place by temp file and rename; user text and paths redacted by secret-detection patterns; no assistant text | - |
| stub body | normal | sections as listed above, empty sections omitted; configured head/tail caps keep a head and a tail with a `- (+k omitted)` line between them | - |
| tool errors | at least the configured error threshold | `signals:` with the count and up to 3 distinct redacted lines | - |
| end event | normal | `closed:` = last record time; a newer transcript reopens it | - |
| branch | claims an item | `item: <id>` line | - |
| transcript | only `/clear` markup, no user text | no stub | nothing to curate |
| cwd | under the temp dir while the bank is not | no stub | - |
| cwd | dead with no git ancestor | no stub | - |
| stub write | temp write or rename throws | stderr line, exit 0 | previous stub stays whole |
| sweep | normal | replays idle sessions of the configured sweep lookback window whose end hook never ran, at most the configured per-run cap, oldest first, closing like an end event | - |
| sweep | live session or already-closed record | left alone | - |
| sweep | writer throws or writes nothing | session recorded by transcript time | not replayed until the transcript changes |
| sweep | lock held, or no bank | exit 0, nothing written | next start retries |
| `--bg` | normal | returns at once, empty stdout | - |

### 7. Recent

**Trigger/Input**: `bank recent [--days N]` or `bank recent --file <path>`; the agent per `prompts/protocol/protocol.md` § Log.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| `--days N` | normal | per project, current first, one line per log, newest open time first: open time, close state, slug, Intent of its first backlog tag; stubs not listed; read-only | - |
| `--file <path>` | normal | sessions of this project whose stub lists the path as modified or read, modified and narrow first, with branch and Intent | - |
| args | other forms, `--days` below 1 | usage, exit 2 | none |
| `--file` | cwd not a git repo | stderr, exit 1 | none |
| result | empty | `no sessions logged` or `no sessions touched this file`, exit 0 | none |
| bank | missing | missing-bank message, exit 2 | none |

### 8. Search

**Trigger/Input**: `bank search <terms...> [--k N] [--fts-only|--sem-only] [--json]`, `bank search --index`; knowledge notes and Markdown under bank `docs/`; ollama at `external.ollama_host` with `external.embed_model`.
Other projects' rules are found with `rg` per `prompts/protocol/protocol.md` § Knowledge.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| terms | normal | re-indexes changed notes; ranks BM25 and cosine lists by reciprocal rank fusion; sem-only hits under the configured minimum cosine score are dropped; k hits (default 5), each `path`, `via`, strength, summary, then a snippet line | - |
| output | other parts parse it | tab-separated columns as in `bank --help`; `# no matches` when empty; `--json` prints mode, status, results | - |
| bank doc | Markdown under `docs/` | searchable with bank-relative path and heading or filename summary; removed from results when deleted; `invalid_at` excludes it | - |
| note | `invalid_at` in frontmatter | not searchable, also when invalidated after indexing | - |
| fact line | `invalid_at:` | that line stripped; when every fact line is invalid the note is dropped | - |
| query | mixed Vietnamese and English | only English words go to FTS | - |
| ollama | down, slow, bad reply, budget `timeouts.embed_budget_ms` spent | stderr warning; FTS only; `# mode: fts-only (<reason>)`, exit 0 | agent translates terms to English (INDEX header) |
| `OLLAMA_HOST` | not loopback | no request sent; FTS only | note text never leaves the machine |
| embedding | stops part way | `# mode: hybrid (partial index: ...)` | next call embeds the rest |
| `--k` | not an integer ≥ 1 | stderr warning, k = 5 | - |
| terms | none usable | usage on stderr, exit 0 | - |
| cache | not writable | stderr warning; in-memory index | slower, not persisted |
| cache | corrupt or old schema | deleted and rebuilt once, warning | second failure exits 2 |
| `--index` | normal | embeds every note with no shared budget; one summary line | - |
| bank, SQLite, any | missing, cannot load, unexpected | stderr `bank: search: <msg>` or missing-bank message, exit 2 | INDEX header tells the agent to use `rg` |

### 9. Sync

**Trigger/Input**: `bank sync [--msg <file>] [--bg]`; end events, `curate commit`, the user.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| bank | normal | stages every changed file, commits with the `--msg` text or `bank: <project> <date>`, fetch, rebase with autostash when behind, push; prints `bank sync: pulled <n>, pushed <m>` or up to date | - |
| a changed file | matches a secret-detection pattern; assignment values that are calls or member chains do not match, and `.html` under `work/<p>/docs/` or `docs/` is not scanned | stderr `held back <file> (possible secret <name>)`; not staged; others committed | stays local |
| `--msg` | no path or unreadable | stderr, exit 1 | nothing committed |
| bank | not a repo, or detached HEAD | stderr, exit 1 | none |
| bank | merge in progress or unmerged paths | stderr, exit 0, nothing staged | resolved by hand |
| commit | fails (e.g. index lock) | stderr, exit 0 | changes stay; next sync retries |
| stale `.git/index.lock` | older than the configured stale window and no git process is working in the bank | removed with a stderr notice and sync proceeds | kept when a git process is active or when the probe fails, is denied, or times out; sync still exits 0 |
| concurrent `bank sync` | another sync holds the lock | waits up to the configured wait; if still held, prints `bank sync: another sync is running, skipped` on stderr, exits 0, and reports unpushed | changes stay for the next sync |
| remote | none | `no remote, push skipped`, exit 0 | local commit only |
| fetch | empty remote | first push of the branch | - |
| fetch, push | fails | stderr, exit 0 | commit local; the stderr line names the reason; next sync retries |
| rebase | conflict or untracked files in the way | rebase aborted, stderr names files, exit 0 | local edits restored; resolved by hand |
| autostash | apply conflict | stderr names files and stash, exit 0, no push | changes kept in the stash |
| `--bg` | normal | detached child with output discarded, returns at once | a background failure is not reported; the next foreground `bank sync` prints it |

### 10. Check

**Trigger/Input**: `bank check`; `bank setup` end; `curate commit` (as warnings); `bank ui` check card.
Scope: global plus the cwd project, or every project outside a git repo; `prompts/protocol/`; `prompts/pstack/`; Claude Code settings and plugin install.
The `bank ui` check card requests one scope (`scope` query param) and shows that scope's messages; guard fixtures stay CLI-only.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| bank | normal | `bank check: ok` or `<n> error, <m> warn`, findings grouped, a size table per scope; exit 1 on any error, else 0 | user fixes the file |
| bank | missing | missing-bank message, exit 1 | none |
| `prompts/protocol/` | file missing, a ref missing or not named in `protocol.md`, curate role heading missing | error | - |
| rule | no frontmatter, missing `source` or `created`, url source, `paths:` | error | - |
| note | missing `created` or `summary`, or `source` (frontmatter, or per fact) | error | - |
| note | non-overview live note over `knowledge.note_warn_chars` | warn: split into sub-subjects | - |
| note, rule | `summary:` over the configured 80-char cap | warn: `<path>: summary <n> chars`, shorten to one line | - |
| learned skill | name not the folder, description over the configured 250-char cap, url source, missing file | error | - |
| guard | lint problem or failing fixtures | error | - |
| any layer, `work/`, bank docs, guard code, ledger | possible secret | error with path:line and pattern name, never the match | - |
| `prompts/protocol/dispatch.md`, `prompts/pstack/models.md`, `prompts/pstack/version` | registry file missing, unknown role or CLI, empty table or cell, outside model name, effort suffix in a role cell, bad version | error | - |
| ledger | line does not parse | error with line number | - |
| context block | at the configured output cap / at the configured output warning threshold | error / warn | - |
| rules, learned skill descriptions | bodies over the configured rules warning threshold / descriptions over the configured skill-description warning threshold | warn | - |
| session-start load | whole load (glossary, protocol, rules, skills; INDEX is not injected) over the configured total warning threshold | warn only | - |
| knowledge refs | line numbers, missing paths, unknown commits | warn; an archived log source resolves | - |
| `work/<p>/docs/` | loose file or folder naming no item or session | warn | - |
| `bank ui` check card | `scope` param: `global`, a bank project, or absent (cwd project, else global); unknown scope falls back | bad/warn for that scope only (global plus the scope), size table and shared sizes still cover every scope, and limit (`context.total_warn_chars`) | - |
| logs, guards, settings, plugin, skills | bad headings, no dispatcher record, permission counts, plugin missing, name clash, description budget, unreadable skills dir | warn | - |

Not checked: other projects' files when run inside a repo.

### 11. UI

`bank ui` behaviour (server, security gates, Kanban, file management, trash, shared shell, freshness chip, and `/guide/` serving) is owned by [UI](ui.md).

### 12. Session projects

**Trigger/Input**: `bank project list|add <bank-project>|show`; `ORCA_AGENT_SESSION_ID`; `orca repo list`; `guards/global/session-project-edit/`.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| `list` | normal | prints `<name>\t<path>\t(orca: <displayName>)` for each `orca repo list` entry whose path matches a bank project | prints nothing and exits 0 when `orca` fails |
| `add <name>` | matched project and session key present | registers `{ name, path }` in `bank:.cache/session-projects/<key>.json` (`key` = `ORCA_AGENT_SESSION_ID` only; terminal handle is metadata, never identity) and prints `added <name>\t<path>`, then the project's rules and skills blocks when either is non-empty | unknown project or missing session key exits 2 |
| `show` | normal | prints `<name>\t<path>` per registered project (empty when unregistered or no session key), exits 0 | - |
| `session-project-edit` guard | `Edit`, `Write`, `MultiEdit`, `NotebookEdit` before-tool | blocks edits outside the session's registered project paths, exempting the bank dir and `~/.orca/bots`; unregistered sessions pass | fails open when unregistered or session key absent |

## Invariants

- Bank code writes no file into a project repo except the git-excluded project skill links of `skills-sync`.
- `context`, `log-stub`, `log-close`, `log-sweep`, `skills-sync` and `backlog sync` exit 0 on every runtime failure; a hook never blocks a session on bank state.
- Only `bank sync` and the `bank ui` snapshot commit in the bank; a session never runs git there.
- A file matching a secret-detection pattern is never committed by sync or the UI snapshot, except `.html` under `work/<p>/docs/` or `docs/`.
- A note with `invalid_at` is in neither INDEX nor search.
- Two claims of one id never both succeed.
- A stub is replaced only whole (temp file and rename).
- No bank command deletes a log or stub; curate moves them to `log/archive/`.
- Items and links change only through backlog verbs, except `## Notes`.

## Reference

- Goal: `docs/goals.md` "bank-memory".
- Decisions: `docs/adr/0032-memory-bank.md`, `docs/adr/0034-backlog-replaces-state.md`, `docs/adr/0036-ollama-embeddings.md`, `docs/adr/0037-layer-membership-definitions.md`, `docs/adr/0039-work-layer-derived-states.md`, `docs/adr/0040-rule-skill-boundary-retrieval-reachability.md`; `docs/proposals/2026-11-23-specs-as-behaviour-contracts.md`.
- Map: `docs/map.md` (code per command, data layout); limits and tunables: `config/defaults.json`.
- Measures: `eval/suites/memory-protocol/README.md`.

## Open

None.
