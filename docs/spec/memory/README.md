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
| `bank ui` views, Live and Audit dashboards, Kanban sidebar and drawer, theme and panel persistence, freshness chip, dashboard API | [UI](ui.md) |
| Curate (reads logs and stubs, writes layers, archives logs) | [curator](curator.md) |

## Interfaces

- **Adapters** ([adapters](adapters.md)): call the commands below on CLI events; inject the stdout of step 1 and step 4 Subagent start of that file.
- **Guards** ([guards](guards.md)): `bank check` runs guard lint and fixtures (step 10 here); `git-guard` reads item links.
- **Curator** ([curator](curator.md)): reads logs, stubs, `knowledge/`, `rules/`, `skills/`, the decision ledger; writes layers and `log/archive/`; commits through `bank sync --msg`; `bank ui` (`curateNoticeLine`) shows its notice line.
- **Orchestrate**: reads and moves items through the backlog verbs (step 3) and their lanes.
- **Protocol** (`prompts/protocol/`): `glossary.md` and `protocol.md` are printed at start; the other files are read on demand.
- **External**: `git` (bank commits, project and branch names, worktrees), `gh` (backlog sync, `git-guard`), ollama on loopback (search vectors), `node:sqlite` (search index).
- **Writes**: only inside the bank, except the git-excluded project skill links of `skills-sync` ([adapters](adapters.md)).

## Steps

Which event runs which step is owned by [adapters](adapters.md); this file owns what each command does.

### 0. Every command

**Trigger/Input**: `bank <command> [args]`; `config/defaults.json`.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| command | normal | the command runs; `--help` / `-h` prints grouped top-level usage on stdout (exit 0), and `<cmd> --help` / `-h` prints per-command help on stdout (exit 0) | - | test: bin/bank-cli.test.mjs "bank.mjs --help and -h print grouped top-level usage to stdout and exit 0", "bank.mjs <cmd> --help and -h print per-command help to stdout and exit 0" |
| command | unknown or missing | grouped top-level usage on stderr, exit 2 | nothing runs | test: bin/bank-cli.test.mjs "bank.mjs unknown or missing command prints grouped top-level usage to stderr and exits 2" |
| `config/defaults.json` | missing or unparsable | one stderr line naming the file, non-zero exit | nothing runs until the checkout is repaired | test: bin/bank-cli.test.mjs "bank context exits non-zero when config/defaults.json is missing" |
| bank | missing | `NO_BANK` on stderr; exit code per command (stated per step); exception: `bank context` prints it on stdout, exit 0 (row 91), except `context rules`, which prints it on stderr, exit 0, because Claude Code adds hook stdout to the model context | none | test: bin/bank-cli.test.mjs "bank.mjs NO_BANK exit codes and byte-identical output per command" |
| stdin of a hook command | a TTY | usage on stderr, exit 2 | none | test: bin/bank-cli.test.mjs "bank.mjs hook command with TTY stdin prints usage to stderr and exits 2" |

### 1. Session-start inject

**Trigger/Input**: `bank context <sub>`; cwd (project, branch); the bank; the context switch; `prompts/protocol/glossary.md`, `prompts/protocol/protocol.md`.
Every sub exits 0. Every block except `rules` is cut under `OUT_MAX` with a truncation marker.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| `glossary`, `protocol` | normal | the file with bank, CLI and protocol paths resolved | - | test: bin/feature/session/context.test.mjs "context protocol: resolves BANK_REF and ref files exist on disk" |
| `protocol` | `--part 1` or `--part 2` | one slice of the resolved protocol, split at a `## ` section boundary to balance the parts; the two parts join to the whole output | invalid part: usage on stderr, exit 0, empty stdout | test: bin/feature/session/context.test.mjs "protocol parts: --part 1 and --part 2 split at a ## section boundary and cover the full protocol under the Claude cap" |
| `glossary`, `protocol` | file missing or empty | one line `bank: <file> missing at <path>` (with `--part`, part 1 prints it and part 2 prints nothing) | session gets no protocol; `check` errors | test: bin/feature/session/context.test.mjs "protocol: missing protocol.md prints the missing message, exit 0; no bank prints nothing, exit 0" |
| `rules` | normal | every project rule body in name order; `--global` puts global bodies first and is uncapped | - | test: bin/feature/session/context.test.mjs "context rules loads all rules" |
| `rules` | bodies pass `OUT_MAX` | whole rules only; the rule that would pass and every later one listed by absolute path under a "Read each file now" heading | agent Reads the listed files | test: bin/feature/session/context.test.mjs "rules over the output cap: never cut mid-rule; each rule past the cap is named by path to Read" |
| `index` | normal | `INDEX_HEADER` (search command, `rg` fallback), then per scope (project, then global) one row per live note with a summary, clipped to the INDEX width | - | test: bin/feature/session/context.test.mjs "index: skips invalid_at, includes global + project only" |
| `index` | many notes | every row is listed; no line cap, fold or count line | - | test: bin/feature/session/context.test.mjs "index: lists all rows without collapsing by line count" |
| `skills` | normal | one line per project learned skill: name, description, absolute path | - | test: bin/feature/session/context.test.mjs "context skills lists project skills with name, description, absolute path" |
| `skills` | listing reaches `context.slice_max_chars` x `context.warn_percent` | the list is cut to fit; last line `- (+n more not listed)` | unlisted skills unseen | test: bin/feature/session/context.test.mjs "context skills over the chars budget ends with a not-listed count line" |
| any sub | session has registered projects in `.cache/session-projects/<key>.json` | `rules`, `index`, `skills` and `context subagent` load for every registered project instead of cwd project alone | - | test: bin/feature/session/context.test.mjs "context rules, skills, index, subagent: session project list wins over cwd project and concatenates; absent list keeps cwd behaviour" |
| write target (`backlog`, `ledger`, `handoff`, `recent`, skills sync) | a command writes under one project and no `--project` is given | `defaultProjectTarget` (`bin/entity/session-projects.mjs`): the cwd git project first (`fromSession` false); only when cwd is in no project, the first project registered for the session; none: empty name. `--project` overrides it where a command takes the flag. Reads above use `sessionProjects` instead: every registered project first, cwd project only when none is registered | cwd project wins for writes, session list wins for reads | test: bin/entity/session-projects.test.mjs "defaultProjectTarget: returns cwd target when in repo, else first registered session project entry, else empty" |
| any sub | cwd not in a git repo and no registered session projects | `rules`, `skills` nothing; `index` global only | global content only | test: bin/feature/session/context.test.mjs "index: skips invalid_at, includes global + project only" |
| any sub | bank missing | `rules`: `NO_BANK` on stderr, empty stdout; others print nothing | no bank text reaches the model | test: bin/feature/session/context.test.mjs "missing bank: rules warns once, index silent, exit 0" |
| any sub | switched off | prints nothing | absent until `context on` and next start | test: bin/feature/session/context.test.mjs "context off/on/status: switch gates rules, index, skills; glossary and protocol stay on" |
| a rule, note or skill file | unreadable | stderr names it; it is left out | others print | test: bin/feature/session/context.test.mjs "bad file is skipped, rest still printed" |
| any sub | unknown sub | usage on stderr, exit 0 | nothing injected | test: bin/feature/session/context.test.mjs "context: unknown or missing sub prints usage to stderr and exits 0 with empty stdout" |
| any sub | exception | stdout `bank: context <sub> failed: <msg>` | that line is injected | test: bin/feature/session/context.test.mjs "context: exception inside sub prints failed line on stdout and exits 0" |

### 2. Context switch

**Trigger/Input**: `bank context off|on [--subagent] [name...]`, `bank context status`; `bank ui` writes the same lists.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| names | normal | no name means all of the group; prints the new lists and when they apply (next start, `/clear`, `/compact`; next subagent start) | - | test: bin/feature/session/context.test.mjs "context off/on/status: switch gates rules, index, skills; glossary and protocol stay on" |
| name | unknown | stderr names the valid ones, exit 0 | list unchanged | test: bin/feature/session/context.test.mjs "context off/on: unknown name prints valid names on stderr, exits 0, and leaves list unchanged" |
| bank | missing | stdout `NO_BANK`, exit 0 | none | test: bin/feature/session/context.test.mjs "context off/on/status: missing bank prints NO_BANK on stdout and exits 0" |
| list | write fails | stdout `bank: context <sub> failed: <msg>`, exit 0 | previous list kept | test: bin/feature/session/context.test.mjs "context off/on: write failure prints failed line on stdout, exits 0, and keeps previous list" |

Global rules loaded by Claude Code from its own rules dir and skills in CLI skill dirs are not switched.

### 3. Backlog verbs

**Trigger/Input**: `bank backlog <verb> [args] [--project p]`; the agent and dispatcher per `prompts/protocol/backlog.md`. Verbs, flags and lane derivation are owned there.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| `add` | normal | item written by exclusive create under the project key lock with `key: <PREFIX>-<n>` (initials or overview `## Aliases` `Key prefix:`, 1 + max across open and `done/`), `created:`, `kind:`, derived `status:`; prints the id | - | test: bin/feature/work/backlog.test.mjs "backlog add: without --intent creates triage; with --intent creates ready (no assignee required); --waits-on creates todo"; test: bin/feature/work/backlog.test.mjs "backlog key: assignment, prefix collision, overview override, invalid prefix, done/ scan"; test: bin/feature/work/backlog.test.mjs "backlog key: concurrent adds never get the same key number" |
| `add` | parent lacks color | assigns an unused palette color under the project lock, including groups with open children of done parents | palette exhausted: exit 2, no child | test: bin/feature/work/backlog.test.mjs "palette exhaustion rejects a new group without changing parent or creating a child"; test: bin/feature/work/backlog.test.mjs "adding a child assigns its parent a persistent color"; test: bin/feature/work/backlog.test.mjs "a done parent with an open child keeps its color in use for a new group" |
| `tag add\|rm` | valid lowercase slug | adds or removes one tag; duplicate add and absent removal leave the item unchanged | invalid input: exit 2 | test: bin/feature/work/backlog.test.mjs "tags require explicit valid slugs and preserve unrelated fields" |
| `tag add\|rm` | key or id shared by open and done items | a key changes only its own item file; an id names the open item, else the latest done file | unknown ref: exit 2 | test: bin/feature/work/backlog.test.mjs "tagging by key changes only the matched archived item when an open item and other archives share its id"; test: bin/feature/work/backlog.test.mjs "tagging by id with several archives and no open item changes only the latest archive"; test: bin/feature/work/backlog.test.mjs "tagging an unknown key or id exits 2 and changes no item" |
| `migrate-colors` | all projects | backfills missing colors for referenced parents, including done items; rerun changes nothing | missing parent, palette exhaustion or active groups sharing a color: exit 2, stderr names each, no project written | test: bin/feature/work/backlog.test.mjs "migration handles open and done parents across projects and is idempotent"; test: bin/feature/work/backlog.test.mjs "migration rejects colliding colors of active parent groups, names them, and writes nothing in any project"; test: bin/feature/work/backlog.test.mjs "migration stopped by a later project error writes nothing in earlier projects"; test: bin/feature/work/backlog.test.mjs "migration with the palette exhausted by active groups exits 2, names the project, and writes nothing" |
| `add` | derived or overview `Key prefix:` outside 2–6 uppercase letters | stderr naming `Key prefix:` in overview, exit 2 | no file | test: bin/feature/work/backlog.test.mjs "backlog key: assignment, prefix collision, overview override, invalid prefix, done/ scan" |
| `add` | no `--kind`, empty or over-5-word title, bad id or over 60 chars, `--parent` not an item | stderr, exit 2 | no file | test: bin/feature/work/backlog.test.mjs "backlog add: --kind required, frontmatter kind, --parent writes Parent:" |
| `add` | id exists, also by a race | `<id> exists; pick another --id`, exit 2 | no file | test: bin/feature/work/backlog.test.mjs "backlog: add, duplicate exit 2, claim, release, drop, done, bad id" |
| `add`, `status` | bad `--waits-on` (list, self, done item, without `--intent`) | stderr, exit 2 | item unchanged | test: bin/feature/work/backlog.test.mjs "backlog waits-on: rejects malformed waits-on arrays and list flags rather than bypassing guards"; test: bin/feature/work/backlog.test.mjs "backlog waits-on: an item waiting on itself exits 2 on add and status, leaving no file or the item unchanged" |
| `list` | normal | one line per open item (`- <key> <title>` when keyed, `- <id>` when unkeyed) with kind, status, waits-on, drift, flags (`gh as of <age>`, plus Orca worker flags `[lead stopped]`, `[N worker dead]`, `[no live worker]` on `running` items), assignee, owner, PR; `[idle <n>d]` suffix when the idle age reaches `idle.amber_days` (7); `parent:` and `blocked:` sub-lines; uncapped `Cleanup` block (idle links, parents whose children are all done, open Todo lines of items done in the last `DONE_DAYS`) | - | test: bin/feature/work/backlog.test.mjs "backlog list: parent and blocked comment print under the item; Todo text never triggers blocked"; test: bin/feature/work/backlog.test.mjs "backlog list: \[idle \<n\>d\] suffix from last status change, comment or Todo tick; thresholds from config env; done items never flagged"; test: bin/feature/work/backlog.test.mjs "backlog list: cleanup block shows idle links, all-children-done parents, and done open Todos (max 5/item, clipped 100, uncapped total); no worktree lines"; test: bin/entity/backlog.test.mjs "itemLine and formatShow: display <key> <title> when key is present and title alone without key"; test: bin/feature/work/worker-state.test.mjs "workerFlags: fires lead stopped, N worker dead, no live worker only for running status" |
| `list`, UI | `running` or `review` item with Orca workers | worker `cli` and `role` come from the dispatch ledger row when it holds a known value, else from Orca `task show` (role also from the task spec); `model` comes from the ledger row when non-empty, else Orca; start time comes from Orca `dispatchedAt`, else the ledger time; a dispatch chain takes these from its root dispatch | - | test: bin/feature/work/worker-state.test.mjs "workerStates: orders rows by dispatch time, nests retries under original, and populates cli, model, timing, n/m, red" |
| `list` | done dir unreadable | cleanup block dropped | items still listed | test: bin/feature/work/backlog.test.mjs "backlog list: no cleanup header without cleanup lines; unreadable done dir drops cleanup block only" |
| `show` | normal | bounded view: frontmatter, `# <key> <title>` (or `# <title>` without key), Intent, Parent, Plan, numbered open Todo, Notes, latest comments with an older-count line | - | test: bin/feature/work/backlog.test.mjs "backlog show: bounded output (open todos, notes, latest 30 comments, 2KB cap) from main checkout"; test: bin/entity/backlog.test.mjs "itemLine and formatShow: display <key> <title> when key is present and title alone without key" |
| any id verb (`show`, `status`, `assign`, `comment`, `todo`, `claim`, `release`, `drop`, `done`) | item key given (case-insensitive) | resolves key to slug before running; unknown key fails `unknown item <key>; run backlog list`, exit 2; `--parent` and `--waits-on` stay slug-only | - | test: bin/feature/work/backlog.test.mjs "backlog key: case-insensitive lookup across all id verbs, unknown key fails, refs by key, display in list/show" |
| `backfill-keys` | normal | assigns `key:` in `created:` order to open items lacking one under the project key lock; skips `done/`; rerun is a no-op | - | test: bin/feature/work/backlog.test.mjs "backlog backfill-keys: assigns in created order, skips done items, rerun is a no-op" |
| `status` | normal | lane set per `prompts/protocol/backlog.md`; optional comment appended | - | test: bin/feature/work/backlog.test.mjs "backlog status: validates transitions, assignee, waits-on, intent, blocked comment, dispatch; works on claimed items" |
| `status` | `done`, invalid lane, missing Intent, assignee, waits-on or comment | stderr, exit 2 | item unchanged | test: bin/feature/work/backlog.test.mjs "backlog status: validates transitions, assignee, waits-on, intent, blocked comment, dispatch; works on claimed items" |
| `assign`, `comment` | normal / bad input | append-only comment, Notes kept / stderr, exit 2 | item unchanged | test: bin/feature/work/backlog.test.mjs "backlog assign & comment: append-only Comments history, preserves Notes, validates inputs" |
| `todo` | normal | `--add`, `--done`, `--replace` on 1-based open lines; Notes and Comments kept | - | test: bin/feature/work/backlog.test.mjs "backlog todo: adds open lines and marks 1-based open todos done while preserving sections"; test: bin/feature/work/backlog.test.mjs "backlog todo --replace: replaces open todo text without changing checkbox state, preserves unrelated text, validates inputs" |
| `todo` | bad index, overlap of `--done` and `--replace`, unknown flag | stderr, exit 2 | item unchanged | test: bin/feature/work/backlog.test.mjs "backlog todo: rejects unknown or foreign flags without mutating item"; test: bin/feature/work/backlog.test.mjs "backlog todo: rejects empty --done lists, trailing commas, empty elements and non-integers"; test: bin/feature/work/backlog.test.mjs "backlog todo: rejects overlapping --done and --replace indices regardless of argument order" |
| `claim` | normal, from a linked worktree or with `--branch` + `--checkout` | 3-line link written atomically; re-claim by the same branch succeeds | - | test: bin/feature/work/backlog.test.mjs "backlog claim --branch --checkout: delegated claim from main checkout, idempotent, conflict, validation" |
| `claim` | main checkout without flags, detached HEAD, no git | stderr, exit 1 | not linked | test: bin/feature/work/backlog.test.mjs "backlog claim: detached HEAD and non-git cwd are refused, no link written" |
| `claim` | link held by another branch | stdout `<id> taken by <owner>`, exit 1 | other link stays | test: bin/feature/work/backlog.test.mjs "backlog: concurrent claimants, context output, sort, tags, cap, unavailable" |
| `start <id> --assignee <agent> [--by <author>]` | normal, run in the ticket's repo | `git fetch origin`, worktree `.worktrees/<id>` on branch `<id>` off `origin/<default-branch>`, then claim, assign and `running` through the existing claim/assign/status paths; absolute worktree path printed last | step failure: exit non-zero naming the step and what is already done | test: bin/feature/work/backlog.test.mjs "backlog start: one command fetches, creates the worktree, claims, assigns and sets running, prints the worktree path" |
| `start` | item unknown, without `Intent:`, waiting on an open item, or linked to another branch; `--assignee` missing | exit 2 before anything changes | item, link and git state unchanged | test: bin/feature/work/backlog.test.mjs "backlog start: each refused precondition changes nothing" |
| `start` | rerun after a partial or full start | finished steps kept, same path printed, no second claim or assign comment, exit 0 | existing `.worktrees/<id>` on another branch or a checked-out branch `<id>`: exit non-zero, never reset or deleted | test: bin/feature/work/backlog.test.mjs "backlog start: a partial start is completed on rerun; existing worktree on another branch or own branch commits are never reset" |
| `release`, `drop`, `done` | link held by another branch, no `--force` | stdout `<id> taken by <owner>`, exit 1 | unchanged | test: bin/feature/work/backlog.test.mjs "backlog release, drop, done: link held by another branch without --force prints taken by owner, exits 1, leaves item and claim unchanged" |
| `done` | normal | `status: done`, `waits-on:` cleared, Notes and Comments kept, `Done:` line, moved to `done/`, link removed, log reminder printed | - | test: bin/feature/work/backlog.test.mjs "backlog done: sets status done, clears waits-on, preserves Notes and Comments" |
| `done` | `kind: fix` without `Cause:` or `catchable:` | stderr warning; still closes | - | test: bin/feature/work/backlog.test.mjs "backlog done: a kind fix item without Cause: or catchable: warns on stderr and still closes; with both it is silent" |
| `done` | `--evidence` without a path | stderr, exit 2 | not done | test: bin/feature/work/backlog.test.mjs "backlog done --evidence: odd paths pass through; missing value exits 2 and moves nothing; first --evidence wins" |
| `done` | today's done file exists | `<id> already marked done`, exit 2 | item stays open | test: bin/feature/work/backlog.test.mjs "backlog done: today's done file exists exits 2 with already marked done and leaves item open" |
| verb | missing, unknown or removed (`rename`, `clean`) | usage, exit 2 | files untouched | test: bin/feature/work/backlog.test.mjs "backlog rename: removed verb exits 2 with usage; item, claim and logs untouched" |
| any write | concurrent writers | every update kept, no torn file | - | test: bin/feature/work/backlog.test.mjs "backlog: concurrent status/assign/comment/todo/done writes preserve all updates without torn files" |
| `status`, `assign`, `comment`, `todo` | normal | every item change writes a `touched:` ISO frontmatter stamp; idle age = whole days since the newest of `touched`, the comment timestamps and `created` (local midnight), null without any | - | test: bin/entity/backlog.test.mjs "idleDays: newest of touched stamp, comment timestamps and created date; null without any; future stamps count as 0" |
| bank | missing | `NO_BANK`, exit 2 (`sync --bg`: silent exit 0) | none | test: bin/bank-cli.test.mjs "backlog sync --bg without a bank fails open: exit 0, no output; other backlog verbs still exit 2" |

Not checked: two sessions in one worktree claiming the same item.

### 4. Backlog sync

**Trigger/Input**: `bank backlog sync [--bg]`; open items with a link; `gh` in each link's checkout; the sync cache.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| linked item | landing PR merged after link time | item closed as in step 3 `done` with `Done: PR <n> merged <date>, branch <b>`; cache entry dropped; prints `moved <id>: ...` | - | test: bin/feature/work/backlog-sync.test.mjs "sync: a landing PR merged after link time moves the item to done/ with the Done line and drops link and cache entry" |
| linked item | landing PR merged and the body has open `- [ ]` Todo lines | item stays in the backlog with its link; cache entry dropped; prints `not moved <id>: PR <n> merged <date>; <count> open Todo lines left` (`backlog done` by hand still closes) | - | test: bin/feature/work/backlog-sync.test.mjs "sync: a merged item with open Todo lines stays in the backlog with its claim and prints not moved" |
| linked item | open landing PR | cache records OPEN and PR number | - | test: bin/feature/work/backlog-sync.test.mjs "sync: an open landing PR keeps the item and caches OPEN with the PR number, even beside an older merged one" |
| linked item | PR merged before link time, or into a non-default base | not closed | - | test: bin/feature/work/backlog-sync.test.mjs "sync: a merged PR from before the link time does not close the item; entry records MERGED" |
| `todo` item | its `waits-on:` item is done | lane derived again, `waits-on:` cleared, prints `<id>: todo -> <lane>` | - | test: bin/feature/work/backlog-sync.test.mjs "sync: moves a todo item to ready and clears waits-on once its waits-on item is done" |
| merged `kind: fix` | no `Cause:` or `catchable:` | warning line | still closes | test: bin/feature/work/backlog-sync.test.mjs "sync: a merged kind fix item without Cause: adds a warn line; a kind fix item with both stays quiet" |
| item | no link | cache entry removed | lists open | test: bin/feature/work/backlog-sync.test.mjs "sync: released item (no link) loses its stale OPEN cache entry and lists open" |
| link | checkout missing or legacy link | no `gh` call | drift shown | test: bin/feature/work/backlog-sync.test.mjs "sync: legacy one-line link and missing checkout dir make no gh call" |
| `gh` | missing, error, timeout, bad JSON | nothing moved; entry kept with `gh` failed | flag `gh as of <age>` in `list` | test: bin/feature/work/backlog-sync.test.mjs "sync: gh failure moves nothing, keeps the old entry and sets ghOk false" |
| done file | already exists | no second move | item stays open | test: bin/feature/work/backlog-sync.test.mjs "sync: existing done/<id>-<today>.md survives; no second Done line" |
| one item | throws | stderr names the id; exit 0 | other items go on | test: bin/feature/work/backlog-sync.test.mjs "sync: a failing item is reported on stderr with its id; exit stays 0" |
| cache | write fails | stderr line, exit 0 | old cache read next time | test: bin/feature/work/backlog-sync.test.mjs "sync: cache write failure logs to stderr, exits 0, and preserves old cache for next read" |
| project | none | one stderr line, exit 0 | none | test: bin/feature/work/backlog.test.mjs "backlog sync: no resolvable project exits 0 with one stderr line" |
| `--bg` | normal | returns before `gh` finishes; child output discarded | user sees moves in the next `list` | test: bin/feature/work/backlog.test.mjs "backlog sync --bg returns before a slow gh finishes" |

### 5. Session log and close

**Trigger/Input**: the agent writes one log per session per `prompts/protocol/log.md`; `/log final` runs `bank log-close <file>`; an end event runs `log-stub`.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| `log-close <file>` | normal | `closed: <now>` stamped once, so curate takes it without waiting for session end | - | test: bin/feature/session/log-stub-quality.test.mjs "log-close: CLI sets marker idempotently without duplicate key" |
| `log-close` | no file arg, or file missing | stderr usage or `file not found`, exit 0 | not closed; curate waits for session end (dead pid or 2h idle fallback) | test: bin/bank-cli.test.mjs "bank.mjs usage errors and happy paths for context, log-close, recent, backlog, sync" |
| end event | a log the session wrote with Write or Edit | `closed:`, `session:`, `cwd:` stamped | - | test: bin/feature/session/log-stub-quality.test.mjs "log-stub SessionEnd closes only logs this session wrote via Write/Edit" |
| end event | a log found by Bash redirect or heading match | `session:`, `cwd:` stamped, not `closed:` | - | test: bin/feature/session/log-stub-quality.test.mjs "K5 SessionEnd stamps session+cwd on Bash-written logs" |
| compaction | any log | not closed | - | test: bin/feature/session/log-stub-quality.test.mjs "log-stub: SessionEnd sets closed on session log, PreCompact does not" |
| stamp | throws | swallowed | log unstamped; curate waits for session end (no live pid in project and 2h idle fallback) | test: bin/feature/session/log-stub-quality.test.mjs "log-stub: stamp write error is swallowed, log stays unstamped and curate prep waits for fresh window" |
| log headings | missing or out of order | `check` warns (step 10) | log kept | test: bin/feature/bank/check.test.mjs "lintLog: valid log clean; markdown heading, missing or out-of-order heading warn" |

### 6. Stub and sweep

**Trigger/Input**: `log-stub` (hook JSON on stdin) at session end and compaction; `log-sweep [--bg]` at session start. Per-CLI transcript reading and hook rows: [adapters](adapters.md).
A stub holds, in order: header and pointers (`session:`, `transcript:`, `cwd:`, `branch:`, `item:`), counts, `user:`, `denied:`, `bank writes:`, `files modified:`, `files read:`, `bank items used:`, `signals:`, and a curator hint; [curator](curator.md) parses these section names.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| session with user text | normal | one stub per session, also when a log exists, rewritten in place by temp file and rename; user text and paths redacted by `SECRET_PATTERNS`; no assistant text | - | test: bin/feature/session/log-stub.test.mjs "log-stub: once per session, uses hook cwd, Write/Edit/Bash log, stub kept when a log appears, signals, never fails" |
| stub body | normal | sections as listed above, empty sections omitted; caps `USER_MAX`, `READ_MAX`, `FILES_CAP`, `ITEMS_CAP` keep a head and a tail with a `- (+k omitted)` line between them | - | test: bin/entity/stub.test.mjs "stubSec / stubBody / stubText: golden stub text, no assistant final" |
| tool errors | at least `ERROR_AT` | `signals:` with the count and up to 3 distinct redacted lines | - | test: bin/feature/session/log-stub.test.mjs "log-stub signals: tool errors only (ERROR_AT 1), 160-char cut, dedupe, cap 3, no count signals" |
| end event | normal | `closed:` = last record time; a newer transcript reopens it | - | test: bin/feature/session/log-stub.test.mjs "log-stub: closed is the last record ts, not the run time; a later SessionEnd restamps it" |
| branch | claims an item | `item: <id>` line | - | test: bin/feature/session/log-stub.test.mjs "log-stub: no item line when the branch holds no claim" |
| transcript | only `/clear` markup, no user text | no stub | nothing to curate | test: bin/feature/session/log-stub.test.mjs "log-stub: transcript whose only user records are /clear markup writes no stub; /clear then a real turn still does" |
| cwd | under the temp dir while the bank is not | no stub | - | test: bin/feature/session/log-stub-quality.test.mjs "K4 stub: none when cwd is under os.tmpdir() (symlink-resolved) and the bank is not temp" |
| cwd | dead with no git ancestor | no stub | - | test: bin/feature/session/log-stub.test.mjs "log-stub: dead cwd with no git ancestor writes nothing" |
| stub write | temp write or rename throws | stderr line, exit 0 | previous stub stays whole | test: bin/feature/session/log-stub.test.mjs "log-stub: temp write failure prints stderr line, exits 0, and keeps previous stub whole" |
| sweep | normal | replays idle sessions of the last `SWEEP_DAYS` whose end hook never ran, at most `SWEEP_CAP` per run, oldest first, closing like an end event | - | test: bin/feature/session/log-sweep.test.mjs "sweep: at most SWEEP_CAP sessions per run, oldest first" |
| sweep | live session or already-closed record | left alone | - | test: bin/feature/session/log-sweep.test.mjs "sweep: live session and already-closed record are left alone" |
| sweep | writer throws or writes nothing | session recorded by transcript time | not replayed until the transcript changes | test: bin/feature/session/log-sweep.test.mjs "sweep: a session that yields no record (writer false or throws) is ledgered by mtime and not re-read until the transcript moves" |
| sweep | lock held, or no bank | exit 0, nothing written | next start retries | test: bin/feature/session/log-sweep.test.mjs "log-sweep CLI: held lock exits 0 without writing; no bank exits 0" |
| `--bg` | normal | returns at once, empty stdout | - | test: bin/feature/session/log-sweep.test.mjs "log-sweep CLI: --bg returns at once with empty stdout and the stub appears" |

### 7. Recent

**Trigger/Input**: `bank recent [--days N]` or `bank recent --file <path>`; the agent per `prompts/protocol/protocol.md` § Log.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| `--days N` | normal | per project, current first, one line per log, newest open time first: open time, close state, slug, Intent of its first backlog tag; stubs not listed; read-only | - | test: bin/feature/session/recent.test.mjs "recent: window, open vs closed, newest open time first, stubs and commits not listed, read-only" |
| `--file <path>` | normal | sessions of this project whose stub lists the path as modified or read, modified and narrow first, with branch and Intent | - | test: bin/feature/session/recent.test.mjs "recent --file: worktree path of a removed worktree and repo-relative input find the session with its Intent" |
| args | other forms, `--days` below 1 | usage, exit 2 | none | test: bin/feature/session/recent.test.mjs "recent: --file usage errors and no repo" |
| `--file` | cwd not a git repo | stderr, exit 1 | none | test: bin/feature/session/recent.test.mjs "recent: --file usage errors and no repo" |
| result | empty | `no sessions logged` or `no sessions touched this file`, exit 0 | none | test: bin/feature/session/recent.test.mjs "recent: empty bank prints no sessions logged and recent --file prints no sessions touched this file, exit 0" |
| bank | missing | `NO_BANK`, exit 2 | none | test: bin/bank-cli.test.mjs "bank.mjs NO_BANK exit codes and byte-identical output per command" |

### 8. Search

**Trigger/Input**: `bank search <terms...> [--k N] [--fts-only|--sem-only] [--json]`, `bank search --index`; knowledge notes and Markdown under bank `docs/`; ollama at `external.ollama_host` with `external.embed_model`.
Other projects' rules are found with `rg` per `prompts/protocol/protocol.md` § Knowledge.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| terms | normal | re-indexes changed notes; ranks BM25 and cosine lists by reciprocal rank fusion; sem-only hits under `MIN_COS` dropped; k hits (default 5), each `path`, `via`, strength, summary, then a snippet line | - | test: bin/feature/bank/search.test.mjs "hybrid: fts and sem disagree -> RRF rank order asserted" |
| output | other parts parse it | tab-separated columns as in `bank --help`; `# no matches` when empty; `--json` prints mode, status, results | - | test: bin/feature/bank/search.test.mjs "match provenance: output shape for fts, sem-only and both; tab in summary collapsed" |
| bank doc | Markdown under `docs/` | searchable with bank-relative path and heading or filename summary; removed from results when deleted; `invalid_at` excludes it | - | test: bin/feature/bank/search-index.test.mjs "bank docs are searchable and removed from results when deleted" |
| note | `invalid_at` in frontmatter | not searchable, also when invalidated after indexing | - | test: bin/feature/bank/search-index.test.mjs "invalid_at notes are not searchable, also when invalidated after indexing" |
| fact line | `invalid_at:` | that line stripped; when every fact line is invalid the note is dropped | - | test: bin/feature/bank/search-index.test.mjs "all-invalid fact lines exclude the note from FTS and semantic search, also after transitioning from live" |
| query | mixed Vietnamese and English | only English words go to FTS | - | test: bin/feature/bank/search.test.mjs "ftsQuery: mixed VI query ORs only ASCII words; pure VI query keeps words" |
| ollama | down, slow, bad reply, budget `timeouts.embed_budget_ms` spent | stderr warning; FTS only; `# mode: fts-only (<reason>)`, exit 0 | agent translates terms to English (INDEX header) | test: bin/feature/bank/search.test.mjs "cli: dead ollama -> exit 0, stderr warning, results on stdout; --json; --k; --fts-only" |
| `OLLAMA_HOST` | not loopback | no request sent; FTS only | note text never leaves the machine | test: bin/feature/bank/search.test.mjs "non-loopback OLLAMA_HOST: no request sent, fts-only status" |
| embedding | stops part way | `# mode: hybrid (partial index: ...)` | next call embeds the rest | test: bin/feature/bank/search-index.test.mjs "mid-sync embed failure then retry: stops on error, retried next call" |
| `--k` | not an integer ≥ 1 | stderr warning, k = 5 | - | test: bin/feature/bank/search.test.mjs "--k: non-integer or < 1 uses 5 with a stderr warning" |
| terms | none usable | usage on stderr, exit 0 | - | test: bin/feature/bank/search.test.mjs "cli: no usable terms (empty, punctuation, operators only) prints usage on stderr and exits 0" |
| cache | not writable | stderr warning; in-memory index | slower, not persisted | test: bin/feature/bank/search-index.test.mjs "read-only cache: chmod 500 .cache falls back to :memory:, stderr warning, results printed, exit 0" |
| cache | corrupt or old schema | deleted and rebuilt once, warning | second failure exits 2 | test: bin/feature/bank/search-index.test.mjs "corrupt bank.db (garbage bytes) rebuilds with warning" |
| `--index` | normal | embeds every note with no shared budget; one summary line | - | test: bin/feature/bank/search-index.test.mjs "bank search --index: full index with no embed budget, one-line summary, exit 0" |
| bank, `node:sqlite`, any | missing, cannot load, unexpected | stderr `bank: search: <msg>` or `NO_BANK`, exit 2 | INDEX header tells the agent to use `rg` | test: bin/bank-cli.test.mjs "bank.mjs NO_BANK exit codes and byte-identical output per command"; test: bin/bank-cli.test.mjs "bank.mjs search: an unexpected error prints bank: search: <msg> on stderr and exits 2" |

### 9. Sync

**Trigger/Input**: `bank sync [--msg <file>] [--bg]`; end events, `curate commit`, the user.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| bank | normal | stages every changed file, commits with the `--msg` text or `bank: <project> <date>`, fetch, rebase with autostash when behind, push; prints `bank sync: pulled <n>, pushed <m>` or up to date | - | test: bin/feature/bank/sync.test.mjs "bank sync: diverged" |
| a changed file | matches a `SECRET_PATTERNS` pattern; assignment values that are calls or member chains do not match, and `.html` under `work/<p>/docs/` or `docs/` is not scanned | stderr `held back <file> (possible secret <name>)`; not staged; others committed | stays local | test: bin/feature/bank/sync-commit.test.mjs "bank sync: secret file anywhere stays unstaged and named; non-ASCII path ok" + "bank sync: Archify html under work/<p>/docs/ is committed, same text in a note is held" |
| `--msg` | no path or unreadable | stderr, exit 1 | nothing committed | test: bin/feature/bank/sync-commit.test.mjs "bank sync: unreadable or missing --msg file exits 1, no commit" |
| bank | not a repo, or detached HEAD | stderr, exit 1 | none | test: bin/feature/bank/sync-commit.test.mjs "bank sync: not a git repo or detached HEAD" |
| bank | merge in progress or unmerged paths | stderr, exit 0, nothing staged | resolved by hand | test: bin/feature/bank/sync-commit.test.mjs "bank sync: merge in progress exits 0 and skips" |
| commit | fails (e.g. index lock) | stderr, exit 0 | changes stay; next sync retries | test: bin/feature/bank/sync-commit.test.mjs "bank sync: index.lock exits 0 with a stderr line" |
| remote | none | `no remote, push skipped`, exit 0 | local commit only | test: bin/feature/bank/sync.test.mjs "bank sync: no remote still snapshots" |
| fetch | empty remote | first push of the branch | - | test: bin/feature/bank/sync.test.mjs "bank sync: first sync into an empty bare remote pushes the branch" |
| fetch, push | fails | stderr, exit 0 | commit local; the stderr line names the reason; next sync retries | test: bin/feature/bank/sync-commit.test.mjs "bank sync: unreachable remote exits 0 with one stderr line, local commit kept" |
| rebase | conflict or untracked files in the way | rebase aborted, stderr names files, exit 0 | local edits restored; resolved by hand | test: bin/feature/bank/sync.test.mjs "bank sync: rebase conflict on a dirty tree restores local edits" |
| autostash | apply conflict | stderr names files and stash, exit 0, no push | changes kept in the stash | test: bin/feature/bank/sync.test.mjs "bank sync: autostash conflict" |
| `--bg` | normal | detached child with output discarded, returns at once | a background failure is not reported; the next foreground `bank sync` prints it | test: bin/feature/bank/sync-commit.test.mjs "bank sync --bg: returns fast, detached child commits" |

### 10. Check

**Trigger/Input**: `bank check`; `bank setup` end; `curate commit` (as warnings); `bank ui` check card. Scope: global plus the cwd project, or every project outside a git repo; `prompts/protocol/`; `prompts/pstack/`; Claude Code settings and plugin install. The `bank ui` check card requests one scope (`scope` query param) and shows that scope's messages; guard fixtures stay CLI-only.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| bank | normal | `bank check: ok` or `<n> error, <m> warn`, findings grouped, a size table per scope; exit 1 on any error, else 0 | user fixes the file | test: bin/feature/bank/check.test.mjs "check: clean bank passes, long backlog item is fine" |
| bank | missing | `NO_BANK`, exit 1 | none | test: bin/feature/bank/check.test.mjs "missing bank: check exits 1, backlog exits 2 and creates nothing" |
| `prompts/protocol/` | file missing, a ref missing or not named in `protocol.md`, curate role heading missing | error | - | test: bin/feature/bank/check.test.mjs "check: protocol refs named both ways" |
| rule | no frontmatter, missing `source` or `created`, url source, `paths:` | error | - | test: bin/feature/bank/check.test.mjs "check: budget, frontmatter, url source failures" |
| note | missing `created` or `summary`, or `source` (frontmatter, or per fact) | error | - | test: bin/entity/note.test.mjs "noteProblems: subject note with per-fact (source: ...) needs no frontmatter source; overview still does" |
| note | non-overview live note over `knowledge.note_warn_chars` | warn: split into sub-subjects | - | test: bin/feature/bank/check.test.mjs "check: subject note with per-fact source passes, lints missing paths on live facts, skips invalid_at facts, and warns on oversized notes" |
| note, rule | `summary:` over 80 chars (`SUMMARY_MAX`, `bin/entity/note.mjs`) | warn: `<path>: summary <n> chars`, shorten to one line | - | test: bin/feature/bank/check.test.mjs "check: summary over 80 chars warns with path and length for a note and a rule, 80 is fine" |
| learned skill | name not the folder, description over `SKILL_DESC_MAX`, url source, missing file | error | - | test: bin/entity/skill.test.mjs "lintSkills: description of exactly 250 chars is accepted; 251 is rejected" |
| guard | lint problem or failing fixtures | error | - | test: bin/feature/bank/check.test.mjs "check: a failing fixture prints an ERROR line naming it and exits 1" |
| any layer, `work/`, bank docs, guard code, ledger | possible secret | error with path:line and pattern name, never the match | - | test: bin/feature/bank/check.test.mjs "check: flags secrets without echoing them" |
| `prompts/protocol/dispatch.md`, `prompts/pstack/models.md`, `prompts/pstack/version` | registry file missing, unknown role or CLI, empty table or cell, outside model name, effort suffix in a role cell, bad version | error | - | test: bin/entity/pstack-models.test.mjs "registryProblems: flags effort suffixes in Models role cells" |
| ledger | line does not parse | error with line number | - | test: bin/feature/bank/check.test.mjs "check: bad ledger lines are reported with line numbers" |
| context block | at `OUT_MAX` / at `OUT_WARN` | error / warn | - | test: bin/feature/session/context.test.mjs "rules over the output cap: never cut mid-rule; each rule past the cap is named by path to Read" |
| rules, learned skill descriptions | bodies over `RULES_WARN` / descriptions over `SKILLS_DESC_WARN` | warn | - | test: bin/feature/bank/check.test.mjs "check: rules warn counts body chars after frontmatter, global and project separately" |
| session-start load | whole load (glossary, protocol, rules, skills; INDEX is not injected) over `CONTEXT_WARN` | warn only | - | test: bin/feature/bank/check.test.mjs "check: CONTEXT_WARN counts glossary, protocol, global rules and skills, plus enabled project parts, warning only" |
| knowledge refs | line numbers, missing paths, unknown commits | warn; an archived log source resolves | - | test: bin/feature/bank/check.test.mjs "check: a source log that curate moved to log/archive/ resolves, a truly missing log still warns" |
| `work/<p>/docs/` | loose file or folder naming no item or session | warn | - | test: bin/feature/bank/check.test.mjs "check: work docs layout warns on loose files and unknown folders" |
| `bank ui` check card | `scope` param: `global`, a bank project, or absent (cwd project, else global); unknown scope falls back | bad/warn for that scope only (global plus the scope), size table and shared sizes still cover every scope, and limit (`context.total_warn_chars`) | - | test: bin/feature/live/serve.test.mjs "serve: /api/check filters bad/warn to the scope param, sizes stay all-scope" |
| logs, guards, settings, plugin, skills | bad headings, no dispatcher record, permission counts, plugin missing, name clash, description budget, unreadable skills dir | warn | - | test: bin/feature/bank/check.test.mjs "check: a missing luna-bank plugin install warns" |

Not checked: other projects' files when run inside a repo.

### 11. UI

**Trigger/Input**: `bank ui [port] [--no-open]`, default port 4777 on `127.0.0.1`; the bank; trash dir `paths.trash_dir`.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| browser | normal | lists bank files with item state, search, check card, context switch, guards, kanban | - | test: bin/feature/live/serve.test.mjs "serve: list+refs, read, delete to trash, restore; refuses traversal, symlinks, foreign Host, headerless mutations" |
| browser | Kanban drag: `POST /api/backlog-status?p=<item>&status=<lane>` | runs the `backlog status` code (`applyStatus`), file `status:` changes, reload shows the new column | - | test: bin/feature/live/serve.test.mjs "serve: POST /api/backlog-status moves a card through the backlog status code; done, unknown, foreign Host and headerless are refused" |
| browser | Kanban drop on `done`, unknown or done item, foreign Host, missing x-bank header | 400 / 404 / 403, drop snaps back with an error | item file unchanged | test: bin/feature/live/serve.test.mjs "serve: POST /api/backlog-status moves a card through the backlog status code; done, unknown, foreign Host and headerless are refused" |
| browser | Kanban card `+ tag` (Enter) or `×` on a tag chip: `POST /api/backlog-tag?p=<item>&action=add\|rm&tag=<slug>` | runs the `backlog tag` code (`applyTag`), the item's `tags:` field changes, the board reloads with the chip; a done item is tagged through its own key | bad action or non-slug tag 400, unknown item 404, foreign Host or missing x-bank header 403; item file unchanged | test: bin/feature/live/serve.test.mjs "serve: POST /api/backlog-tag adds and removes a tag on open and done items through the backlog tag code; bad input, foreign Host and headerless are refused" |
| browser | open `#kanban` | swimlane board by default (saved `view` wins; `kanbanState` keeps `cols`, `hiddenCols`, `view`, `swimBy`, `collapsed`, `parent`, `tags`, `sidebarOpen`, `sidebarTab`; saved `group` and `stale` keys are ignored): a row per parent with open work coloured by its `color:` (one of the 12 named hues in `COLOR_HUES`; any other value leaves the row uncoloured), a collapsed `CLOSED` section at the bottom for groups with nothing open (done within 14 days), `Parent \| Tag` swimlanes, parent colour chips and tag chips as filters | - | test: bin/feature/ui/views/kanban/board.test.mjs "swimlane view is the first view: lanes by parent with open work, then no parent, then the closed section under a divider"; test: bin/feature/ui/views/kanban/board.test.mjs "saveKanbanState and restoreKanbanState persist per bank and ignore repeat restore on same bank"; test: bin/feature/ui/views/kanban/board.test.mjs "state saved before the swimlane board restores into the swimlane view and drops group and stale" |
| browser | open item idle at `idle.amber_days` (7) or more | `idle <n>d` chip in the card footer row beside the kind and assignee chips, tiered amber 7d / orange 14d / red 30d (`idle.*_days` in config, env-overridable); done items never carry one | - | test: bin/feature/live/serve.test.mjs "serve: /api/state carries idle age and tier for open items only; Kanban idle chip beside the date and no stale only filter" |
| browser | `running` or `review` item with Orca available | `/api/state` carries `workers: { leads, flags }` (served from an in-memory cache refreshed in the background after `serve.worker_cache_ttl_ms`; the first request after start carries none; the worker-list scan stops after `backlog.worker_list_stop_pages_count` consecutive pages with no worker of a `running`/`review` item); Kanban card shows one collapsed summary line per lead (`is-alert` when lead or child `failed`/`stopped`), toggling the child list without opening the card | omitted when Orca absent or fails (fail-open) | test: bin/feature/live/serve.test.mjs "ui: kanbanCard renders flat V3 worker header, numbered rows with indented retry, model popover, local start HH:MM, toggles without opening card"; test: bin/feature/live/serve.test.mjs "serve: /api/state includes workers for running items with orca on PATH and omits without orca"; test: bin/feature/live/serve.test.mjs "serve: /api/state serves cached workers within serve.worker_cache_ttl_ms and refreshes them once it has elapsed"; test: bin/feature/work/worker-state.test.mjs "workerStates: paging stops after N consecutive pages with no open-item worker; large N scans everything" |
| request | `Host` not the loopback port, or a mutation without `x-bank: 1` | 403 | none | test: bin/feature/live/serve.test.mjs "serve: POST /api/commit without x-bank header returns 403" |
| delete | normal | file moved to the trash; restore moves it back | - | test: bin/feature/live/serve.test.mjs "serve: list+refs, read, delete to trash, restore; refuses traversal, symlinks, foreign Host, headerless mutations" |
| trash entry | older than `trash.max_age_days` | purged automatically when the UI loads state | entries under the limit stay | test: bin/feature/live/serve.test.mjs "serve: auto-purges expired trash entries on /api/state and honours BANK_TRASH_MAX_AGE_DAYS" |
| purge now | kind valid and `x-bank: 1` sent | trash entries of that kind purged | missing header 403, bad or missing kind 400 | test: bin/feature/live/serve.test.mjs "serve: POST /api/purge purges by kind, validates kind and x-bank header" |
| delete | a log or stub in `work/<p>/log/` (not archive) | 403 | file unchanged | test: bin/feature/live/serve.test.mjs "serve: delete refuses a log or stub in work/<p>/log/, allows other files and the archive" |
| delete, read | traversal, symlink, not a bank file | 404 | file unchanged | test: bin/feature/live/serve.test.mjs "serve: list+refs, read, delete to trash, restore; refuses traversal, symlinks, foreign Host, headerless mutations" |
| restore | bad id or path / not in trash / target exists / symlinked dir | 400 / 404 / 409 / 400 | trash copy stays | test: bin/feature/live/serve.test.mjs "serve: restore failure cases (400 bad id/path, 404 not in trash, 409 target exists, 400 symlinked dir) keep trash copy" |
| commit | normal | local snapshot commit, never pushed; secret files held back | - | test: bin/feature/live/serve.test.mjs "serve: POST /api/commit creates snapshot commit and clears dirty count" |
| commit | not a repo, detached HEAD, merge in progress, commit fails | 500 or 409 with the sync message | nothing committed | test: bin/feature/live/serve.test.mjs "serve: POST /api/commit returns 500 outside a git repo and 409 during a merge, with the sync message and nothing committed"; test: bin/feature/bank/sync-commit.test.mjs "snapshotBank: not a git repo returns code 1 and stop true" |
| state | unpushed commits | `ahead` count; null without upstream | - | test: bin/feature/live/serve.test.mjs "serve: /api/state ahead counts unpushed commits, null without upstream" |
| `GET /api/refs` | normal | JSON `{ v, refs }` mapping each listed bank file path to paths citing it (separate O(n²) scan); consumed by referenced-by badges loaded after first render | - | test: bin/feature/live/serve.test.mjs "serve: list+refs, read, delete to trash, restore; refuses traversal, symlinks, foreign Host, headerless mutations" |
| `GET /api/guards` | normal | JSON row per guard with signal counts, `effect`, `fm`, declared `event` list and `body`; consumed by Guards view | unreadable signals leave zero counts, not a 500 | test: bin/feature/live/serve.test.mjs "serve: GET /api/guards lists guards with counts, fm and body; read-only"; test: bin/feature/live/serve.test.mjs "serve: GET /api/guards with unreadable signals returns 200 and zero counts" |
| `GET /api/audit-measure?id=<measure id>` | valid measure id | JSON `{ results }` from `runMeasures` for that measure; consumed by Audit dashboard screens (`#audit/rules`) | unknown or missing id returns 400 | test: bin/feature/live/serve.test.mjs "serve: GET /api/audit-measure returns measure results and rejects unknown or missing id" |
| `GET /guide/` | normal | serves the mkdocs guide from `site/` with per-extension content types; the header Guide button opens it in a new tab; builds `site/` first when `site/index.html` is missing, and rebuilds in the background while serving the existing site when `mkdocs.yml` or a `docs/guide` file is newer than it; 404 `guide site not built (auto-build failed; run: uvx --with mkdocs-material --with mkdocs-static-i18n mkdocs build)` when that build fails, 404 on traversal outside the site root | - | test: bin/feature/live/serve.test.mjs "serve: /guide/ auto-builds a missing site, 404s with the build hint when the build fails, and on traversal" |
| port | in use | prints busy, opens that URL | old server keeps serving | test: bin/feature/live/serve.test.mjs "serve: port in use prints busy, opens that URL, and old server keeps serving" |
| bank | missing | exits non-zero, no server | none | test: bin/feature/live/serve.test.mjs "serve: missing bank exits non-zero without starting a server" |

### 12. Session projects

**Trigger/Input**: `bank project list|add <bank-project>|show`; `ORCA_AGENT_SESSION_ID`; `orca repo list`; `guards/global/session-project-edit/`.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| `list` | normal | prints `<name>\t<path>\t(orca: <displayName>)` for each `orca repo list` entry whose path matches a bank project | prints nothing and exits 0 when `orca` fails | test: bin/feature/session/project-cmd.test.mjs "project list: matches orca repos to bank projects by path, ignoring displayName mismatch", "project list: prints nothing and exits 0 when orca fails" |
| `add <name>` | matched project and session key present | registers `{ name, path }` in `bank:.cache/session-projects/<key>.json` (`key` = `ORCA_AGENT_SESSION_ID` only; terminal handle is metadata, never identity) and prints `added <name>\t<path>`, then the project's rules and skills blocks when either is non-empty | unknown project or missing session key exits 2 | test: bin/feature/session/project-cmd.test.mjs "project add and show: registers matched project for sessionKey and prints it on show", "project add: rejects unknown project and missing session key with exit 2" |
| `show` | normal | prints `<name>\t<path>` per registered project (empty when unregistered or no session key), exits 0 | - | test: bin/feature/session/project-cmd.test.mjs "project add and show: registers matched project for sessionKey and prints it on show" |
| `session-project-edit` guard | `Edit`, `Write`, `MultiEdit`, `NotebookEdit` before-tool | blocks edits outside the session's registered project paths, exempting the bank dir and `~/.orca/bots`; unregistered sessions pass | fails open when unregistered or session key absent | test: guards/global/session-project-edit/session-project-edit.test.mjs "check.mjs: blocks outside registered projects, allows registered, bank, bots, and unregistered" |

## Invariants

| Invariant | Proven by |
|---|---|
| Bank code writes no file into a project repo except the git-excluded project skill links of `skills-sync` | test: bin/feature/setup/skills-sync.test.mjs "git status --porcelain is empty after sync" |
| `context`, `log-stub`, `log-close`, `log-sweep`, `skills-sync` and `backlog sync` exit 0 on every runtime failure; a hook never blocks a session on bank state | test: bin/feature/session/log-stub.test.mjs "log-stub: once per session, uses hook cwd, Write/Edit/Bash log, stub kept when a log appears, signals, never fails" |
| Only `bank sync` and the `bank ui` snapshot commit in the bank; a session never runs git there | prompt: prompts/protocol/protocol.md § Bank |
| A file matching a `SECRET_PATTERNS` pattern is never committed by sync or the UI snapshot, except `.html` under `work/<p>/docs/` or `docs/` (`scanExempt`) | test: bin/feature/bank/sync-commit.test.mjs "snapshotBank: holds back file matching SECRET_PATTERNS pattern" + "bank sync: Archify html under work/<p>/docs/ is committed, same text in a note is held" |
| A note with `invalid_at` is in neither INDEX nor search | test: bin/feature/bank/search-index.test.mjs "invalid_at notes are not searchable, also when invalidated after indexing" |
| Two claims of one id never both succeed | test: bin/feature/work/backlog.test.mjs "backlog: concurrent claimants, context output, sort, tags, cap, unavailable" |
| A stub is replaced only whole (temp file and rename) | test: bin/feature/session/log-stub.test.mjs "log-stub: stub is replaced atomically by temp file and rename (new inode, no leftover tmp)" |
| No bank command deletes a log or stub; curate moves them to `log/archive/` | test: bin/feature/live/serve.test.mjs "serve: delete refuses a log or stub in work/<p>/log/, allows other files and the archive" |
| Items and links change only through backlog verbs, except `## Notes` | prompt: prompts/protocol/backlog.md § Backlog item format |

## Reference

- Goal: `docs/goals.md` "bank-memory".
- Decisions: `docs/adr/0032-memory-bank.md`, `0034-backlog-replaces-state.md`, `0036-ollama-embeddings.md`, `0037-layer-membership-definitions.md`, `0039-work-layer-derived-states.md`, `0040-rule-skill-boundary-retrieval-reachability.md`; `docs/proposals/2026-11-23-specs-as-behaviour-contracts.md`.
- Map: `docs/map.md` (code per command, data layout); limits and tunables: `config/defaults.json`.
- Explainers: `docs/overview/01-component-map.html`, `06-curate.html`, `11-backlog-orchestrate.html`, `12-retrieval-context.html`, `15-verification.html`.
- Measures: [eval](eval.md).

## Open

### Code versus intent

- `bin/bank.mjs:10-14`: a missing `config/defaults.json` exits 1 from every command, including hook commands that otherwise always exit 0 (invariant above); a broken checkout blocks hooks that must fail open.

### Undecided

None.
