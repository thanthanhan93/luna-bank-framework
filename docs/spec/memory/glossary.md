# Memory: glossary

| Term | Meaning |
|---|---|
| Bank | The separate git repo at `$MEMORY_BANK` (default `~/bank`) holding all memory. Shared by all projects and CLIs. |
| Framework | The git repo at `$BANK_FRAMEWORK` (default `~/.config/luna-bank/framework`, a link to the checkout made by `bank setup`) holding code, skills, adapters, eval. |
| Layer | One of RULES, WORK, KNOWLEDGE. A layer is a top-level folder and defines the load mode. |
| RULES | `rules/`: how to behave; evidence-backed lessons for later sessions. Loaded at session start within a line budget. Changed by explicit user order (logged) or /curate. |
| WORK | `work/<project>/`: task or session state, disposable: backlog items, claims, handoff docs, session logs, stubs, and work docs (proposals/design docs the repo does not hold). |
| KNOWLEDGE | `knowledge/global/` and `knowledge/<project>/`: durable facts and decisions, still true next month, not readable from the current repo with one search, or git. Found by search; summarized by the computed INDEX. |
| Curator | The manual, fresh-context run (`/curate`) that reads logs and marks them `curated:`, applies approved RULES changes; the curate script makes the one `curate:` commit per run. |
| Nudge | The session-start line that reports uncurated logs. |
| Budget | A line cap, a constant in `bin/context.mjs`: rules 100, INDEX 120, context list ≤30 lines. Enforced by `bank.mjs check`. (A backlog item has no cap; the claimed item's Todo is sliced at `ITEM_WARN` lines in session context, "rest in the file".) |
| Adapter | The per-CLI wiring that runs `bank.mjs context` at session start. |

Entity terms (Project, Scope, Lesson, Log, INDEX, Invalidate, Backlog item, Claim, Taken, Parked, Blocked, Done, ...) are defined in `protocol/glossary.md`, printed at every session start.
