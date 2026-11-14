# Knowledge note format

## Note format

File `knowledge/<scope>/<slug>.md`, scope per the glossary's Scope entry; one durable fact per note; it passes the knowledge test.

```
---
source: <file path, no line | url | commit | cmd <command>, <YYYY-MM-DD> | user <YYYY-MM-DD> "<quote>">
created: YYYY-MM-DD
summary: <one line, at most 80 chars; the INDEX shows it>
invalid_at: YYYY-MM-DD          # only once the note is no longer true
---
<the fact, short>
```

- `source` = where the fact was verified: prefer file path or commit (anyone can re-check them) over url; `cmd <command>, <date>` is a probe anyone can rerun, weaker than a file or commit when the output can change; `user <date> "<quote>"` is the weakest (cannot be re-checked).
- Invalidate: add `invalid_at: <today>`, keep the file and its body. The note leaves the INDEX and search.
- Refs in a note body name the file and a heading or term, never a line number (`bank check` warns).

## The knowledge test

A fact becomes a note iff all four hold:

1. **External and stable.** Truth changes only by events outside our own activity — the external world or the user — and slowly enough to outlive the tasks that need it; no claim whose truth is a function of our current date, branch, data volume or code. Version pinning declares the boundary; snapshots are log material.
2. **Re-checkable.** The note carries a `source:` any session can re-check — against the world or with the user — when an occasion arises.
3. **Atomic declarative fact.** One fact per note; it states what is true (a procedure is a skill; resident behaviour is a rule).
4. **Not cheaply recoverable.** Not found in the current repo with one search or one targeted blame; pointers are exempt.

Cheap first check: still true next month. Dated past events ("on D, X scored Y") of external systems are fixed facts and pass; test suite runs or evals of our own code and present-tense "X passing" are state snapshots → log.

## Where behaviour facts live

Home = colocated with the actor that can make the fact false: repo docs for repos we document, code comments for line-level quirks, `knowledge/<B>/` or global for other people's systems, knowledge notes for user preferences. A user-declared docless repo gets a commit-pinned bank note — pinning turns it into a dated claim ("at commit X, module Y does Z"). Two-actor facts: prefer the home this session can write to now. A preference that must change every action unprompted (e.g. reply language) is resident — CLAUDE.md or a rule; the rest are knowledge notes.

## Overview note

Path `knowledge/<project>/overview.md`, one per project; the remote `org/repo` goes only in Aliases; no local checkout -> folder = repo name, stated in Aliases. Creating a missing overview: README and repo structure are enough.

Template (headings verbatim; drop any heading with no content, never write `none`):

```
---
summary: <what the project does, one line, <=80 chars>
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

- **Purpose**: <=~10 sentences, in order, absent point omitted: what it does and for whom; place in the system (inputs from, outputs to, exact entity names); boundaries (what it owns vs does not though often confused, pointing to Related); 3-6 key terms; status (live, legacy, replaced by). No internals, numbers, history, task state.
- **Aliases**: every name the entity is known by (bank project name, remote `org/repo`, local checkout name, workspace name, dataset prefix).
- **Repo path**: remote (host + `org/repo`, host stated for GHE) and local checkout path(s).
- **Docs**: where its docs live: repo `docs/`, bank `work/<p>/docs/`, Confluence/Jira URL.
- **Entry points**: one line per "problem or task -> file to open"; repo with `docs/map.md`: one line `-> docs/map.md`; an object family is one pattern line (`table <dataset>.<t> -> models/<dataset>/<t>.sql`), not one line per object.
- **Related**: cross-project pointers (bank project name + repo/path + relation), written in both projects' overviews.

Rules:
- Legacy `Label:` line (`Aliases:`, `Repo:`, `Entry points:`) counts as that section: add under it, never add a duplicate heading beside it.
- `source` lists the files read when the overview is created or rewritten by `/overview`; a pointer edit leaves `source` unchanged.
- Never index the project's other notes in the overview (`bank search` finds them).
- Session pointer edit (add or replace a verified-wrong pointer):
  Put the line under its section (create the heading if absent, leave the rest of a legacy overview as is).
  On replace, also fix every line in that overview naming the old value (Purpose included).
  When the other project has no overview and its checkout exists, create it from README (folder = its bank project name).
