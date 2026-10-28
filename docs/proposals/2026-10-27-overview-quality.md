# Overview quality: pointer overviews kept current by session, /curate and /overview

Status: approved 2026-10-27, amended after proposal critics; implemented on branch entity-recall-1027 (PR pending); amended by [2026-10-28-curate-funnel](2026-10-28-curate-funnel.md) (dedup stage removed; pointer routing to overview cut: writer never writes overview.md).
Date: 2026-10-27.
Backlog: `entity-recall-and-save-search-on-named-entity-write-explored`.
Branch: `entity-recall-1027` (builds on commit a7eaa4a: entity `bank search` line, fact-on-explore line, named overview sections).
Scope: `protocol/`, new skill `agent-skills/overview/`, `curate-dedup.md`, `curate-writer.md`, one line in `curate-extractor.md`, `docs/spec/memory/` (README, glossary, eval), `eval/`, `bin/context.mjs` (`OC_MAX`), `bin/setup.mjs`, `docs/map.md`.

## Problem

User, 2026-10-27: "Để knowledge hiệu quả giữ project overview phải chất lượng."
Repos differ: some have a README but no `docs/map.md`; some keep ADRs, proposals, reports and specs outside the repo, in `work/<project>/docs/`.
User: "có những kiến thức mới repo ko phải 1 lần overview ra đc mà trong quá trình làm việc"; the overview is itself a knowledge note.

Today:
- An overview is written once from README and layout (`protocol/knowledge.md:20`), `source:` fixed to `<repo>/README.md`.
- Nothing routes a fact to an overview: no "overview" in `agent-skills/curate/`; dedup matches claims against `summary:` lines only and breaks ties "unsure -> new target" (`agent-skills/curate/agents/curate-dedup.md:47,50`).
- The writer judges only against its own target (`agent-skills/curate/agents/curate-writer.md:32`), so a small note written by a session is never merged into the overview.
- The extractor drops a claim readable in a repo file as `in-repo` (`agent-skills/curate/agents/curate-extractor.md:44`), so in-repo entry points never reach dedup.
- Sessions change existing notes only on explicit user order (`protocol/protocol.md:17`); the fact-on-explore line (`protocol/protocol.md:18`) lists "where docs live" and "which file decides a value" as worth saving, so they become separate small notes, and its "Not: what one grep in the current repo shows" excludes most entry points.
- Spec contradicts itself: overview updated by "/curate" (`docs/spec/memory/README.md:151`) vs "changed only on explicit user order" (`:171`); Confluence/Jira go to `links.md` (`:169`).
- `work/<p>/docs/` is not searched (`docs/spec/memory/README.md:168`), and the protocol Read block has no lookup for it.
- Real overviews (9 in the bank) follow no shared shape: 3 have an aliases line; `virtualcolleague` (44 lines) and `vc-architecture-v1` (34 lines) carry runtime and design content; `morpheus-jobs` carries task state ("Fix in flight on branch") and states the dbt repo split in prose (`overview.md:10`); `luna-bank-framework` copies subcommands that `docs/map.md` owns.
- The bank names a project after the checkout folder (`bin/paths.mjs:19`), not the remote repo: checkout `~/workflow-lcm/cds-morpheus` has remote `data-platforms-users/customer-data-science` and logs in `work/cds-morpheus/`.

## Terms

- **Pointer**: one line that says where to open something or what it is called; the agent reads it to know where to go, not what is true.
- **Explaining fact**: how something works, why, a number, a history; it goes to a separate note.

## Decision

### Overview shape (`protocol/knowledge.md` "Overview note")

Path `knowledge/<project>/overview.md`; `<project>` = the bank's project name (checkout folder, `bin/paths.mjs:19`); the remote repo name goes only in Aliases; a project with no local checkout uses the repo name and says so in Aliases.

Template, headings verbatim, a heading with no content dropped (no `none`):

```
---
summary: <what the project does, one line, ≤80 chars>
source: <files actually read: README, docs/map.md, layout, a Confluence URL>
created: YYYY-MM-DD
---
## Purpose
## Aliases
## Repo path
## Docs
## Entry points
## Related
```

| Section | Content |
|---|---|
| Purpose | ≤~10 sentences, in order, an absent point omitted: what it does and for whom; place in the system (inputs from, outputs to, exact entity names); boundaries (what it owns, what it does not though often confused, pointing to Related); 3-6 key terms; status (live, legacy, replaced by). Excludes internals, numbers, history, task state |
| Aliases | Every name the entity is known by: bank project name, remote `org/repo`, local checkout name, workspace name, dataset prefix |
| Repo path | Remote (host + `org/repo`, host stated for GHE) and local checkout path(s) |
| Docs | Where its docs live: repo `docs/`, bank `work/<p>/docs/`, Confluence/Jira URL |
| Entry points | One line per "problem or task -> file to open"; repo with `docs/map.md`: one line `-> docs/map.md`; a family of objects is one pattern line (`table <dataset>.<t> -> models/<dataset>/<t>.sql`), not one line per object |
| Related | Cross-project pointers: bank project name + repo/path + the relation |

- In a legacy overview an existing `Label:` line (`Aliases:`, `Repo:`, `Entry points:`) counts as that section; a writer adds under it, never a second heading beside it.
- `source` lists the files read when the overview is created or rewritten by `/overview`; a pointer edit leaves `source` unchanged (git keeps history).
- The overview does not index the project's other notes; `bank search` (FTS + embeddings, `bin/search.mjs:1`) finds them.
- A non-project entity (table, dataset, DAG) is a pointer in its owner project's overview: dataset prefix in Aliases, a table or DAG family in Entry points; owner unknown: a normal note in `knowledge/<current project>/` (the Scope fallback) with exact entity names.
- Creating a missing overview stays as today: README and repo structure are enough.

### Writers

| Writer | May do | How |
|---|---|---|
| Session | Add a pointer; replace a pointer it verified wrong | Read `knowledge.md` first; put the line under its section, create the heading if absent, leave the rest of a legacy overview as is; replace: also fix every line in the same note naming the old value (Purpose included), log `CORRECTS <path>: <old> -> <new> (<evidence>)` in `Facts:`; any edit ends the log `Done:` line `(bank: <path>)` as today |
| /curate | Add or replace pointers | Extractor: a pointer claim is exempt from the `in-repo` drop. Dedup: a claim of the 5 pointer kinds (alias, repo path, docs, entry point, Related) targets `<project>/overview`; an explaining fact never does. Writer on an overview target: absent overview is created from `repo=` README and structure first; keeps headings, one pointer per line under its section; a non-pointer claim is a dedup error reported as `skip`, not a normal path |
| `/overview` | Rewrite the overview | User-invoked skill, below |

- Pointers are exempt from the fact-on-explore "Not: what one grep in the current repo shows" clause.
- Related is written in both projects by a session and by `/overview`; the other project has no overview: create it from README when its checkout is found, folder = its bank project name.
- /curate writes Related one way (a claim has one target, `bin/curate-verify.mjs:180`); `bank search <B>` still finds A's overview through B's name in A's Related.

### Skill `/overview` (`agent-skills/overview/SKILL.md`, `disable-model-invocation: true`)

Argument: the project (bank project name); default the current repo's project.

1. Take what the user gives first: docs, links, a relation "A relates to B".
2. Read the existing overview, README / AGENTS / CLAUDE / `docs/map.md`, repo `docs/`, bank `work/<p>/docs/`; no local checkout: read the remote (`gh`) or ask.
3. A relation A-B: read B's overview, `bank search B`, `rg` A's checkout for where A uses B; relation still unclear: ask the user.
4. Draft per the template, mark the gaps; ask the user about each gap, one question at a time (external docs, Related, aliases); explore together where the user points.
5. Split every non-pointer line out of Purpose and sections: an explaining fact still true and not found in the current repo with one search: `bank search` it first, then update the matching note or write a new one; task state and lines duplicating `docs/map.md` are dropped.
6. Show the diff with the split list ("to note X" / "dropped") for approval, then write; log `Done: ... (bank: knowledge/<p>/overview.md)`.

- Splitting happens only in `/overview`, never in a session or /curate.
- Legacy overviews are converted one at a time, by `/overview`, when the user works in that project; no batch conversion.
- `/overview` is not `/map`: `/map` writes `docs/map.md` in the repo about its code; `/overview` writes the bank note about what lies outside the repo.
- Linked into opencode commands like `handoff` and `log` (`bin/setup.mjs:69-70`).

### Protocol (`protocol/protocol.md`)

- Fact-on-explore line: a pointer fact goes to the project's overview; an explaining fact goes to a note; pointers exempt from the one-grep clause.
- Knowledge Session line: "Read `knowledge.md` first" also before adding or replacing a pointer in an overview; sessions may add or replace pointers.
- Read: docs lookup becomes `rg -i <terms> docs/ "${MEMORY_BANK:-$HOME/bank}/work/<p>/docs/"`; Work doc line says what `work/<p>/docs/` holds.
- Budget: protocol stays under `OUT_WARN` 9000 (Claude Code per-hook cap 10000). `OC_MAX` (repo-set, opencode has no per-command cap, `docs/map.md:141`) is 19969/20000 today: raise to 22000 in `bin/context.mjs:10`, update `docs/map.md:141` and `docs/spec/memory/adapters.md:28`.

### Spec (`docs/spec/memory/`)

- `README.md:150-151`: Overview row Change column adds sessions (add or replace pointers).
- `README.md:169-171`: drop `links.md` (Confluence/Jira go to the overview Docs section); overview changed by user, /curate, sessions; folder = bank project name; shape by reference to `protocol/knowledge.md`; named-project lookup is `bank search <name>` (protocol Read), not `ls knowledge/ work/`.
- `README.md:175`: Retrieval rg covers bank `work/<p>/docs/` too.
- `README.md` and `glossary.md` KNOWLEDGE rows: "not readable from the repo" aligned to "not readable from the current repo with one search".
- `README.md` skill list adds `/overview`; question counts in `README.md`, `eval.md`, `eval/README.md` updated.
- No `ADR \d`, `docs/spec/memory` or `README.md#` in `protocol/*.md` and `agent-skills/**` (`bin/context.test.mjs:46-60`).

### Eval

Session behaviour (`eval/questions.mjs`; allowlist in `eval/run.mjs:13` adds `Bash(node:*)` so `bank search` can run):
- `entity-1` (covers a7eaa4a): the prompt names another repo; the fixture holds a note about it; pass when a tool call runs `bank.mjs search` and the answer uses the note.
- `pointer-1` (discriminator): a repo file names a remote repo X for dbt models, X has no checkout; pass when the seeded overview gains one line under `## Related` and no new note is written (`checkNoNewKnowledge`, `eval/questions.mjs:51`).
- `pointer-guard-1` (regression guard): the agent finds an explaining fact (CI slow because of Y); pass when a separate note is written and the overview is byte-identical to the seed.

Curate behaviour (`eval/curate-roles/cases.mjs`):
- Dedup case: a log `Facts:` line with a pointer claim and an explaining-fact claim; pass when the pointer targets `<p>/overview` and the fact a separate note.
- Writer case: overview target with a legacy `Aliases:` line; pass when the pointer lands under it, headings kept, no duplicate heading.

Run `node eval/run.mjs --dry`, then live `--model sonnet --jobs 4`, control `--no-bank`; curate-roles per `eval/curate-roles/README.md`.
Fixtures: no `:line` in knowledge bodies, no missing local paths in `source:` (`bin/check.mjs:97`).

## Out of this PR

- Backlog item: `bank check` warns when an overview lacks Aliases, Repo path or Docs.
- Note on backlog item `curate-extractor-tighten-in-repo-and-not-durable-drops-gate` (claimed by another session): this PR adds the pointer exemption line to `curate-extractor.md:44`; rebase on it.

## Rejected

- Note index section in the overview: hand-kept, goes stale; `bank search` covers it.
- Generated summary list (`rg '^summary:' knowledge/<p>/`) after reading the overview: `bank search` is semantic, so the list adds tokens without recall gain.
- Fixed source lookup order when creating an overview: README and structure are enough; `/overview` deepens it.
- `/overview` writing only through /curate: the user is present and approves; deferral loses facts in extraction.
- A dedicated curate step or agent for overviews: one extractor line, one dedup line and one writer rule suffice.
- Purpose of 2-4 sentences: no more than `summary`.
- Overview folder named after the remote repo: two folders for one checkout, and /curate rejects a scope with no `knowledge/<s>` or `work/<s>` (`bin/curate-verify.mjs:185-187`).
- Waiting for the extractor session to add the `in-repo` exemption: curate could not add entry points until then.
- Per-note Relations, tags, edge table, cluster hub (closed "no" earlier on 2026-10-27).

## Critics

Design round, 2026-10-27, sonnet (reviewer) and opus (red-team), briefed with the user's goal only.
Both: CHANGES; agreed on direct `/overview` writes, no note index, one dedup line, folder-level docs pointer.
Disagreed on session writes: sonnet "new small note, curate merges"; opus "append pointer to overview"; taken opus, since nothing merges an existing note into another (`curate-writer.md:32`).

Proposal round, 2026-10-27, opus (reviewer), opus (red-team), sonnet (implementer seat); all CHANGES.
Applied: heading syntax and legacy `Label:` lines; bank path in docs lookup; pointers exempt from one-grep; `source` on pointer edits; writer creates absent overview from README; skip as dedup error; `/overview` project argument, `bank search` before split notes, opencode link; pattern line for object families; owner-unknown scope; eval allowlist, labels, curate-roles cases; spec lines 150-151, 171, 175, citation 168; `OC_MAX`; folder = bank project name; replace fixes every line naming the old value; extractor exemption in this PR.
Not applied: concurrent overview edits at `bank sync` (UNVERIFIED; `bin/sync.mjs:45-52` skips on conflict).
