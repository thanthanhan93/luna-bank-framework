# Proposal: episodic memory as a read-only `bank recent` timeline

- **Status:** accepted 2026-10-22; spec edited.
- **Date:** 2026-10-22
- **Source:** backlog `episodic-memory`; discussion with the user 2026-10-22; critics sonnet (reviewer) and opus (red-team), 2 rounds.

## Problem
User 2026-10-22: "đây sẽ là trí nhớ ngắn hạn, ví dụ nhớ trong ngày hôm nay đã làm gì thứ tự, khi cần thì trace lại log, hay lục lại trí nhớ lâu hơn".
Session start prints only the uncurated-log count (`bin/bank.mjs#context`); no command shows past sessions in time order.
Logs are uncommitted until curate; curate snapshots them (`logs: snapshot`) and deletes them, and nothing re-reads the snapshot (`docs/spec/memory/curator.md`).
A rule for uncurated-log lookup was once added by curate (`rules/global/bank-protocol.md`); that file no longer exists and no rule covers "what did we do".
No logged case of a failed recall was found (grep of `work/*/log`); the need is the user's stated requirement.

## Prior art
engram and caura write a session summary at close and force recall on "what did we do" / "last time"; omega/deja read session memories at start; gbrain puts the timeline at step 5 of a lookup chain; VirtualColleague recalls by relevance, not time.
Sources: `docs/research/2026-10-22-community-memory/` (branch `community-memory-skills`), `docs/reference/vc-memory-system.md`.

## Decisions
1. **`bank recent [--days N]`, read-only, no new store.**
   Sources, newest first: uncurated logs and stubs on disk; logs in `logs: snapshot` commits (`git show <snap>:<path>`) with their `curate:` outcome lines; project repo `git log --since` as a separate section.
   Logs are the primary source (they hold failures, lessons and work with no commit); project git is secondary.
   Order by `closed:` or mtime, not the filename timestamp (creation time; logs are updated later and resumed sessions reopen old files); times are marked approximate.
   Stubs are labelled `(pointer)`: transcripts are pruned after ~30 days, so an old stub may point at nothing.
   Default window 2 days; `--days N` when the user asks further back.
   Kept in code: `recent` exits 2 when the bank dir is missing (`recent` CLI branch in `bin/bank.mjs`) - a missing `$MEMORY_BANK` must be a hard signal, not an empty timeline (which exits 0).
   Kept in code: `recentData` reads `closed:` via `git show` for snapshotted non-stub logs in both the session-start line and `bank recent`, so the two agree; the snapshot commit date is only the fallback when a log has no `closed:`.
   All projects; the current project is listed first.
   Not part of `bank search`: that branch is unmerged, indexes `knowledge/` only and ranks by relevance, not time.
2. **Session start prints one line of recent slugs (1B-slugs).**
   Format: `recent (2d): <project>: <slug>, <slug>; <project>: <slug> (bank recent)`; real logs only, stubs counted, not named.
   Measured 2026-10-22: 13 real logs in 2 days across 4 projects, ~345 chars of slugs (~90 tokens); capped like other context sections.
   Reason: a protocol trigger alone already went missing once; slugs give the agent a reason to call the command.
3. **Protocol trigger.**
   One protocol line: asked what was done today / last time / earlier, run `bank recent` first; lookup chain recent -> log -> transcript -> snapshot history -> knowledge.
4. **Fixed per-log line in the `curate:` commit body: `<log> -> <outcomes>`.**
   Lets a lookup go from an old log to where its items ended up (knowledge slug, backlog id, rule).
   Current bodies vary from a one-line summary to a full ledger.

## Rejected
- **`did:` ledger lines (C):** duplicates the log's `Done:`, and agents skip writes on every action.
- **Separate changelog/timeline file (D):** duplicates git; one file written by every parallel session.
- **Commit logs at write time (E):** breaks curator-only commits; a plain commit sweeps other sessions' staged changes; `bank sync` skips a dirty tree. Revisit only if another machine's "today" is needed before curate; then a pathspec-only commit, no push.

## What would change this
Need for another machine's "today" before curate: add E as a pathspec-only commit and a sync that tolerates a dirty tree.
Project git alone answering most recall questions: drop the log part of `recent`.
