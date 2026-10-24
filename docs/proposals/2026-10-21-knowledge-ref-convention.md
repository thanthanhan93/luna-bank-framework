# Proposal: knowledge refs name files, never lines; `bank check` warns on stale refs

- **Status:** accepted 2026-10-21; spec edited.
- **Date:** 2026-10-21
- **Source:** backlog `bank-check-warn-on-stale-refs-in-knowledge-notes-missing-pat`; discussion with the user 2026-10-21.

## Problem
User 2026-10-21: "đồng ý vs bank check kiêm tra các ref nhanh để curator sửa tạo backlog riêng".
User 2026-10-21: "nếu vật ko nên ref line ở trong knowledge?" (accepted with "ok").
Audit 2026-10-21 found 14 stale claims in 10 knowledge notes; ~5 were line drift (overview, opencode-session-extract, backlog-tool-facts, dev-facts-2026-10-18) or a removed path (`agent-skills/visual-doc`).
A bare `file:line` drifts on every edit of the file, and a check cannot tell a drifted line from a correct one: the line still exists, its content changed.
`check()` (`bin/bank.mjs#check`) validates only that `source` is present, never what it points to.
Bank today: ~59 absolute or `~` paths, ~64 relative `file:line` refs, ~10 commit hashes across knowledge notes.

## Decisions
1. **Knowledge notes ref files, never lines (`source:` and body).**
   User 2026-10-21: "knowledge ko nên ref đúng dòng chỉ ref file, nếu file thì check đc".
   - Code or doc in a repo: bare path (`bin/bank.mjs`); no `:line`, no `#symbol`.
   - Commit-pinned `<commit>:<path>` is a valid file ref; the checker skips it.
   - Commit hashes, transcripts, logs, user quotes, URLs: unchanged; only commits are checked.
   - Considered and dropped: `path#symbol` (detects content drift, but adds syntax and grep rules); commit-pinned `<commit>:<path>:<line>`.
   Accepted cost: a file that still exists but whose content changed is not caught here; that is the curate-layer3-staleness pass.
2. **`bank check` warns, never fails, on stale refs.**
   Line format: `warn: knowledge/<p>/<note>:<line>: <ref> (<reason>)`, reasons `missing path`, `unknown commit`, `line ref; ref the file only`.
   Exit code unchanged.
   Scope: `missing path` is checked on the frontmatter `source:` line only (absolute only if the first segment exists at `/`, never under `/tmp`; no `./` or `../`).
   Body describes other tools and machines (e.g. `~/.pi/agent/skills/`) and the checker cannot tell a mention from a ref; user chose 1A 2026-10-21.
   `line ref` and `unknown commit` still scan the body.
3. **Where relative refs resolve.**
   Relative paths and commits resolve against the git root of the current directory, only for notes of the project with the same name (protocol project-name rule); notes of other projects skip relative refs.
   Absolute and `~` paths are checked for every note.
   No guessing of other repos' locations (`~/workspace*/<p>`): a wrong guess yields false warnings.
4. **Migration is lazy.**
   Existing bare `file:line` refs warn; curate fixes them over time.
   Curate running the check and fixing flagged notes with user y/n is a separate Todo of the backlog item.
5. **Out of scope.**
   Semantic contradictions between notes stay in the curate-layer3-staleness pass (LLM), not in `bank check`.

## Spec edits (done)
- `docs/spec/memory/protocol.md`: knowledge `source` lists `file path` instead of `file:line`; the overview line drops `:1` (`source: <repo>/README.md`).
- `docs/map.md`: `check` bullet mentions stale-ref warnings.
- `agent-skills/curate/SKILL.md`: write file-only refs.

## What would change this
Notes going wrong while their files still exist, often enough that the staleness pass misses them: then revisit `path#symbol`.
