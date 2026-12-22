# Session log format

## File

- Path `work/<project>/log/<YYYY-MM-DD>-<HHMM>-<slug>.md`; stamp with `date +%Y-%m-%d-%H%M`.
- Write it with the file write tool at the absolute path.

## Structure

- Headings `Done:`, `Failures:`, `Lessons:`, `Facts:`, `Open:` in that order, plain (`Done:`, never `## Done:`), `none` when empty; free headings may follow.
- A heading stands alone on its line; every item is a `- ` bullet; empty is `- none`.
- Free headings get the same discipline as `Done:`: one line per item, and `(bank: <path>)` when another bank file holds the detail; the log never restates what that file records.

## Done

- One line per piece of work with its PR or path, rewritten on update. The work and its durable pointer only: git and the PR hold the mechanics. No SHAs or timings, no branch or worktree names, no file lists, no check states. A bank file written ends the line `(bank: <path>)`; an Open item already in the backlog ends `(backlog <id>)`.

## Failures

- Each ends `(source: <file:line | commit <sha> | user <date> "<quote>">)`: curation accepts only these as a recorded miss. A command output alone is not one: cite the file:line or commit that fixed it.

## Lessons

- `- (user <YYYY-MM-DD> "<quote>"|self, <scope>) <lesson>`, scope per the glossary's Scope entry. List every user correction, pushback and interrupt-then-redirect; lessons are candidates for curation.
- Write a `self` lesson only when a Failures line of the same log records its miss; a tool or environment fact goes to `Facts:`; omit a lesson a rule or skill already holds.
- A lesson whose moment is a shell command writes it in backticks, command plus subcommand only (e.g. `` `backlog add` ``).

## Facts

- Each ends `(source: <file:line | url | cmd | user <date> "<quote>">)`; a fact describing current repo or bank state carries its as-of date, so it stays true after the state changes. A fact contradicting a rule: `CORRECTS <path>: <wrong> -> <right> (<source>)`; when the wrong rule caused a wrong result, end the line with `harm: <the wrong result>`. A fact contradicting a knowledge note: no `CORRECTS` line; when the session verified the fact, the note is fixed (protocol Knowledge `Change`) and named on the `Done:` line; when it could not, the note stays, the claim carries its quote, and the user is told.

## Open

- Work left undone, anything waiting on the user, unresolved reviewer or thinker points; an item already in the backlog is one pointer line `(backlog <id>)`, never restated; decisions and closures belong in `Done:`, not here.

## Handoff

- Optional, at handoff; plain `Handoff:` after `Open:` with `- ` bullets (overwritten on each handoff of the session).
- Holds three groups: **Settled** (decisions and finished work with pointers such as `(backlog <id>)`, PRs, and paths; never edit or restate a backlog item), **Pending** (open items, running leads, and unverified points), and **Next** (immediate next actions and hard constraints, plus suggested skills if any).
