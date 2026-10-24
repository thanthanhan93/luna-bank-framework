# Knowledge note format

File `knowledge/<project|global>/<slug>.md`, one fact or topic per note; `global` when it holds across projects.

```
---
source: <file path, no line | url | commit | user <YYYY-MM-DD> "<quote>">
created: YYYY-MM-DD
summary: <one line, at most 80 chars; the session-start INDEX shows it>
invalid_at: YYYY-MM-DD          # only once the note is no longer true
---
<the fact, short>
```

- Invalidate (on explicit user order): add `invalid_at: <today>`, keep the file and its body. The note leaves the INDEX and search.

## Overview note
- `knowledge/<project>/overview.md`, one per project.
- `summary` says what the project does; the body lists aliases, repo path, where its docs live (repo `docs/`, `work/<project>/docs/`, or a Confluence/Jira link), entry points.
- Written from the repo (README, layout) with `source: <repo>/README.md`.
