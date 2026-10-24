# Memory: glossary

| Term | Meaning |
|---|---|
| Bank | The separate git repo at `$MEMORY_BANK` (default `~/bank`) holding all memory. Shared by all projects and CLIs. |
| Framework | The git repo at `$BANK_FRAMEWORK` (default `~/workspace/luna-bank-framework`) holding code, skills, adapters, eval. |
| Layer | One of RULES, WORK, KNOWLEDGE. A layer is a top-level folder and defines the load mode. |
| RULES | `rules/`: persona, rules, lessons. Loaded at session start within a line budget. Changes need user approval. |
| WORK | `work/<project>/`: backlog items, claims, handoff docs, session logs, and work docs (proposals/design notes when repo forbids docs). |
| KNOWLEDGE | `knowledge/global/` and `knowledge/<project>/`: facts and decisions. Found by search; summarized by the computed INDEX. |
| Backlog item | One markdown file in `work/<project>/backlog/<id>.md` (≤~20 lines) holding title, Intent, and Todo. |
| Claim | An atomic file `<id>.claim` linking an item to the branch currently working on it. |
| Taken | Status when `<id>.claim` exists; indicates another session or branch is working on the item. |
| Parked | Status derived when every Todo line in an item is a `when <trigger>` clause. |
| Blocked | Flag on an item when its first Todo line is waiting on a blocker `(blocked: Y)`. |
| Done | Status when an item is moved to `work/<project>/backlog/done/<id>-<date>.md` and its claim dropped. |
| Project | Basename of the parent directory of `git rev-parse --path-format=absolute --git-common-dir`; same name across worktrees. Not a git repo: no project. |
| Lesson | A note under `rules/` that records what to do or avoid. Its `source` is external evidence: test/CI failure, user correction `user <date> "<quote>"`, review comment; commit or `file:line`. Never a url. |
| Scope | Where a note applies: `global` (all projects) or `<project>`. Set by folder only. |
| Log | `work/<project>/log/*.md` (name in protocol/protocol.md): a session's own short record. Read by the curator and marked `curated: <run-id>`; kept, never deleted. |
| Curator | The manual, fresh-context run (`/curate`) that reads logs and marks them `curated:`, applies approved RULES changes; the curate script makes the one `curate:` commit per run. |
| Nudge | The session-start line that reports uncurated logs. |
| INDEX | One summary line per `knowledge/` note of global + current project, computed at load by `bank.mjs context index`. At most 120 lines of at most 80 chars. Never committed. |
| Invalidate | Mark a `knowledge/` note false via `invalid_at`. Knowledge notes are never deleted. |
| Budget | A line cap, a constant in `bank.mjs`: rules 100, INDEX 120, each backlog item ≤~20 lines, context list ≤30 lines. Enforced by `bank.mjs check`. |
| Adapter | The per-CLI wiring that runs `bank.mjs context` at session start. |
