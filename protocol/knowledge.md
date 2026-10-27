# Knowledge note format

File `knowledge/<scope>/<slug>.md`, scope per the protocol's Scope line; one durable fact or topic per note (Knowledge belongs-test in the protocol).

```
---
source: <file path, no line | url | commit | user <YYYY-MM-DD> "<quote>">
created: YYYY-MM-DD
summary: <one line, at most 80 chars; the session-start INDEX shows it>
invalid_at: YYYY-MM-DD          # only once the note is no longer true
---
<the fact, short>
```

- `source` = where the fact was verified: prefer file path or commit (anyone can re-check them) over url; `user <date> "<quote>"` is the weakest (cannot be re-checked).
- Invalidate (explicit user order, or /curate): add `invalid_at: <today>`, keep the file and its body. The note leaves the INDEX and search.
- Refs in a note body name the file and a heading or term, never a line number (`bank check` warns).

## Overview note

Path `knowledge/<project>/overview.md`, one per project; `<project>` = bank project name (checkout folder); the remote `org/repo` goes only in Aliases; no local checkout -> folder = repo name, stated in Aliases. Creating a missing overview: README and repo structure are enough.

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
- **Related**: cross-project pointers (bank project name + repo/path + relation).

Rules:
- Legacy `Label:` line (`Aliases:`, `Repo:`, `Entry points:`) counts as that section: add under it, never add a duplicate heading beside it.
- `source` lists the files read when the overview is created or rewritten by `/overview`; a pointer edit leaves `source` unchanged.
- Never index the project's other notes in the overview (`bank search` finds them).
- Non-project entity (table, dataset, DAG): pointer in its owner project's overview (dataset prefix in Aliases, table/DAG family pattern in Entry points); owner unknown -> normal note in `knowledge/<current project>/` with exact entity names.
- Pointer: one line saying where to open something or what it is called, in the section of its kind (Aliases, Repo path, Docs, Entry points, Related).
- Explaining fact (how/why, a number, how to do a non-obvious thing, undocumented behaviour, history) is never a pointer: it goes in a separate note `knowledge/<p>/<slug>.md`.
- Project boundaries (what it owns, what it does not) stay in Purpose, which only `/overview` writes.
- Session pointer edit (add or replace a verified-wrong pointer):
  Put the line under its section (create the heading if absent, leave the rest of a legacy overview as is).
  On replace, also fix every line in that overview naming the old value (Purpose included).
  Log `CORRECTS <path>: <old> -> <new> (<evidence>)` in `Facts:`.
  Any edit ends `Done:` with `(bank: <path>)`.
  Write `Related` in both projects.
  When the other project has no overview and its checkout exists, create it from README (folder = its bank project name).
