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
- `knowledge/<project>/overview.md`, one per project. `summary` says what the project does. Written from the repo (README, layout) with `source: <repo>/README.md`.
- The body has these sections:
  - **aliases**: every name the entity is known by (repo, GitHub `org/repo`, local checkout, workspace name, dataset prefix) - what `bank search` matches.
  - **repo path**: where the code lives: GitHub repo + local checkout path.
  - **docs link**: where its docs live: repo `docs/`, `work/<project>/docs/`, or a Confluence/Jira link.
  - **entry points**: the file that decides a value or the place to open first (deploy workflow, config, macro).
  - **Related**: cross-project pointers this project depends on, entity names + repo/path.
