# Session log format

## File

- Path `work/<project>/log/<YYYY-MM-DD>-<HHMM>-<slug>.md`; stamp with `date +%Y-%m-%d-%H%M`.
- Write it with the file write tool at the absolute path.

## Structure

- Headings `Done:`, `Failures:`, `Lessons:`, `Facts:`, `Open:` in that order, plain (`Done:`, never `## Done:`), `none` when empty; free headings may follow.
- A heading stands alone on its line; every item is a `- ` bullet; empty is `- none`.
- Free headings get the same discipline as `Done:`: one line per item, and `(bank: <path>)` when another bank file holds the detail; the log never restates what that file records.

## Done

- One line per piece of work with its PR or path, rewritten on update. The work and its durable pointer only - git and the PR hold the mechanics: no SHAs or timings, no branch or worktree names, no file lists, no check states. A bank file written ends the line `(bank: <path>)`; an Open item already in the backlog ends `(backlog <id>)`.

## Failures

- Each cites evidence: cmd+output, file:line, or user quote with date.

## Lessons

- `- (user <YYYY-MM-DD> "<quote>"|self, <scope>) <lesson>`, scope per the glossary's Scope entry. List every user correction, pushback and interrupt-then-redirect; lessons are candidates for /curate.

## Facts

- Each ends `(source: <file:line | url | cmd | user <date> "<quote>">)`; a fact describing current repo or bank state carries its as-of date, so it stays true after the state changes. A fact contradicting a knowledge note or rule: `CORRECTS <path>: <wrong> -> <right> (<source>)`.

## Open

- Work left undone, anything waiting on the user, unresolved critic points; an item already in the backlog is one pointer line `(backlog <id>)`, never restated; decisions and closures belong in `Done:`, not here.
