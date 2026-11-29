# Knowledge note format

## Note format

File `knowledge/<scope>/<slug>.md`, scope per the glossary's Scope entry; one subject (flow, entity or system) per note; each fact passes the knowledge test.

```
---
created: YYYY-MM-DD
summary: <glossary `summary:`>
invalid_at: YYYY-MM-DD          # only once the whole note is no longer true
---
- <fact, short> (source: <file path, no line | url | commit | cmd <command>, <YYYY-MM-DD> | user <YYYY-MM-DD> "<quote>">)
- <fact, short> (source: <...>; invalid_at: YYYY-MM-DD)   # once this fact is no longer true
```

- `source` per fact line = where that fact was verified: prefer file path or commit (anyone can re-check them) over url; `user <date> "<quote>"` is the weakest (cannot be re-checked). Legacy notes and `overview.md` carry `source:` in frontmatter.
- Invalidate: add `(invalid_at: <today>)` (or `; invalid_at: <today>` inside the source parens) to a stale fact line, or `invalid_at: <today>` in frontmatter when the whole note is no longer true; keep the file and its text; an invalidated fact or note counts as gone.
- Size & split: keep one coherent subject per note; when `bank check` warns that a note is too long or it spans distinct sub-subjects, split into sub-subject notes, never into loose single-fact notes.
- Cross-project subjects: place a cross-project flow in its primary caller/owner project and link from other projects' `overview.md` `## Related`; place a platform-wide subject with no single caller in `global` (or its infra project).
- Refs in a note body name the file and a heading or term, never a line number (`bank check` warns).

## The knowledge test

A fact joins a subject note iff all four hold:

1. **External and stable.** Truth changes only by events outside our own activity: the external world or the user. It changes slowly enough to outlive the tasks that need it. No claim whose truth is a function of our current date, branch, data volume or code. Version pinning declares the boundary; snapshots are log material.
2. **Re-checkable.** Each fact carries a `source:` any session can re-check, against the world or with the user, when an occasion arises.
3. **One subject per note; declarative facts.** One subject (flow, entity or system) per note, tested by whether an agent reading only the note can describe the subject end to end; each fact states what is true (a procedure is a skill; resident behaviour is a rule).
4. **Not cheaply recoverable.** Not found in the current repo with one search or one targeted blame; pointers are exempt.

Cheap first check: still true next month. Dated past events ("on D, X scored Y") of external systems are fixed facts and pass; test suite runs or evals of our own code and present-tense "X passing" are state snapshots → log.

## Where behaviour facts live

Home = colocated with the actor that can make the fact false: repo docs for repos we document, code comments for line-level quirks, `knowledge/<B>/` or global for other people's systems, knowledge notes for user preferences. A repo declared docless or taking no docs PRs (in a knowledge note or overview) gets a commit-pinned bank note: pinning turns it into a dated claim ("at commit X, module Y does Z"). Two-actor facts: prefer the home this session can write to now. A preference that must change every action unprompted (e.g. reply language) is resident: CLAUDE.md or a rule; the rest are knowledge notes.

## Overview note

Path `knowledge/<project>/overview.md`, one per project; the remote `org/repo` goes only in Aliases; no local checkout -> folder = repo name, stated in Aliases. Creating a missing overview: README and repo structure are enough.

Template (headings verbatim; drop any heading with no content, never write `none`):

```
---
summary: <what the project does; glossary `summary:`>
source: <files actually read: README, docs/map.md, layout, a Confluence URL>
created: YYYY-MM-DD
---
## Purpose
## Aliases
Key prefix: <PREFIX>               # optional; 2-6 uppercase letters, overrides folder-derived initials
## Repo path
## Docs
## Entry points
## Related
```

- **Purpose**: <=~10 sentences, in order, absent point omitted: what it does and for whom; place in the system (inputs from, outputs to, exact entity names); boundaries (what it owns vs does not though often confused, pointing to Related); 3-6 key terms; status (live, legacy, replaced by). No internals, numbers, history, task state.
- **Aliases**: every name the entity is known by (bank project name, remote `org/repo`, local checkout name, workspace name, dataset prefix), plus optional `Key prefix: <PREFIX>` (2-6 uppercase letters; overrides the folder-derived initials for backlog item keys).
- **Repo path**: remote (host + `org/repo`, host stated for GHE) and local checkout path(s).
- **Docs**: where its docs live: repo `docs/`, bank `docs/<p>/` (when the repo takes no docs PRs), external URL (Confluence/Jira).
- **Entry points**: one line per "problem or task -> file to open"; repo with `docs/map.md`: one line `-> docs/map.md`; an object family is one pattern line (`table <dataset>.<t> -> models/<dataset>/<t>.sql`), not one line per object.
- **Related**: cross-project pointers (bank project name + repo/path + relation), written in both projects' overviews.

Rules:
- Legacy `Label:` line (`Aliases:`, `Repo:`, `Entry points:`) counts as that section: add under it, never add a duplicate heading beside it.
- `source` lists the files read when the overview is created or after an `Overview rewrite`; a pointer edit leaves `source` unchanged.
- Never index the project's other notes in the overview (`bank search` finds them).
- Session pointer edit (add or replace a verified-wrong pointer):
  Put the line under its section (create the heading if absent, leave the rest of a legacy overview as is).
  On replace, also fix every line in that overview naming the old value (Purpose included).
  When the other project has no overview and its checkout exists, create it from README (folder = its bank project name).
