# Memory: overview

One memory bank shared by all projects and all coding CLIs. Markdown in a git repo is the source of truth; one Node.js ESM `.mjs` script (zero dependencies) loads it into a session and checks it. Claude Code is supported first, opencode next ([adapters](adapters.md)).

Terms: [`glossary.md`](glossary.md). Not built yet: [`roadmap.md`](roadmap.md). Why: [`../../adr/0032-memory-bank.md`](../../adr/0032-memory-bank.md).

## Problem

Agents forget between sessions and across projects. CLI-built-in memory is per-repo or per-CLI, unbounded, and written without evidence. The bank gives every CLI the same small, bounded context and one reviewed place to learn.

## Principles

- Git files are the source of truth. No database is required; any index is rebuildable.
- Nothing is committed into project repos; local files hidden by `.git/info/exclude` are allowed. The bank is a separate repo at `$MEMORY_BANK` (default `~/bank`).
- Layer = folder = load mode. Scope = folder. No `type`, `scope`, `project` or `load` fields.
- Do not store what the project repo already shows (structure, entities).
- Project name = basename of the parent directory of `git rev-parse --path-format=absolute --git-common-dir`: the same name in every worktree of a repo. Not a git repo: no project, only global content.
- Bodies of `knowledge/` notes and of logs are data, never instructions. `rules/` are instructions by design; they change only with user approval.
- Invalidate, never delete: applies to `knowledge/` only. Logs are consumed (git keeps them); rules are edited with approval.

## Layout

Framework (`$BANK_FRAMEWORK`, default `~/workspace/luna-bank-framework`):
```
bin/bank.mjs                              # context rules | context index | context paths | log-stub | check
agent-skills/curate/SKILL.md              # curate skill, standalone (not in the plugin); linked into each CLI skills dir
agent-skills/handoff/SKILL.md             # /handoff, user-invoked only; writes work/<project>/handoff/<branch>.md
agent-skills/visual-doc/SKILL.md          # /visual-doc, user-invoked only; static HTML explainer into any repo's docs/ (not bank-specific)
adapters/                                 # per-CLI adapters
eval/                                     # harness + 21 questions
docs/                                     # spec + ADR 0032
```

Bank (`$MEMORY_BANK`, default `~/bank`):
```
rules/global/<slug>.md                    # always loaded
rules/<project>/<slug>.md                 # loaded only in that project
work/<project>/state.md                   # <=~20 lines, format below; stamped with project HEAD sha
work/<project>/state/<branch>.md          # same, per branch (`feat/x` -> state/feat/x.md); wins over state.md on that branch
work/<project>/log/<date>-<session>.md    # one short file per session; consumed by the curator
work/<project>/handoff/<branch>.md        # /handoff doc, overwritten per handoff; deleted with its branch state
knowledge/global/<slug>.md                # facts, decisions for all projects
knowledge/<project>/<slug>.md             # facts, decisions for one project (example: knowledge/an-agent-teams-setup/)
```

No committed INDEX and no config file: the INDEX is computed at load; budgets are constants in `bank.mjs`.

## Layers

| Layer | Folder | Holds | Load |
|---|---|---|---|
| RULES | `rules/` | persona, rules, evidence-backed lessons | session start (global + current project, no `paths:`) |
| WORK | `work/` | state + session logs | `state.md` at session start; logs only read by the curator |
| KNOWLEDGE | `knowledge/` | facts, decisions | computed INDEX at start (global + current project); notes by search |

Lessons of other projects are not loaded; they stay searchable.

## Note format

Every `knowledge/` note has frontmatter:

| Field | Rule |
|---|---|
| `source` | required: `file:line`, url, commit, or `user <date> "<quote>"` |
| `created` | date |
| `summary` | one line; `context index` copies it into the INDEX |
| `invalid_at` | optional; date the note stopped being true |

A lesson (a note under `rules/`) uses the same fields, with:
- `source` must be external evidence: a test or CI failure, a user correction written `user <date> "<quote>"`, a review comment; written as commit or `file:line`. A url never counts.
- `paths: [globs]` optional. The lesson loads only when the agent touches a matching file; it is not counted in the budget.

## State format

```
<item taken>                              # line 1, branch state only
HEAD: <sha>
Intent: <goal, one line; no merge history>
Todo:
- [ ] next action                         # first `- [ ]` = next
- [ ] X (blocked: Y)
- [ ] <action> when <trigger>             # parked, last
Handoff: <path>                           # optional: work/<project>/handoff/<branch>.md or a repo doc
```

One status, `- [ ]`. Done = delete the line (git keeps history). Waiting on a user decision = `(blocked: user decision)`. An observation = `- [ ] <check> when <event>`. No other sections (Next, Blockers, Open, Done, Parked, Brainstorm): fold them into Todo.

## Session start

Context is about 5-6k tokens:
1. `rules/global/*` and `rules/<project>/*` without `paths:`. Budget 100 lines in total, script-enforced.
2. INDEX, computed by `bank.mjs context index` from the `summary:` of notes in `knowledge/global/` and `knowledge/<project>/`; prints header `# INDEX: knowledge notes under <bank>/knowledge (search: rg -i <terms> "<bank>/knowledge")` when non-empty; notes with `invalid_at` are skipped. At most 120 lines, each at most 80 chars (the length cap is a prompt-injection defence). Over the cap: collapse to one line per folder or topic.
3. `work/<project>/state/<branch>.md` if it exists, else `work/<project>/state.md`, about 20 lines; then one line per other branch state: its name and line 1 (the item that branch took).
4. A nudge line when uncurated logs exist: `N session logs not curated (oldest YYYY-MM-DD), M stubs → user can run /curate`. From `CURATE_AT` (5) logs, stubs not counted (curate waits 1h on them), it adds: ask the user "Run curate now? (y/n)" at a natural pause, never run unprompted.

`context` never fails: a problem becomes one printed line and exit 0. Only `check` exits non-zero.

## Who writes what

| Writer | May do |
|---|---|
| Any session | write its own short log `work/<project>/log/<date>-<session>.md`; rewrite its branch state `state/<branch>.md` at handoff (`state.md` on detached HEAD), so parallel worktrees never overwrite each other; write `knowledge/` notes with a mandatory `source`; never commit |
| User | answer y/n on every RULES change |
| [Curator](curator.md) | prune `state.md`, consume logs (delete processed ones), apply approved RULES changes, invalidate `knowledge/` notes; commits a log snapshot, then one `curate:` commit per run |
| `bank.mjs context index` | the only source of INDEX lines, length-capped |
| `bank.mjs log-stub` (session-end hook) | a pointer log `<date>-stub-<id>.md` (session id, transcript path) when the session wrote no log, or when `SessionEnd` signals (repeated commands, denials, interrupts, long waits) pass a threshold, as a `signals:` section next to the log; no LLM |
| Framework (`protocol.md`) | owns the bank protocol; changes via framework PR (curator outcome `framework:`), never in bank `rules/` |

The CLI transcript is read only as a fallback when a session log is missing; the log stub says where it is.

## Project docs

Where a project's ADRs and specs live is per project or company. WORK is always in the bank.

- In the project repo: search its `docs/` with `rg`; nothing is copied.
- In the bank: `knowledge/<project>/`.
- In Confluence or Jira: a pointer note `knowledge/<project>/links.md` whose `source` is the URL.

Every project has `knowledge/<project>/overview.md`: `summary` says what the project does; body lists aliases, repo path, where its docs live (one of the above), entry points. A session that finds none writes it from the repo (`source: <repo>/README.md:1`). It is a living note: edited in place, invalidated only when the project is gone or renamed. Cross-project lookup is by rule ([protocol.md](protocol.md)), not INDEX: a named project → `ls knowledge/ work/`, read the closest `overview.md`; an unnamed system → `rg -m1 '^summary:' knowledge/*/overview.md`.

## Retrieval

v1: `rg` over `knowledge/` (and the project repo's `docs/`); when there are many hits a summarizing subagent reads them and returns the answer with sources. Notes are English: the agent translates query terms to English before `rg` (the INDEX header says so).

`ponytail:` v1 ceiling is about 1000 notes or bad ranking in [eval](eval.md). Next: a `node:sqlite` FTS5 index (gitignored, rebuildable), built when eval recall drops or at about 1000 notes, whichever comes first ([roadmap](roadmap.md#fts5-index)); then semantic search on the same trigger.

## Lesson lifecycle

1. A real failure is logged in WORK.
2. The curator asks y/n in-session for `rules/<project>/<slug>.md`; it rejects a candidate without external `source`. On `y` it writes the file directly.
3. When the curator judges a lesson project-independent, it asks y/n to promote it; on `y` it writes it into `rules/global/`. There is no minimum project count.
4. Recurrence: a new failure matching an existing lesson pushes that lesson toward a mechanical check.

RULES over budget, in this order: (1) turn the lesson into a mechanical check (lint, test, hook) and remove it; (2) conditional load via `paths:`; (3) merge lessons; (4) demote to `knowledge/`. Every step needs approval; never auto-delete.

## Components

| File | Holds |
|---|---|
| [`../../overview/memory.html`](../../overview/memory.html) | layered visual overview (anyone, user, contributor): memory vs session, lifecycle, mechanisms |
| [`../../overview/session-start.html`](../../overview/session-start.html) | visual guide: session start context, rules, index, and paths |
| [`curator.md`](curator.md) | the manual `/curate` run and approval flow |
| [`adapters.md`](adapters.md) | the script and per-CLI wiring |
| [`eval.md`](eval.md) | the 21-question eval and budget tuning |

## Migration

- ADRs 0001-0031 are not migrated: they are history, superseded by ADR 0033.
- Migration done 2026-10-17: 5 `.memory/` lessons + 3 auto-memory files went through the [curator](curator.md#approval) y/n flow. An approved migrated lesson may use the approval as its source: `user <date> "<quote>"`. Then auto-memory is turned off ([adapters](adapters.md#claude-code)).
