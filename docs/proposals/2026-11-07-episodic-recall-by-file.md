# Proposal: episodic recall by file (slice 1)

- **Status:** proposed; recommendation, user not consulted.
- **Date:** 2026-11-07
- **Source:** user, 2026-11-07: "tôi cần ý tưởng cho vấn đề này để cải thiện hiện tại"; user, 2026-11-01: "cần làm lại recent dể có ích hơn? nhât là cho episodic quan trọng timeline đã làm gì, xong gì, task đó là gì (intent)"; research report `/Users/than.an/bank/docs/luna-bank-framework/reports/2026-11-07-episodic-recall-ideas-report.md`; backlog item `feat-episodic-recall-by-time-and-by-file`; builds on [episodic auto-capture](2026-10-31-episodic-auto-capture.md), [0037](../adr/0037-layer-membership-definitions.md); two thinkers (sonnet, opus) agreed on a CLI file query first.

## Problem
An agent asking "what happened to file F" has no direct query: `bank recent` lists sessions by time only, and stubs hold `files modified:` / `files read:` that nothing reads by path.
Stubs also repeat modified paths: 1866 `files modified` lines across luna-bank-framework stubs vs 528 unique (path, stub) pairs, and 45 of 150 modified lists hit the 4 KB cap (`FILES_CAP`, `bin/entity/stub.mjs:53`), so repeats crowd out files.

## Decisions
1. **`bank recent --file <path>`.**
   Scans stubs in `work/<project>/log/` for the path in `files modified:` and `files read:`.
   The project is the current project from cwd, matching the rest of slice 1.
   No new store, no index file, no LLM.
2. **Path normalisation.**
   Strip `.worktrees/<branch>/` to the repo root, so a path from a removed worktree still matches.
   Accept repo-relative, absolute and `~/` input; compare on the repo-relative form.
3. **Output: one line per matching session.**
   Fields: date/time, branch, `modified` or `read`, then the why.
   The why, first found: the intent of the item named by the stub's `item: <id>` line (`stubItem`, resolved by `itemIntent`); else the item intent of the paired log, found by `session:` (`sessionOf`, `bin/entity/log.mjs:15`) and resolved from the log's `(backlog <id>)` tag via `logBacklogId` and `itemIntent` (`bin/entity/log-list.mjs:60`, the path `recent` uses); else the stub's first `user:` turn.
   Reason for this order: every stub carries `item: <id>` (stubs written before the work layer rework were rewritten by hand on 2026-11-08), an id that does not go stale (`docs/proposals/2026-11-07-work-layer-rework.md:158`); logs define no `Intent:` line (`protocol/log.md`), so the paired log contributes only through its `(backlog <id>)` tag, which 133 session-paired logs carry.
4. **Rank.**
   Score per session, after claude-mem (`file-context.ts:72-105`, per the report): +2 modified, +2 if the session touched at most 3 files, +1 if at most 8.
   Newest first within a score; at most 8 lines; whole output under the existing `cap()` used by `recent`.
   Reason: a narrow session that edited the file explains it better than a broad one that read it.
5. **Capture fix: dedupe `files modified:` by path in `renderFiles` (`stub.mjs:72`).**
   One line per path, keeping the first `t<k> L<n>`; this replaces "one entry per Write/Edit" from `docs/proposals/2026-10-31-episodic-auto-capture.md:33`.
   Reason: the first edit marks the user turn that asked for the change; listing every `t` grows the line again and re-creates the crowding.
   Losses: a later ask on the same file at another `t<k>` drops; a first `(sub)` entry would hide the main-session `t<k>`, so a main-session entry is preferred over a `(sub)` entry for the same path.
   No code parses the pointers; the only reader is `agent-skills/user-invoked/curate/agents/curate-extractor.md:43`, which opens the transcript at `L<n>`.
   `files read:` already dedupes (`new Set`).
6. **Reading side: old stubs.**
   Existing stubs are not rewritten, so the 45 truncated lists keep their losses.
   The file-count score dedupes paths and counts `(+k omitted)` when reading old stubs.

## Finish line
- `bank recent --file docs/proposals/2026-11-07-work-layer-rework.md` returns the 2026-11-07 work-layer-rework session with its Intent.
- Fixture tests: a worktree path whose worktree is gone; repo-relative input; ranking order; the `renderFiles` dedupe; a paired log that has only a `(backlog <id>)` tag and still yields the why.
- Output stays under the cap.
- Docs and usage text list the flag and the new rules:
  - `bin/registry.mjs` and `docs/map.md`: the `bank recent` entry lists `--file`.
  - `bin/feature/recent.mjs:14`: the usage string lists `--file`.
  - `docs/spec/memory/README.md:59`: the `recent` entry says stubs are not listed; the flag reads stubs.
  - `docs/spec/memory/adapters.md:19`: state the new rule, one `files modified` entry per path, first `t<k>` kept.

## Deferred (each its own gated step)
- **Read-time injection of file history.**
  PostToolUse fires on Read (`hooks/hooks.json:126-136`, no matcher), but the guard path cannot carry dynamic text (`protocol/guard.md:36`: `detail` must not carry the fact's value; `bin/entity/guard.mjs:10`).
  Gate: replay the 207 repeat first-reads against stub `files modified:`, split source vs instruction files; build only if source-file hits justify it.
- **Time axis `--around <T>`** reusing `recentData`, and an entity filter by `backlog:` / PR.
  Gate: a direct ask shows need.

## Rejected
- **Injection first:** top repeated files are instruction files read every session (`docs/map.md` 10-11, `~/.claude/settings.json` 6); cost on every Read for unmeasured value.
- **Git-joined `bank history`:** duplicates agents' existing `git log` / `gh pr view` habit (1852 / 460 calls in 14 days); misses reads and uncommitted work.
- **Time-only rework of `recent`:** Intent already added by PR 253 (commit 3954277); Done text is omitted on purpose.
- **Separate `bank file-history` command:** a new top-level command where a flag on `recent` serves; the smaller surface wins.
