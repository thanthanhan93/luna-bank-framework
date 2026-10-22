---
name: log
description: Write or update the session log in the memory bank now.
argument-hint: "[final] What to stress in the log"
disable-model-invocation: true
---

Write the session log now; path, length, headings, evidence and the one-log-per-session rule are in the Memory bank protocol (session-start context).
Arguments, when given, name what to stress; a first argument `final` means the session is done (step 3).

1. **Write.** Stamp with `date +%Y-%m-%d-%H%M`; if this session already has a log, update that file.
   Lessons are candidates for `/curate`.
   `Open:` lists work left undone, anything waiting on the user, and unresolved critic points.
   Reference specs, PRs and commits by path or URL.
   Redact secrets and personal data (API keys, passwords, PII).
   Use the file write tool (Write/write) at the absolute path: the log-stub hook recognises that write and removes the session's stub.
   A log written through Bash is also detected and stamped with `session:` and `cwd:`; the Write tool stays the safer path.
   Lessons: tag each with its source and scope, and list every user correction, pushback and interrupt-then-redirect.
   Done: one line per piece of work, PR or path, no SHAs or timings; mark bank files `(bank: <path>)` and backlogged Open items `(backlog <id>)`.
   Facts that contradict a knowledge note use `CORRECTS knowledge/<p>/<note>.md: <wrong> -> <right> (<source>)`.
   Done when the file has the five headings in order (plain `Done:`, not `## Done:`), at most 30 lines, each failure with evidence and each fact with a source.
2. **Todo.** If a backlog item is claimed, update its Todo per the protocol.
   Done when the Todo matches the remaining work (or no item is claimed).
3. **Close** (only with `final`): run `node "${BANK_FRAMEWORK:-$HOME/workspace/luna-bank-framework}/bin/bank.mjs" log-close <logfile>` so the curator takes the log at once.
   The log is final from here; leave it unedited.
4. **Reply** with the log path only, one line.
