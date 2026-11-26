# Bank glossary

Paths are relative to the bank.

## Places

### Bank

The git repo that holds all memory, shared by every project and CLI.

### Project

The checkout folder, same in every worktree. Not the remote repo name. Not a git repo: no project.

### Scope

The project a rule or note is about, or `global` (applies in any project, needs no specific repo's code or files). Set by folder: `rules/<scope>/`, `knowledge/<scope>/`. Default: the current project.

### Repo docs

`docs/` inside the checkout. Not in the bank. Written per the repo's own rules.

### Transcript

The CLI's own full record of a session (Claude Code JSONL, opencode session records). Not in the bank; a stub points to it.

## Layers

The bank has five layers, one top-level folder each: Rules, Knowledge, Work, Skills, Guards.

### Rules: `rules/<scope>/`

#### Rule

`rules/<scope>/<slug>.md`. A resident lesson: passes the four conditions in the protocol's Rules section.

#### Lesson

A line in a log's `Lessons:`: a candidate for a rule, a skill instruction or a knowledge note.

### Knowledge: `knowledge/<scope>/`

#### Knowledge note

`knowledge/<scope>/<slug>.md`. All facts about one subject (a flow, entity or system); each fact passes the knowledge test (`knowledge.md`).

#### Explaining fact

A knowledge note about how or why, a number, undocumented behaviour, or history.

#### Overview note

`knowledge/<project>/overview.md`. One per project. Holds Purpose and pointers only. Sections are defined in `knowledge.md` "Overview note".

#### Pointer

One line in an overview note: an alias, a repo path, a docs location, an entry point, or a cross-project Related. It says where to open something or what it is called, not what is true.

#### INDEX

One summary line per knowledge note of global + the current project, from each note's `summary:`.

#### Invalidate

Mark a knowledge note or fact line no longer true with `invalid_at:` (`knowledge.md`); the file or line stays.

### Work: `work/<project>/`

Task and session state. Disposable.

#### Log

`work/<project>/log/<YYYY-MM-DD>-<HHMM>-<slug>.md`. One per session: what happened, what was learned.

#### Fact

A `Facts:` line in a log, with its source.

#### Stub

`work/<project>/log/<YYYY-MM-DD>-<HHMM>-stub-<id>.md`. A hook-written placeholder log: excerpts, tool-error signals and the path of the transcript.

#### Handoff registry

`work/<project>/CURRENT_HANDOFF.md`. Index of session logs with an unconsumed `Handoff:` section, one `- <log path> - <focus>` line per pending handoff.

#### Backlog item

`work/<project>/backlog/<id>.md`. One topic of open work; outside triage, its Intent states a finish line one can check true or false. Todo lists the actions toward it; it has a `kind` (`backlog.md`).

#### Item link

`work/<project>/backlog/<id>.claim`. Names the owner branch and its checkout. Format: `backlog.md`.

#### Item status

Explicit `status:` frontmatter lane (or `done` under `backlog/done/`):
1. **triage:** a raw idea, not yet a task.
2. **todo:** waits on another item or condition (`waits-on:`).
3. **ready:** has `Intent:` and nothing to wait on; can run now.
4. **running:** an agent's lane (may carry `dispatch:`); hands off.
5. **review:** a reviewer checks the plan or PR.
6. **blocked:** waits on the owner (plan approval, merge approval, or choice).
7. **done:** finished; item file is in `backlog/done/`.

Drift & flags: `[drift: ...]` flags disagreement between `status:` and the link, landing PR (head = linked branch, base = repo default branch; landed = merged after link time with no open landing PR) or worktree (`no worktree`, `worktree missing`, `checkout missing`, `closed PR`, `in worktree`, `open PR`, `not in done/`, `done`). Flag: `gh as of <age>` (last `gh` read failed).

#### Work doc

`work/<project>/docs/<item-id or date-slug>/<date>-<slug>-<type>.<ext>`. A disposable plan or temporary output in the bank for one project, in the folder of its backlog item or session. `<date>` is YYYY-MM-DD; `<type>` is `plan|draft|eval|audit` (never durable `proposal`, `report`, `spec`, `adr`); slug: ~5 words; `<ext>`: any kind (`.md`, `.html`, `.json`, `.mjs.txt`).

#### Bank docs

`docs/<project>/`. A copy of the repo `docs/` layout (`proposals/`, `reports/`, `spec/`, `adr/`, `research/`) for a repo that takes no docs PRs. Durable; not disposable.

### Skills: `skills/<scope>/`

#### Learned skill

`skills/<scope>/<name>/SKILL.md`. A skill the bank holds. Frontmatter: `name` (= folder), `description` (trigger line and index line, at most 250 chars), `source`, `created`, optional `match-command` (regex over a shell command at which the skill should already be loaded).

### Skill: outside the bank

Content plus a trigger `description` naming the moment it applies. Outside the bank: system skills (`~/.agents/skills/`) and framework skills (the repo skills folder). Bank writes never edit them.

### Guards: `guards/<scope>/`

#### Guard

A check that keeps one expected behaviour holding without relying on the agent to recall it. A guard iff all hold:
1. **One behaviour.** It serves one behaviour the agent is expected to do or avoid; its message may list the steps that serve it.
2. **Reads the fact the behaviour is about.** It runs as a side effect of an event of the agent's work, and fires only when a fact of that event or of the agent's state, one the behaviour is about, shows the behaviour may apply.
3. **Acts before the next step.** On firing, before the agent's next step, its effect reaches the agent or its user.

Witness: `Lessons:` or `Failures:` lines with a user quote (`CORRECTS` lines are not witnesses), or a user order.

Avoid: script, trigger, enforcement hook, hard/soft.

## Shared fields

### Slug

Lowercase words joined by `-`; a rule slug is a verb phrase naming the behaviour, a skill slug names the procedure, a note slug names its topic.

### `summary:`

One line, at most 80 chars, in a note or rule frontmatter. The INDEX shows it.

### `source:` on a rule

A witness to the trigger: a recorded miss, `user <YYYY-MM-DD> "<quote>"`, `file:line` or `commit <sha>`; or a user order in its place. Never a URL.

## Writers

### Overview rewrite

A user-invoked rewrite of an overview note that splits explaining facts out into separate notes. Only a user-invoked rewrite changes the Purpose of an existing overview.
