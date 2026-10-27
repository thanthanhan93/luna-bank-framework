# Session log format

- Path `work/<project>/log/<YYYY-MM-DD>-<HHMM>-<slug>.md`; stamp with `date +%Y-%m-%d-%H%M`.
- Write it with the file write tool at the absolute path.
- Headings `Done:`, `Failures:`, `Lessons:`, `Facts:`, `Open:` in that order, plain (`Done:`, never `## Done:`), `none` when empty; free headings may follow.
- `Done:` one line per piece of work with its PR or path, no SHAs or timings, rewritten on update. A bank file written ends the line `(bank: <path>)`; an Open item already in the backlog ends `(backlog <id>)`.
- `Failures:` each cites evidence: cmd+output, file:line, or user quote with date.
- `Lessons:` `- (user <YYYY-MM-DD> "<quote>"|self, <scope>) <lesson>`, scope per the protocol's Scope line. List every user correction, pushback and interrupt-then-redirect; lessons are candidates for /curate.
- `Facts:` each with its source. A fact contradicting a knowledge note or rule: `CORRECTS <path>: <wrong> -> <right> (<source>)`.
- `Open:` work left undone, anything waiting on the user, unresolved critic points.
