# Memory: glossary

| Term | Meaning |
|---|---|
| Bank | The separate git repo at `$MEMORY_BANK` (default `~/bank`) holding all memory. Shared by all projects and CLIs. |
| Framework | The git repo at `$BANK_FRAMEWORK` (default `~/workspace/luna-bank-framework`) holding code, skills, adapters, eval. |
| Layer | One of RULES, WORK, KNOWLEDGE. A layer is a top-level folder and defines the load mode. |
| RULES | `rules/`: persona, rules, lessons. Loaded at session start within a line budget. Changes need user approval. |
| WORK | `work/<project>/`: `state.md` (current intent) and one short log per session. |
| KNOWLEDGE | `knowledge/global/` and `knowledge/<project>/`: facts and decisions. Found by search; summarized by the computed INDEX. |
| Project | Basename of the parent directory of `git rev-parse --path-format=absolute --git-common-dir`; same name across worktrees. Not a git repo: no project. |
| Lesson | A note under `rules/` that records what to do or avoid. Its `source` is external evidence: test/CI failure, user correction `user <date> "<quote>"`, review comment; commit or `file:line`. Never a url. |
| Scope | Where a note applies: `global` (all projects) or `<project>`. Set by folder only. |
| Log | `work/<project>/log/<date>-<session>.md`: a session's own short record. Consumed (deleted) by the curator; git keeps it. |
| Curator | The manual, fresh-context run (`/curate`) that consumes logs, applies approved RULES changes and is the only committer. |
| Nudge | The session-start line that reports uncurated logs. |
| INDEX | One summary line per `knowledge/` note of global + current project, computed at load by `bank.mjs context index`. At most 120 lines of at most 80 chars. Never committed. |
| Invalidate | Mark a `knowledge/` note false via `invalid_at`. Knowledge notes are never deleted. |
| Budget | A line cap, a constant in `bank.mjs`: rules 100, INDEX 120, `state.md` about 20. Enforced by `bank.mjs check`; `state.md` over budget only warns. |
| Adapter | The per-CLI wiring that runs `bank.mjs context` at session start. |
