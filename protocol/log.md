# Session log format

- Path `work/<project>/log/<YYYY-MM-DD>-<HHMM>-<slug>.md`; stamp with `date +%Y-%m-%d-%H%M`. One per session: if this session already has a log, update that file.
- Write it with the file write tool at the absolute path: the log-stub hook recognises that write and removes the session's stub. A log written through Bash is also detected and stamped with `session:` and `cwd:`; the write tool stays the safer path.
- Headings `Done:`, `Failures:`, `Lessons:`, `Facts:`, `Open:` in that order, plain (`Done:`, never `## Done:`), `none` when empty; free headings may follow.
- `Done:` one line per piece of work with its PR or path, no SHAs or timings, rewritten on update. A bank file written ends the line `(bank: <path>)`; an Open item already in the backlog ends `(backlog <id>)`.
- `Failures:` each cites evidence: cmd+output, file:line, or user quote with date.
- `Lessons:` `- (user <YYYY-MM-DD> "<quote>"|self, <scope>) <lesson>`, scope per the protocol's Scope line. List every user correction, pushback and interrupt-then-redirect; lessons are candidates for /curate.
- `Facts:` each with its source. A fact contradicting a knowledge note: `CORRECTS knowledge/<p>/<note>.md: <wrong> -> <right> (<source>)`.
- `Open:` work left undone, anything waiting on the user, unresolved critic points.
- Reference specs, PRs and commits by path or URL.
- Redact secrets and personal data (API keys, passwords, PII).
