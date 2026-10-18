# Proposal: curate re-reads are harmless instead of guessing session end

- **Status:** accepted 2026-10-17 (option D); spec and skill edited
- **Date:** 2026-10-17
- **Source:** discussion with the user, 2026-10-17; four reviewer agents (neutral, advocates for A, A+B, status quo). Amends [ADR 0033](../adr/0033-curate-trace-and-signals.md).

## Problem
User: "tại sao phải chờ 1 h"; "nếu đã curate thì sẽ ko curate lại sau này?"; "nếu session bị drop ngang thì sao, làm sao biết session kết thúc trong interactive".

Curate skipped logs modified < 1h ("likely an active session", curator.md:11) and deleted logs once read. Session end is not detectable: SessionEnd misses crash/kill, `--resume` revives an ended session. A live or resumed session rewrites its log, or `log-stub` writes a new stub (new `HHMM` name, bin/bank.mjs:164,194), and the next run curates it again: the user is re-asked y/n. A PreCompact stub of a live session freezes its mtime (bank.mjs:156,192), passes the 1h skip and gets its live transcript read.

## Options
- Status quo (1h skip): waits, still re-asks after resume.
- A: read only `git diff` of a recreated log against its last snapshot. Misses stubs (pointer only, new name), renamed logs; needs exact git steps from an LLM.
- A+B: A plus a transcript line offset per stub (log-shipper cursor). Saves tokens only.
- C: pid / `ended:` marker: misses crash and resume.
- **D (chosen):** make re-reads harmless.
  1. Trace dedupe: a candidate already in the last 20 `curate:` bodies as approved/rejected is recorded `dup-of`, not asked again (unless the new log brings new evidence). Notes are already deduped by `rg` (step 3).
  2. A plain stub is skipped while its transcript was modified < 1h ago (not the stub's own mtime). No transcript (opencode): stub mtime.
  3. Log skip drops from 1h to 5 min (only guards a half-written file). Amended 2026-10-18: 45 min (parallel session's log was curated before its update).

## Consequences
- No session-end detection needed; crash and resume cost only re-read tokens.
- Weak spots: trace window is 20 runs (widen if an old rejection is re-asked); a resumed stub re-reads its whole transcript (build A+B if that cost shows up).
