# Bank glossary

Paths are relative to the bank.

## Places

### Bank

The git repo that holds all memory, shared by every project and CLI.

### Project

The basename of the parent of `git rev-parse --path-format=absolute --git-common-dir`: the checkout folder, same in every worktree. Not the remote repo name. Not a git repo: no project.

### Scope

The project a rule or note is about, or `global` (applies in any project, needs no specific repo's code or files). Set by folder: `rules/<scope>/`, `knowledge/<scope>/`. Default: the current project.

### Repo docs

`docs/` inside the checkout. Not in the bank. Written per the repo's own rules.

### Transcript

The CLI's own full record of a session (Claude Code JSONL, opencode session records). Not in the bank; a stub points to it.

## Layers

The bank has four layers, one top-level folder each: Rules, Knowledge, Work, Skills. A layer sets how its files load and who may change them.

### Rules: `rules/<scope>/`

#### Rule

`rules/<scope>/<slug>.md`. A resident lesson: passes the four conditions in the protocol's Rules section (self-hidden recurring trigger, changes what the agent does, verifiable outcome with a witness `source:`, not demotable). Loaded at session start.

#### Lesson

A candidate for a rule, a skill instruction or a knowledge note; routed by /curate. A line in a log's `Lessons:`.

#### Decision ledger

`curate/decisions.jsonl`. One line per distinct root cause of a /curate decision: a lesson the user declined, a rule or skill draft the drafter skipped, a note the writer skipped. Written by /curate, never read whole: agents get bounded slices. `curate/` is a bank folder outside the four layers.

### Knowledge: `knowledge/<scope>/`

#### Knowledge note

`knowledge/<scope>/<slug>.md`. One durable fact. Passes the knowledge test (four clauses in `knowledge.md`): external and stable, re-checkable, atomic declarative, not cheaply recoverable. Found by search, not loaded.

#### Explaining fact

A knowledge note about how or why, a number, undocumented behaviour, or history. A procedure is a skill, not a knowledge note. Lives in its own note, never in an overview note.

#### Overview note

`knowledge/<project>/overview.md`. One per project. Holds Purpose and pointers only. Sections are defined in `knowledge.md` "Overview note".

#### Pointer

One line in an overview note: an alias, a repo path, a docs location, an entry point, or a cross-project Related. It says where to open something or what it is called, not what is true.

#### INDEX

One summary line per knowledge note of global + the current project, built at session start from each note's `summary:`. Never committed.

#### Invalidate

Mark a knowledge note no longer true: add `invalid_at: <date>` to its frontmatter and keep the file. The note leaves the INDEX and search.

### Work: `work/<project>/`

Task and session state. Disposable.

#### Log

`work/<project>/log/<YYYY-MM-DD>-<HHMM>-<slug>.md`. One per session: what happened, what was learned.

#### Fact

A `Facts:` line in a log, with its source. Becomes a knowledge note only if it passes the knowledge test.

#### Stub

`work/<project>/log/<YYYY-MM-DD>-<HHMM>-stub-<id>.md`. A placeholder log the log-stub hook writes for a session that wrote no log, and keeps beside the log when the session had tool-error signals. It holds excerpts, the signals and the path of the transcript.

#### Backlog item

`work/<project>/backlog/<id>.md`. Open work: title, Intent, Todo.

#### Item id

The slug of the item's title, made by `backlog add`.

#### Item claim

`work/<project>/backlog/<id>.claim`. Marks the item taken by the branch that ran `backlog claim`.

#### Item status

Derived from files. Taken: an item claim exists. Blocked: the first Todo line says `(blocked: ...)`. Parked: every open line says `when ...`. Done: the item sits in `backlog/done/`.

#### Handoff doc

`work/<project>/handoff/<branch>.md`. State a fresh session needs that the Todo does not hold. Written by /handoff and named in the claimed item's `Handoff:` line.

#### Work doc

`work/<project>/docs/<date>-<slug>-<type>.md`. A doc a session writes in the bank for one project: every plan, plus any proposal, spec, report, design, eval or audit note for a project whose repo forbids committed docs (per the project overview `## Docs` line). `<date>` is YYYY-MM-DD; `<type>` is one of `plan|proposal|spec|report|design|eval|audit` (this entry owns the set); slug: about 5 topic words chosen by the writer, lowercase, joined by `-`. Non-.md files keep their real extension (`.json`, `.mjs.txt`). Repo doc dirs carry the type (`docs/proposals/<date>-<slug>.md`), so only the flat bank dir needs the `-<type>` suffix. Renames are recorded in `work/<project>/RENAMES.md`.

### Skills: `skills/<scope>/`

#### Learned skill

`skills/<scope>/<name>/SKILL.md`. A skill the bank holds. Frontmatter: `name` (= folder), `description` (trigger line and index line, at most 250 chars), `source`, `created`. Global skills are linked into the harness skills dir at session start; project skills are listed in the session-start context. A session creates it on the user's order; /curate proposes it for approval.

### Skill: outside the bank

Content plus a trigger description, matched and loaded exactly when needed. The only load-on-demand mechanism; a procedure is a skill, not a knowledge note. Outside the bank: system skills (`~/.agents/skills/`) and framework skills (the repo skills folder). Bank writes never edit them; a moment-of-use lesson edits or creates a learned skill.

## Shared fields

### Slug

Lowercase words joined by `-`. A note or log slug is chosen by its writer to name the topic; an item id is computed from the title.

### `summary:`

One line, at most 80 chars, in a note or rule frontmatter. The INDEX shows it.

### `source:` on a knowledge note

Where the fact was verified: file path or commit (preferred: anyone can re-check it), URL, or `user <date> "<quote>"` (weakest).

### `source:` on a rule

A witness to the trigger: a recorded miss (user quote with date, `file:line` or commit) - or a user order in its place. Never a URL.

## Writers

### Session

The agent working with the user now.

### /curate

The manual run that reads logs and stubs, then merges, invalidates and writes knowledge and rules, and routes a moment-of-use lesson to a skill edit or a new-skill proposal for the user to approve.

### /handoff

The user-invoked skill that writes the handoff doc for the current branch and rewrites the claimed backlog item's Todo and `Handoff:` line.

### /overview

The user-invoked skill that rewrites an overview note and splits explaining facts out into separate notes. Only it writes Purpose.
