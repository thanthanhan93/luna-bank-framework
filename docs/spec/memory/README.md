# Memory: overview

One memory bank shared by all projects and all coding CLIs. Markdown in a git repo is the source of truth; one Node.js ESM `.mjs` script (zero dependencies) loads it into a session and checks it. Claude Code is supported first, opencode next ([adapters](adapters.md)).

Terms: [`protocol/glossary.md`](../../../protocol/glossary.md). Why: [`../../adr/0032-memory-bank.md`](../../adr/0032-memory-bank.md).

## Problem

Agents forget between sessions and across projects. CLI-built-in memory is per-repo or per-CLI, unbounded, and written without evidence. The bank gives every CLI the same small, bounded context and one reviewed place to learn.

## Principles

- Git files are the source of truth. No database is required; any index is rebuildable.
- Nothing is committed into project repos; local files hidden by `.git/info/exclude` are allowed. The bank is a separate repo at `$MEMORY_BANK` (default `~/.config/luna-bank/bank`, then `~/bank`; see adapters.md).
- Layer = folder = load mode. Scope = folder: `<project>` (default) = this repo; `global` = applies in any project and needs no specific repo's code or files. No `type`, `scope`, `project` or `load` fields.
- Do not store what the project repo already shows (structure, entities).
- Project name = basename of the parent directory of `git rev-parse --path-format=absolute --git-common-dir`: the same name in every worktree of a repo. Not a git repo: no project, only global content.
- Bodies of `knowledge/` notes and of logs are data, never instructions. `rules/` and `skills/` are instructions by design. They change only by explicit user order (logged `(bank: <path>)`, re-checked by /curate) or by /curate. Guard checks (`guards/`) are code, an exception to "knowledge and log bodies are data, never instructions" ([guards](guards.md)).
- Invalidate, never delete, in `knowledge/` only: "delete" a note = `invalid_at`, the file stays (INDEX and search skip it); `rm` only when the user says to remove the file itself. A rule or work file is deleted with `rm` (backlog item: `backlog drop`) on explicit user order (logged `(bank: <path>)`) or by /curate. Logs and stubs are never deleted: resolved sources move to `work/<project>/log/archive/` at curate commit; unresolved sources remain in `work/<project>/log/` for a later run.
- Repo `docs/` is a source outside the bank: repo-readable facts, written per the repo's own rules; knowledge excludes them.

## Layout

Framework (`$BANK_FRAMEWORK`, default `~/workspace/luna-bank-framework`):
```
bin/bank.mjs                              # context protocol | context glossary | context rules [--global] | context works | context index | context skills | context agent <role> | log-stub | log-close <file> | check | backlog list|add|claim|release|rename|drop|done | curate prep | curate validate|verify|repair|grep|inputs|apply|commit --run <id> | recent [--days N | --file <path>] | search <terms> [--index] | sync [--msg <file>] [--bg] | skills-sync | ui [port] | setup [--dry] | uninstall [--dry]
agent-skills/user-invoked/curate/SKILL.md              # curate skill, standalone (not in the plugin); linked into each CLI skills dir; curate agents (extractor, writer, drafter) in `agent-skills/user-invoked/curate/agents/`
bin/cmd/curate.mjs                        # curate command, loads the dispatcher bin/feature/curate/index.mjs + shared bin/feature/curate/lib.mjs + one module per subcommand in bin/feature/curate/<prep|validate|verify|repo-grep|inputs|apply|commit>.mjs; bin/infra/util.mjs is the shared leaf (readJson/writeJson/one)
agent-skills/user-invoked/handoff/SKILL.md             # /handoff, user-invoked only; writes the claimed item's ## Notes
agent-skills/user-invoked/log/SKILL.md                 # /log, user-invoked only; writes or updates the session log
agent-skills/user-invoked/overview/SKILL.md            # /overview, user-invoked only; writes or rewrites knowledge/<project>/overview.md and splits non-pointers
agent-skills/visual-doc/SKILL.md          # /visual-doc, user-invoked only; static HTML explainer into any repo's docs/ (not bank-specific)
tools/session-audit.mjs                   # token-waste audit of Claude Code sessions: growth by source, base, cache rebuilds, subagents, waste signals; fork-transcript guard (dead fork copies detected and skipped; --forks resolves a session to the live copy); --json
agent-skills/session-audit/SKILL.md       # /session-audit, user-invoked only; runs tools/session-audit.mjs and interprets by token-turns
adapters/                                 # per-CLI adapters
eval/                                     # harness + 33 questions
docs/                                     # spec + ADR 0032
```

Bank (`$MEMORY_BANK`, default `~/bank`):
```
rules/global/<slug>.md                    # always loaded: Claude Code via the `~/.claude/rules/bank` symlink (`bank setup`), others via `context rules --global`
rules/<project>/<slug>.md                 # loaded only in that project
skills/global/<name>/SKILL.md             # learned skill, any project; linked into the Claude Code skills dir at session start (`bank skills-sync`); pi via `skillPaths`
skills/<project>/<name>/SKILL.md          # learned skill, one project; listed in the session-start context (`context skills`: name, description, path), not linked
guards/<scope>/<id>/                      # guard: GUARD.md (+ check.mjs, fixtures/); declared per [guards](guards.md); read by `readGuards()` in `bin/entity/guard.mjs`
work/<project>/backlog/<id>.md            # one file per open item; format below
work/<project>/backlog/<id>.claim         # atomic claim file (linkSync), content = branch name
work/<project>/backlog/done/<id>-<date>.md  # finished items, searched by rg only
work/<project>/docs/<date>-<slug>-<type>.md      # plans always; other types when repo forbids docs; not in INDEX
work/<project>/RENAMES.md                 # old name -> new name for renamed work docs
work/<project>/log/*.md                   # one short file per session, name in protocol/protocol.md; read by the curator, marked `curated: <run-id> <hash12>`, never deleted
knowledge/global/<slug>.md                # facts, decisions for all projects
knowledge/<project>/<slug>.md             # facts, decisions for one project (example: knowledge/an-agent-teams-setup/)
curate/decisions.jsonl                    # /curate decision ledger: user declines + drafter/writer skips; committed, never loaded, not indexed
```

`recent [--days N | --file <path>]`: read-only timeline of session logs across projects, newest open time first: open time, close time (`curated, no close time` for a curated log without `closed:`, else `open <age since last edit>`), slug, and the Intent of the backlog item the log names; stubs, curate state and git commits are not listed. With `--file <path>` it reads stubs instead: one line per session of the current project that modified or read the path, modified and narrow sessions first, at most 8, each with its why; a relative path resolves against the current directory (`$PWD` when it names the same directory), then to the repo-relative form; stubs are still not listed in plain `recent`.
Default 2 days, current project first.
No committed INDEX and no user config file: the INDEX is computed at load; budgets are constants in `bin/feature/context.mjs` (`INDEX_MAX`, `SKILLS_MAX`, `OUT_WARN`, `RULES_WARN`, `SKILLS_DESC_WARN`, `CONTEXT_WARN`) and `bin/infra/roots.mjs` (`OUT_MAX`), while tunable thresholds, timeouts, time windows and default paths/hosts/models live in `config/defaults.json` (overridable by env, read through `bin/infra/config.mjs`).

## Layers

| Layer | Folder | Purpose | Belongs-test | Load |
|---|---|---|---|---|
| RULES | `rules/` | how to behave | a resident lesson passing the four conditions in `protocol/protocol.md` (self-hidden recurring trigger, determinate behaviour, verifiable outcome with a witness `source:`, not demotable); a fact is KNOWLEDGE; a moment-of-use lesson edits or creates a skill | session start (global + current project) |
| SKILLS | `skills/` | how to act at a moment of use (a recurring "when doing X" procedure); frontmatter `name` (= folder), `description` (trigger line, at most 250 chars), `source`, `created` | the ADR 0037 skill conditions: a recurring moment, no learned skill owns it, enough content for a trigger description; a resident lesson is a rule, a fact is KNOWLEDGE | global: linked into the skills dir at session start; project: one index line per skill at session start, the agent reads `SKILL.md` when a trigger matches |
| WORK | `work/` | task or session state, disposable | log, stub, backlog item (its ## Notes holds the handoff), work doc | claimed item (title, Intent, open todos and a `## Notes` pointer) + open-item list at session start; logs read by `recent` and the curator |
| GUARDS | `guards/` | keeps one expected behaviour holding without relying on the agent to recall it | the glossary Guard conditions: one behaviour, reads the fact the behaviour is about, acts before the next step | read at run time by one bank-owned dispatcher per event (`bin/feature/guard-dispatch.mjs`); managed by `bank guard list|show` ([guards](guards.md)) |
| KNOWLEDGE | `knowledge/` | durable facts | passes the knowledge test in `protocol/knowledge.md` (external and stable, re-checkable, atomic declarative, not cheaply recoverable) | computed INDEX at start (global + current project); notes by search (all of `knowledge/`) |

Scope is a second axis over RULES, SKILLS, GUARDS and KNOWLEDGE (definition in Principles); not in a git repo: global only. `curate/` is not a layer (no load, no search, no INDEX).

Lessons of other projects are not loaded and `bank search` does not index them (it covers `knowledge/` only); find them with `rg -i` over `$MEMORY_BANK/rules/`.

## Note format

Every `knowledge/` note has frontmatter:

| Field | Rule |
|---|---|
| `source` | required: file path (no line), url, commit, or `user <date> "<quote>"` |
| `created` | date |
| `summary` | one line; `context index` copies it into the INDEX |
| `invalid_at` | optional; date the note stopped being true |

A lesson (a note under `rules/`) uses the same fields, with:
- `source` is the witness for the lesson: a test or CI failure, a user correction written `user <date> "<quote>"`, a review comment; written as commit or `file:line`. A url never counts. An explicit user order in a session stands in when the witness is missing; membership is decided by the four conditions in [ADR 0037](../../adr/0037-layer-membership-definitions.md), not by the source.
- No `paths:` frontmatter. `bank.mjs check` errors on a rule that has it. Every lesson loads at session start, so its text states when it applies.

A session log (`work/<project>/log/*.md`, stubs included) may carry frontmatter `closed: <ISO timestamp>`, set by `bank.mjs log-stub` at `SessionEnd` or `bank.mjs log-close <file>` (`/log final`).
`curate prep` takes a log whose mtime is within 5 seconds of `closed` without the 45-minute and 1-hour waits ([curator](curator.md)).

## Backlog item format
<a id="state-format"></a>

Every open item is a plain file `work/<project>/backlog/<id>.md` (id = title slug, `^[a-z0-9][a-z0-9-]*$`, ≤60 chars). Replaces `state.md` and `state/<branch>.md`. Target system and details: [backlog page](../../overview/11-backlog-orchestrate.html), [ADR 0034](../../adr/0034-backlog-replaces-state.md) and [ADR 0039](../../adr/0039-work-layer-derived-states.md).

```markdown
---
created: YYYY-MM-DD
kind: <kind>           # fix | feat | chore | decision
source: <path>         # optional, bank-relative source log/stub path
---
# <title>              # what, one line (old line 1)
Intent: <why + finish line, one line>
Parent: <id>           # optional, the item holding the level-1 plan
Todo:
- [ ] next action      # first = next
- [ ] X (blocked: Y)
- [ ] <check> when <event>
- [ ] <action> when <trigger>   # parked, last
## Notes              # optional, what the next session needs (written by /handoff)
```

An item may hold context as needed; a long plan can still live in a repo doc and `Plan:`/`Intent:` links it. `[x]` lines stay until the item moves to `done/`; listings hide them. The only section is `## Notes`; fold Next, Blockers, Open, Done, Parked and Brainstorm into Todo.
Todos added to an existing item end with `(src: <log file name>)`; the source log stays in place (curate never deletes it).
A log deleted by an older curate run is recovered via `git -C $MEMORY_BANK log -1 --format=%h -- <path>` to find deleting commit `h` and `git -C $MEMORY_BANK show <h>^:<path>`.

- States: derived from link, PR and worktree; definitions: `protocol/glossary.md` `Item status`; decision and transitions: [ADR 0039](../../adr/0039-work-layer-derived-states.md).
- Verbs: format and semantics in `protocol/backlog.md`; `drop` deletes item and link; `done` moves to `done/`.

## Session start

Context is about 5-6k tokens:
1. `rules/global/*` and `rules/<project>/*`, all loaded (no path scoping). Claude Code loads `rules/global/*` through the `~/.claude/rules/bank` symlink, so `context rules` prints only `rules/<project>/*`; `context rules --global` adds `rules/global/*` (opencode adapter). `bank check` warns when `rules/global` or `rules/<project>` bodies pass 10000 chars (counted separately, frontmatter not counted) and warns when rule bodies + index + skills pass 20000 (never fails).
2. INDEX, computed by `bank.mjs context index` from the `summary:` of notes in `knowledge/global/` and `knowledge/<project>/`; prints header `# INDEX: knowledge notes under <bank>/knowledge (search: node "<framework>/bin/bank.mjs" search <terms>; VI ok; on "# mode: fts-only" translate terms to English; fails or exits non-zero: rg -i <terms> "<bank>/knowledge")` when non-empty; notes with `invalid_at` are skipped. At most 120 lines, each at most 80 chars (the length cap is a prompt-injection defence). Over the cap: collapse to one line per folder or topic.
3. From `bank.mjs context works` (own hook and cap, no shed; heading `# Bank works: claimed item, open backlog and cleanup of this project`; order: claimed item, uncurated count, list, cleanup block; no project: prints nothing): the item claimed by the current branch (`work/<project>/backlog/<id>.claim`) printed as title, `Intent:`, open `- [ ]` todos and a pointer line to its `## Notes` (the Notes text is not printed; the agent reads the item file on demand), done `[x]` lines are not printed; then other open items one line each, sorted by (state rank, id), each line `- <id>[: <title>] [<kind>] [<state>[: <reason>]] [<flag>]... <owner> PR <n>` (`itemLine`, `bin/entity/backlog.mjs`; states and flags: [ADR 0039](../../adr/0039-work-layer-derived-states.md)); capped at a constant 30 items + a `…N more` line. Replaces state and "Other branch states".
   Then a `Cleanup` block, at most 10 lines (more become `…N more cleanup lines`): idle links whose item line the 30-item cap cut, worktrees of this repo without an item, worktrees of a done item, parents with all children done (`<id>: all children done`), open Todo lines of items done in the last 2 days. The main worktree and the current branch's are never listed.
4. Also from `context works`, a count line when uncurated logs exist: `N session logs not curated (oldest YYYY-MM-DD), M stubs → user can run /curate`. The agent never asks to run curate on its own.

`context` never fails: a problem becomes one printed line and exit 0. Only `check` exits non-zero (also `backlog`: usage errors and a missing bank exit 2).

## Who writes what

| Writer | May do |
|---|---|
| Any session | write its own short log (name in [protocol.md](../../../protocol/protocol.md)); add open items outside current scope via `bank.mjs backlog add`; before work on an item, `backlog claim <id>` from inside its worktree (main checkout refused); edit the Todo of the item it claimed; PR merged or user approves: `backlog done <id> --evidence <path>` when sync cannot see the merge; `/handoff` rewrites the claimed item's Todo and `## Notes`; write `knowledge/` notes with a mandatory `source`; add or replace pointers in `knowledge/<project>/overview.md` (logged `(bank: ...)`; a replace also logs `CORRECTS`); edit any bank file (`rules/` included), invalidate (`invalid_at`) a note or `rm` a rule or work file only on explicit user order, logged `(bank: <path>)`; never run git in the bank (the SessionEnd hook and /curate snapshot it via `bank sync`) |
| User | answer y/n on every rule and skill change; order session edits to any bank file |
| [Curator](curator.md) extractor (subagent) | writes only `$MEMORY_BANK/.cache/curate/<run>/batch-<k>.json`; nothing in the bank |
| Curator knowledge writer (subagent) | writes one `knowledge/<project\|global>/<slug>.md` per slug (new, update, or `invalid_at`), then reports; never deletes; sessions invalidate only on explicit user order |
| Curator script (`bin/cmd/curate.mjs`) | sole writer of backlog Todo lines, of `curated: <run-id> <hash12>` on processed logs and `curated: <run-id>` on stubs, and of the `curate:` commit message body per project run (summary, `<log> -> <outcomes>`, rule and skill decisions, `run: <id>`), handed to `bank sync --msg`; the commit can also carry notes other sessions wrote; never deletes logs or stubs; no `logs: drop no-log` commit |
| Drafter (rules and skills) (subagent) | drafts rules and skills changes and re-checks user-ordered `rules/` edits named in logs (outcome `kept` or an `EDIT` draft); writes nothing |
| Curator orchestrator (main session) | sequences the run; writes approved `rules/` and `skills/` changes on `y`; never edits `knowledge/`, backlog or logs |
| `bank.mjs sync` (SessionEnd hook after `log-stub`, detached via `--bg`; end of /curate; the user) | the only git writer: `git add -A` over the whole bank (a file with a possible secret is held back and named), one commit with `--msg` content or `bank: <project> <date>`, fetch, rebase `--autostash`, push; exits 0 on any runtime failure (one stderr line), the next sync retries; opencode has no session end and does not sync |
| `bank.mjs context index` | the only source of INDEX lines, length-capped |
| `bank.mjs log-stub` (session-end, pre-compact and sweep) | a stub `<YYYY-MM-DD>-<HHMM>-stub-<id>.md` for every session with user text (also one that wrote a log), rewritten on every run and kept: `started:`/`closed:`, session id, transcript path, `branch:`, `item:`, user turns, `files modified:`/`files read:`, denials, bank writes, and a `signals:` section when `SessionEnd` sees at least one tool error; no assistant text; no LLM |
| `bank.mjs log-sweep` (SessionStart hook, opencode setup, pi `session_start`; detached) | replays idle sessions whose end hook never ran through the `log-stub` writer, so each gets a stub with `closed:` at its last record; no LLM |
| Framework (`protocol.md`) | owns the bank protocol; changes via framework PR (curator outcome `framework:`), never in bank `rules/` |

| Type | Path | Create | Read | Change | Delete |
|---|---|---|---|---|---|
| Knowledge note | `knowledge/<project\|global>/<slug>.md` | session / /curate | session / /curate | explicit user order / /curate | explicit user order / /curate (`invalid_at`) |
| Overview | `knowledge/<project>/overview.md` | session / /overview | session / /curate (for the repo path) | session (add or replace pointers) / /overview / explicit user order | explicit user order / /curate (`invalid_at`) |
| Log | `work/<project>/log/<date>-<hhmm>-<slug>.md` | session | /curate / `recent` | session (own, in place); /curate marks `curated: <run-id> <hash12>` (archived later) | never (kept after /curate) |
| Stub | `work/<project>/log/<date>-<hhmm>-stub-<id>.md` | log-stub hook | /curate / `recent` | log-stub hook; /curate marks `curated: <run-id>` (archived later) | never (kept after /curate) |
| Backlog item | `work/<project>/backlog/<id>.md` | session (`backlog add`) | session / /curate | session (`backlog claim` / Todo) | sync / session (`backlog done --evidence` / `drop`) |
| Rules | `rules/<project\|global>/<slug>.md` | explicit user order (logged) / /curate | session / /curate | explicit user order (logged) / /curate | explicit user order (logged) / /curate (`rm`) |
| Work doc | `work/<project>/docs/<date>-<slug>-<type>.md` | session | session | session | session |

Formats and per-type rules live in the reference files under [`protocol/`](../../../protocol/) (`log.md`, `backlog.md`, `handoff.md`, `knowledge.md`), loaded on demand via `${BANK_REF}`.

The curator never reads the CLI transcript; for a session without a log it reads only the stub's signals, and `curate prep` lists a stub without signals as noise, not as a unit; nothing deletes it.

## Project docs

Where a project's ADRs and specs live is per project or company. WORK is always in the bank.

- In the project repo: search its `docs/` with `rg`; nothing is copied.
- Plans always go here; when the repo does not hold the other docs (e.g. it forbids docs): types per the glossary Work doc entry go in `work/<project>/docs/<date>-<slug>-<type>.md` (free form, not in INDEX, not searched as knowledge; `rg` searches it alongside repo `docs/`); only settled facts or decisions become short notes in `knowledge/<project>/` pointing at the work doc.
- In Confluence or Jira: the URLs go in the overview `## Docs` section.

Every project has `knowledge/<project>/overview.md` (folder = bank project name): `summary` says what the project does; body lists aliases, repo path, where its docs live (one of the above), entry points. A session that finds none writes it from the repo (`source: <repo>/README.md`). It is a living note: changed by the user (`/overview` or explicit order) and by sessions (pointers only); /curate reads it for the repo path and never writes it; shape defined in [protocol/knowledge.md](../../../protocol/knowledge.md); invalidated only when the project is gone or renamed. Cross-project lookup is by rule ([protocol.md](../../../protocol/protocol.md)), not INDEX: a named project → `bank search <name>` (protocol Read); an unnamed system → `rg -m1 '^summary:' knowledge/*/overview.md`.

## Retrieval

`bank search` over `knowledge/` (`rg` over the project repo's `docs/` and bank `work/<project>/docs/`, and as fallback); when there are many hits a summarizing subagent reads them and returns the answer with sources. Notes are English: the agent translates query terms to English when search reports `# mode: fts-only` (the INDEX header says so).

`bank search` (`bin/feature/search.mjs`) ranks notes by an FTS5 (BM25) index and ollama embeddings (cosine), merged by reciprocal rank fusion, in one rebuildable SQLite file at `$MEMORY_BANK/.cache/bank.db` (self-gitignored; [ADR 0036](../../adr/0036-ollama-embeddings.md)).
`--fts-only` and `--sem-only` pick one ranker; with ollama down it falls back to FTS and prints `# mode: fts-only`; `search --index` rebuilds the full index.

## Lesson lifecycle

1. A real failure is logged in WORK.
2. The curator asks y/n in-session for `rules/<project>/<slug>.md`; it rejects a candidate without external `source`. On `y` it writes the file directly.
3. When the curator judges a lesson project-independent, it asks y/n to promote it; on `y` it writes it into `rules/global/`. There is no minimum project count.
4. Recurrence: a new failure matching an existing lesson pushes that lesson toward a mechanical check.

RULES over budget, in this order: (1) turn the lesson into a mechanical check (lint, test, hook) and remove it; (2) merge lessons; (3) demote to `knowledge/`. Every step needs approval; never auto-delete.

## Components

| File | Holds |
|---|---|
| [`../../overview/memory.html`](../../overview/memory.html) | layered visual overview (anyone, user, contributor): memory vs session, lifecycle, mechanisms |
| [`../../overview/session-start.html`](../../overview/session-start.html) | visual guide: session start context, rules, and index |
| [`curator.md`](curator.md) | the manual `/curate` run and approval flow |
| [`adapters.md`](adapters.md) | the script and per-CLI wiring |
| [`eval.md`](eval.md) | the 33-question eval and budget tuning |

## Migration

- ADRs 0001-0031 are not migrated: they are history, superseded by ADR 0033.
- Migration done 2026-10-17: 5 `.memory/` lessons + 3 auto-memory files went through the [curator](curator.md#approval) y/n flow. An approved migrated lesson may use the approval as its source: `user <date> "<quote>"`. Then auto-memory is turned off ([adapters](adapters.md#claude-code)).
