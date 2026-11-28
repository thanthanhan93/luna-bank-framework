# 0033: Curate keeps a trace of every candidate and reads mechanical session signals

- **Status:** accepted; amended by [proposal 2026-10-17-curate-reread](../proposals/2026-10-17-curate-reread.md) (skip windows, trace dedupe); stubs deleted with logs at the clean step, not on read (curator.md step 7, 2026-10-17); decision 4 amended by [0035](0035-session-error-signals.md) (error text, outage and denial lines in `signals:`); amended by [proposal 2026-10-20-session-close-curate](../proposals/2026-10-20-session-close-curate.md) (`closed:` marker skips wait window); amended by [proposal 2026-10-24-curate-role-split](../proposals/2026-10-24-curate-role-split.md) (two-commit structure and log deletion replaced by one commit and a `curated: <run-id>` marker); amended by [docs/proposals/2026-10-24-memory-layers.md](../proposals/2026-10-24-memory-layers.md) (outcome `kept` for user-ordered `rules/` edits); decision 4 amended by [proposal 2026-10-25-stub-signals-errors-only](../proposals/2026-10-25-stub-signals-errors-only.md) (signals keep tool error text only); amended by [2026-10-25-drop-dead-code](../proposals/2026-10-25-drop-dead-code.md) (`logs: snapshot` writer and reader removed); decisions 1 and 3 amended by [docs/proposals/2026-10-27-curate-declined-ledger.md](../proposals/2026-10-27-curate-declined-ledger.md) (outcome `declined`, `rules/declined.jsonl` replaces last-20 commit-body scan); decisions 1 and 3 amended by [docs/proposals/2026-10-28-curate-funnel.md](../proposals/2026-10-28-curate-funnel.md) (no per-candidate trace for pre-extraction drops, extractor outcome is keep boolean; `rules/declined.jsonl` gains a `reason` field from `decline_hint`); decision 3 amended by backlog item curate-decision-ledger (ledger moved to `curate/decisions.jsonl`, also records skips)
- **Date:** 2026-10-17
- **Source:** curate review with the user (2026-10-17), four reviewer agents; amends [0032](0032-memory-bank.md) ("commits once per run", "a skipped item keeps its log")

## Context
Curate copies what a log already names; it finds no pattern on its own. Evidence (bank history, transcripts, 2026-10-17):
- Loops and errors never reach a log: one session ran the same `git status` 4 times (the `rtk` wrapper truncated output); another had 23 tool errors, 15 of them auto-mode denials.
- The same mistake in 3 sessions (checkout or base in the main checkout) produced one narrow rule; each log is judged alone.
- Dropped candidates leave no trace (log 0734:20); `n` keeps a log forever (log 0833).
- Log 0215 is in no commit: curate deletes logs in the same commit that would have recorded them.
- A log written via Bash still gets a stub (`bin/bank.mjs` matches only Write/Edit).
- `git add -A` committed unrelated files (fe2e7a1); push failed on a credential prompt.

## Decision
1. **Candidate trace.** The `curate:` commit body lists every candidate with its outcome: `approved | declined | dup-of:<rule> | knowledge:<slug> | state:<file> | dropped:<reason>`.
   `n` means declined: nothing is written to `rules/<scope>/`, the item is resolved, and the declined rule draft is also recorded in `curate/decisions.jsonl` (decision 3).
2. **Log snapshot.** Curate commits the logs it will read as `logs: snapshot` before reading them, then makes one `curate:` commit. Two commits per run.
3. **Decision ledger.** `bank curate apply` records one JSONL line `{"target","kind":"new|edit","summary","src","run","date"}` per declined rule draft in `curate/decisions.jsonl`.
   Before drafting, `curate-drafter` weighs the `curate/decisions.jsonl` slice (`decisions-rule.txt`) and tags any lesson with the same root cause or the same edit to the same target with `declined_before: {summary, src, run, date}`; the draft is still staged at review with a `Declined before` label, the agent decides `Recommend: y`, `n` or `e` from the quote and diff, and it is never auto-skipped.
   A candidate widening an existing rule still becomes an EDIT citing both sources.
4. **Signals in the stub.** At `SessionEnd` only, `bank.mjs log-stub` counts from the transcript: Bash commands run ≥3 times, auto-mode denials (≥3), interrupts, longest tool wait. Over threshold, it writes a `signals:` section into the session's stub, and keeps the stub even when the session wrote a log; its header then says the transcript is for signals only. Under threshold, behaviour is unchanged. A log written via Bash counts as a log. Claude Code (at `SessionEnd`) and opencode (via `opencode session export <id>` to a temp file at turn end and compaction).
5. **Clean commit.** Curate stages only the paths it touched (including deleted logs), pushes with `GIT_TERMINAL_PROMPT=0`, and reports a failed push instead of retrying. The bank gets a `.gitignore` for `.DS_Store`.

## Consequences
- A session with a log and signals counts twice towards the `CURATE_AT` nudge; accepted (earlier nudge, no extra code).
- "Stub" now means a pointer to the transcript, with or without a log next to it; the curator does not re-curate a session whose log it read, it reads only the signals.
- Bank history grows by the raw logs; that is the point (patterns need them).
- Spec changes: `docs/spec/memory/curator.md`, `README.md`, `adapters.md`; skill `prompts/commands/curate/SKILL.md`; test in `bin/bank-cli.test.mjs` (stub kept when log and signals).

## Rejected options
- **Separate `*-signals-<id>.md` file:** needs its own transcript path, count filter, curator join by id and cleanup; it is a stub under another name.
- **Append signals to the agent's log:** `PreCompact` races the agent's own Write; the hook cannot tell which file is the log.
- **A `d` (drop for good) answer next to `n`:** `n` with a trace covers it.
- **Keyword grep over old commit bodies:** the same mistake is worded differently (and in two languages); the curator reads the bodies and judges root cause.
- **Stripping `cd <dir> &&` before counting repeats:** measured on 3 transcripts, counts barely change (22→21, 5→6, 12→12).
- **"Friction" line in the log template, stored summary prompt:** self-reported, the agent misses its own loops; revisit when signals prove insufficient.

**Status amendment (2026-11-14, branch curate-drop-stub-signals):** curate no longer reads stub `signals:` lines; across 53 past runs only 13 of 295 notes came only from stub claims, all trivial duplicates of tool behaviour, and 0 rules or skills. The stub still serves curate for liveness, pairing with logs and archive.
