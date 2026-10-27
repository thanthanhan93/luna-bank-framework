# Memory: glossary

| Term | Meaning |
|---|---|
| Bank | The separate git repo at `$MEMORY_BANK` (default `~/bank`) holding all memory. Shared by all projects and CLIs. |
| Framework | The git repo at `$BANK_FRAMEWORK` (default `~/workspace/luna-bank-framework`) holding code, skills, adapters, eval. |
| Layer | One of RULES, WORK, KNOWLEDGE. A layer is a top-level folder and defines the load mode. |
| RULES | `rules/`: how to behave; evidence-backed lessons for later sessions. Loaded at session start within a line budget. Changed by explicit user order (logged) or /curate. |
| WORK | `work/<project>/`: task or session state, disposable: backlog items, claims, handoff docs, session logs, stubs, and work docs (proposals/design docs the repo does not hold). |
| KNOWLEDGE | `knowledge/global/` and `knowledge/<project>/`: durable facts and decisions, still true next month, not readable from the current repo with one search, or git. Found by search; summarized by the computed INDEX. |
| Backlog item | One markdown file in `work/<project>/backlog/<id>.md` holding title, Intent, and Todo; may hold context as needed. |
| Claim | An atomic file `<id>.claim` linking an item to the branch currently working on it. |
| Taken | Status when `<id>.claim` exists; indicates another session or branch is working on the item. |
| Parked | Status derived when every Todo line in an item is a `when <trigger>` clause. |
| Blocked | Flag on an item when its first Todo line is waiting on a blocker `(blocked: Y)`. |
| Done | Status when an item is moved to `work/<project>/backlog/done/<id>-<date>.md` and its claim dropped. |
| Project | Basename of the parent directory of `git rev-parse --path-format=absolute --git-common-dir`; same name across worktrees. Not a git repo: no project. |
| Lesson | A note under `rules/` that records what to do or avoid. Its `source` is external evidence: test/CI failure, user correction `user <date> "<quote>"`, review comment; commit or `file:line`. Never a url. |
| Scope | Second axis over RULES and KNOWLEDGE, set by folder: `<project>` (default) = this repo; `global` = applies in any project and needs no specific repo's code or files. Not a git repo: global only. |
| Log | `work/<project>/log/*.md` (name in protocol/protocol.md): a session's own short record. Read by the curator and marked `curated: <run-id> <hash12>` (stubs `curated: <run-id>`; see curator.md Invariants); kept (archived later), never deleted; the session never deletes or moves logs or stubs. |
| Curator | The manual, fresh-context run (`/curate`) that reads logs and marks them `curated:`, applies approved RULES changes; the curate script makes the one `curate:` commit per run. |
| Nudge | The session-start line that reports uncurated logs. |
| INDEX | One summary line per `knowledge/` note of global + current project, computed at load by `bank.mjs context index`. At most 120 lines of at most 80 chars. Never committed. |
| Invalidate | What "delete" means for a `knowledge/` note only: frontmatter `invalid_at`, the file stays; INDEX and search skip it. `rm` only when the user says to remove the file itself. A rule is deleted with `rm`, on explicit user order (logged) or by /curate. |
| Budget | A line cap, a constant in `bin/context.mjs`: rules 100, INDEX 120, context list ≤30 lines. Enforced by `bank.mjs check`. (A backlog item has no cap; the claimed item's Todo is sliced at `ITEM_WARN` lines in session context, "rest in the file".) |
| Adapter | The per-CLI wiring that runs `bank.mjs context` at session start. |
