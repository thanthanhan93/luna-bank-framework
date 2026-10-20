---
name: log
description: Write or update the session log in the memory bank now.
argument-hint: "[final] What to stress in the log"
disable-model-invocation: true
---

Write the session log now per the bank protocol.

Where: bank `$MEMORY_BANK` (default `~/bank`), file `work/<project>/log/<YYYY-MM-DD>-<HHMM>-<slug>.md` (≤30 lines).
Project = basename of the parent of `git rev-parse --path-format=absolute --git-common-dir`.
Use `date +%Y-%m-%d-%H%M` for the stamp.

If this session already wrote a log, update that file (never add a second one).

Template (five headings in this order, `none` when empty):

```
Done: <what was done>
Failures: <what failed> - <evidence: cmd+output | file:line | user "<quote>" YYYY-MM-DD> | none
Lessons: <candidate lesson> | none
Facts: <fact> (source: file:line | URL | cmd) | none
Open: <left undone, waiting on the user, unresolved critic point> | none
```

Free headings (e.g. `Findings:` for a research session) may follow the five.
Reference specs, PRs, and commits by path or URL instead of copying.

Write it with the file write tool (Write/write) at the absolute path, so the log-stub hook recognises it and removes the session's stub.

Then update the Todo of the claimed backlog item `work/<project>/backlog/<id>.md` if one is claimed (keep `[x]` lines; `- [ ]` lines first = next).

If the user passed arguments, treat them as what to stress in the log.

If the first argument is `final`, the session is done: after writing or updating the log (and the backlog Todo), run `node "${BANK_FRAMEWORK:-$HOME/workspace/luna-bank-framework}/bin/bank.mjs" log-close <logfile>` so the curator takes it at once. Do not edit the log afterwards.

Do not commit in the bank.
Redact sensitive information, such as API keys, passwords, or personally identifiable information.

Reply with the log path only, one line.
