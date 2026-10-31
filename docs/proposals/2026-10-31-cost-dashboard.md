# Proposal: cost dashboard for curate and retrieval

- **Status:** design (critic round 3)
- **Date:** 2026-10-31
- **Goal (user's words, Vietnamese):** "Bắt cost visible cho cost mỗi curate, retrieval: có dashboard; bắt nhiều signal (bao nhiêu fact, nhiêu lesson, nhiêu log,...); by agent, critic, model,...; kêu critic nhiều vòng để tìm ra phương án tốt nhất cho dashboard; và chạy implement luôn; không hỏi lại."
  English: make the cost of every curate run and of retrieval visible in a dashboard; capture many signals (how many facts, lessons, logs, ...); break down by agent, critic, model, ...
- **Backlog:** `cost-dashboard-for-curate-and-retrieval-by-agent-model-signa`.
- **Depends on (unmerged, merged into this branch):** PR #193 (`bin/tokens.mjs`, the `~Nt` estimator), PR #195 (background curate: `bin/curate-bg-*.mjs`, `bin/curate-runs.mjs`, run `status.json`).
  PR #194 is not needed: its `eval/tokens.mjs` `est()` is the same chars/4 rule as `bin/tokens.mjs` `tokenCost()`; this feature imports `bin/tokens.mjs` only.

## Problem

No place shows what a curate run or a retrieval costs, or what it produced.
- Token usage exists only inside Claude Code transcripts (`$CLAUDE_CONFIG_DIR` or `~/.claude`, then `projects/<cwd-slug>/<session>.jsonl`), as `message.usage` (`input_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`, `output_tokens`) and `message.model` on assistant records.
  One API message is split into several records (one per content block) that repeat the same `usage`: the corpus has about 94k assistant records but about 31k unique `message.id`s, so usage must be counted once per `message.id` (max per counter, as `tools/session-audit.mjs:66-67` already does).
  Subagents write `<session>/subagents/agent-<id>.jsonl` with a sibling `agent-<id>.meta.json` holding `agentType` (types seen: `general-purpose`, `implementer`, `luna-bank:critic`, `critic`, `Explore`, `curate-writer`, `curate-extractor`, `curate-dedup`, `curate-drafter`, ...).
  Measured: 2,8xx transcript files, 1.9 GB; a full scan takes about 6 s.
- `tools/session-audit.mjs` already parses usage per message id and per subagent type, but prints a one-off report: no history, no curate-run join, no retrieval surfaces.
- USD sources, neither linked to a curate run:
  - 9router `~/.9router/db/data.sqlite` table `usageHistory` (`timestamp`, `model`, `promptTokens`, `completionTokens`, `cost`): real model names, per request, no session link (`meta` is `{}`); read today by `tools/session-audit.mjs:251-257`.
  - Claude Code `cost-state` records in main transcripts (`totalCostUSD`, `modelUsage`, `hasUnknownModelCost`): several per file (the last one per session is current), model keys are often aliases (`tier-1`, `tier-3`), and `hasUnknownModelCost` can be true.
- Background curate agents run with `--no-session-persistence`, so they leave no transcript; `runAgent` keeps only `total_cost_usd` (`bin/curate-bg-agent.mjs`), and a failed or timed-out call records nothing.
  The `claude -p --output-format json` result carries `usage` and `modelUsage` (verified on the captured fixture `eval/fixtures/stream-tiny.jsonl` of PR #194).
- Curate outcome counts exist per run dir `bank:.cache/curate/<run>/` (`units.json`, `claims-fact.json`, `claims-lesson.json`, `drops.json`, `writer/manifest.json`, `drafts.json`, `apply.json`, `committed.txt`), but most of the 31 real run dirs are partial or use the older schema (only 3 have `claims-fact.json`; 12 have `committed.txt`).
- Retrieval: SessionStart hook output is in main transcripts as `attachment` `{type: 'hook_success', hookEvent: 'SessionStart', command, stdout}`; `bank search`/`bank recent` outputs are Bash `tool_result`s; note and log reads are `Read` calls under `$MEMORY_BANK`. PR #193 tags rows with `~Nt` but nothing sums them per session.
- Claude Code deletes transcripts after `cleanupPeriodDays` (default 30), so a scan-only report loses history.

## Decision

Option 1B: an append-only ledger in the bank cache, filled by an incremental ingest, rendered as a terminal summary by `bank cost` and as one self-contained HTML page by `bank cost --html`.

### Capture
1. **Usage parser, one owner:** leaf `bin/cc-usage.mjs` owns the Claude Code usage rules: `projectsDir()`, `subagentDir()` (the `<stem>/subagents/` layout), `usageByMessage(records, keep?)` (dedup by `message.id`, max per counter), `resultUsage(json)` (the `claude -p --output-format json` result), `agentLabel(agentType)` (`luna-bank:critic` and `critic` both show as `critic`) and `modelFamily(name)` (`claude-haiku-5-5`, `haiku` and `tier-3`-free names map to `haiku`; non-Claude names stay as written).
   `tools/session-audit.mjs` and `bin/stub-claude.mjs` import it instead of private copies.
2. **Background runs:** `runAgent` returns `resultUsage()` fields plus `ms` and the requested model (`haiku`, from `agentArgs`); the requested model is the row's model, because `modelUsage` keys are aliases (`tier-3`).
   A timeout (child `SIGKILL`ed) or spawn error has no result JSON: the row has `ok: false` and null tokens, and the dashboard counts it as a call with unknown spend, never as 0.
   `curate-bg-run.mjs` appends one row per call to `<run>/agents.jsonl`, owned by `bin/curate-runs.mjs` (`appendAgentRow`, `readAgentRows`).
   Background runs leave no transcript (`--no-session-persistence`; the `-Users-than-an-bank--cache-curate-<run>` project dir holds only `tool-results/`), so `agents.jsonl` is their only usage source and nothing is counted twice.
3. **Run outcome counts, one owner:** `runCounts(runDir)` in `bin/curate-runs.mjs` reads the run-dir files (units, logs, stubs, fact and lesson claims, drops, notes new/updated/skipped, drafts, applied/declined/vetoed, committed) and returns `null` per missing file plus `partial: true` for an old-schema dir; `curate-bg-run.mjs` uses it for its `status.json` counts.
4. **Ledger:** `bank:.cache/cost/ledger.jsonl`, one owner `bin/cost-ledger.mjs` (path, lock, append, read, compaction, ingest state `bank:.cache/cost/seen.json`).
   Each row carries `src` (the source: a transcript path, `run:<id>`, `9router:<day>`) and `gen` (ingest time); a re-parsed source appends a new generation and readers keep only the latest generation per `src`, so rows whose key moved or vanished on re-parse are dropped.
   Ingest holds a `mkdir` lock (`bank:.cache/cost/ingest.lock`, the `takeLock` pattern, stale after 10 minutes) and skips when it is held, so parallel SessionEnd ingests never interleave; when the file passes 20 MB the ingest rewrites it with the latest generations only.
   Rows hold numbers, ids, agent types, model names, run ids, surface names and project names, never prompt or tool text, so there is nothing to redact.
   Row kinds:
   - `usage`: `day` (local), `project`, `session`, `agent` (`main`, `orchestrator` or the subagent label), `model`, `run` (or empty), `msgs`, `in`, `cw`, `cr`, `out`; background rows add `ok`, `ms`, `reportedUsd`.
   - `retrieval`: `surface`, `n`, `tok` (`tokenCost(bytes)` from `bin/tokens.mjs`), `carried` (tok x assistant messages after the output until the next compact boundary; mostly cache-read tokens), `shown`, `readThrough`.
   - `curate`: the `runCounts()` result plus `project`, `mode` (manual or background), `day`.
   - `usd-day`: 9router per local day and model: `cost`, `tokens` (`promptTokens + completionTokens`; prompt includes cache reads and writes), `requests`.
5. **Run link:** a curate subagent's first record names `.cache/curate/<run>/` (verified 221 of 221), so its rows carry that run.
   In the orchestrator's main transcript the window opens at the `curate prep` line `run <id> <project>: N units` and closes at the last record naming `<id>`; those messages get agent `orchestrator` and are shown in their own column, not in per-note ratios, because the user may do other work inside the window.
6. **Retrieval surfaces, one owner:** `surfaceOf(toolUse, bank)` in the ingest module maps a call to a surface: SessionStart attachments by `bank.mjs" context <sub>`; Bash commands containing `bank.mjs" search|recent` anywhere (they are often wrapped, e.g. `cd x && ...`); `Read` of `<bank>/knowledge/` (note read) or `<bank>/work/<p>/log/` (log read), with `<bank>` = `$MEMORY_BANK` realpath.
7. **Project:** from the record's `cwd` via `projectOf(cwd)` in `bin/paths.mjs`: `project(cwd)` when the checkout still exists (cached per cwd), else the folder before `/.worktrees/`, else the cwd basename.
8. **Ingest:** `bank cost` ingests first (incremental: transcripts by path+size+mtime, run dirs by newest file mtime, 9router from the last ingested day, re-reading that day).
   `SessionEnd` runs `bank cost --ingest --bg` (detached, quiet; no-op under `BANK_BG`), so history is kept before Claude Code cleans transcripts.
9. **Cache ignore, one owner:** `ensureCacheIgnored(bank)` in `bin/paths.mjs` writes `bank:.cache/.gitignore` (`*`); `curate-prep`, `search` and `cost` call it, so `bank sync` never commits the ledger.

### Estimated USD
- 9router gives an observed rate per model family per local day: `sum(cost) / sum(tokens)` (since 2026-10-29: about $0.48/Mtok sonnet, $0.89 opus, $0.38 haiku).
- Estimated USD of a usage row = (`in + cw + cr + out`) x the rate of its family on its day (nearest earlier day with traffic, else none); labelled "est. USD" everywhere, because the cache mix of one run differs from the day's average.
- Claude Code `cost-state` is not used: on the last record per session `hasUnknownModelCost` is true for 401 of 469 sessions, and its model keys are aliases.
  The `claude -p` `total_cost_usd` is kept as `reportedUsd` but not summed, for the same reason (`costBasis: "unknown"` in the captured result).

### Dashboard
- `bank cost [--days N] [--project p] [--html [--out <file>]] [--json] [--ingest] [--bg]`; default window 30 days.
- Terminal: totals, curate runs, agent x model, retrieval surfaces, USD by model (short tables).
- `--html`: writes `bank:.cache/cost/dashboard.html` (or `--out`), prints its path; data embedded as JSON with `<` escaped, rendered with `textContent` only; client-side project filter and column sort; no network, no npm.
- Sections: totals; curate runs (mode, units, logs, stubs, facts, lessons, drops, notes new/updated/skipped, drafts, applied/declined/vetoed, committed, tokens and est. USD by role, orchestrator separate, calls with unknown spend, est. USD per note written and per rule applied); agent x model (msgs, in, cache write, cache read, out, est. USD); by day; retrieval by surface (outputs, tokens, carried, read-through as a lower bound, est. USD); 9router USD by model and day (all 9router traffic on this machine, not only the bank); bank snapshot (per project: knowledge notes, rules, uncurated logs and stubs via `logs()`).

### Test and smoke plan
- Unit tests per module with inline fixtures: `cc-usage` (dedup, result, family), `cost-ledger` (latest generation per src, lock, compaction), ingest (subagent run link, orchestrator window, retrieval surfaces, compact boundary, 9router day rate), `runCounts` (new and old schema), `runAgent` rows on success and timeout, report and HTML escaping, CLI usage.
- Live smoke: `bank cost --ingest` then `bank cost` and `bank cost --html` on `~/bank`; the tables must show real runs, agents and models.

### Limits stated in the dashboard
- USD per run and per agent is an estimate from the 9router day rate; real USD exists only per model and day.
- Read-through is a lower bound of usefulness: an index row or snippet can answer without a Read.
- pi and opencode sessions are not ingested (no Claude Code transcript).
- History before the first ingest is limited to transcripts Claude Code still keeps.
- Forked transcripts repeat some message ids across files (measured 0.3% of output tokens); they are not deduplicated across files.

## Rejected
- 1A terminal table only: cannot drill down across run, agent, model and surface at once; kept as the default text output.
- 1C `bank ui` tab: needs the server running for read-only numbers and couples the cost code to `bin/serve.mjs`.
- A fixed price table: prices change; the 9router observed rate already prices the same tokens.
- Scan-only, no ledger: loses history after the 30-day cleanup.
- Claude Code `cost-state` USD per session: 85% of sessions flag unknown cost.

## Critic rounds

### Round 1 (options; sonnet reviewer, opus red-team)
Both: CHANGES; both chose 1B once capture is fixed.

| # | finding | verdict |
|---|---|---|
| S1, O3 | a second transcript parser duplicates `tools/session-audit.mjs` | applied: leaf `bin/cc-usage.mjs`, session-audit imports it |
| S2, O1 | usage repeats per content block; summing inflates ~3x | applied: dedup by `message.id` |
| O2 | USD is in 9router, not only `cost-state`; `cost-state` models are aliases | applied: `usd-day` from 9router, `usd-session` labelled |
| S3 | several `cost-state` lines per file; critic types split | applied: last per session; `agentLabel()` merges critics |
| S4 | `hasUnknownModelCost` flag | applied: `unknown` field |
| S5 | bg result fields unverified; failed calls lose spend | applied: verified on #194 fixture; failures recorded |
| S6 | manual run link broken (cited `agent-a66bc222c364528c2`) | dropped: that transcript is a `general-purpose` agent; 205/205 curate subagents name the run (opus confirmed 221/221) |
| S7, O6 | most run dirs partial or old schema | applied: `null` per missing file, `partial` flag |
| O7 | orchestrator window has no end for uncommitted runs | applied: last record naming the run |
| S8, O8 | useful% is a weak proxy; bank path must be `$MEMORY_BANK` | applied: renamed read-through, lower bound, prefix test |
| O4 | injected context is paid every turn | applied: `carried` column |
| S9 | bank-wide counts of facts, lessons, logs | applied: bank snapshot section |
| S10, O9 | ingest must beat the 30-day cleanup | applied: SessionEnd `cost --ingest --bg` |
| O5 | ledger could be committed by `bank sync` | applied: `ensureCacheIgnored()` one owner |
| S12, O10 | ingest state owner, HTML escaping, output path, key granularity | applied |
| S11 | "depends on #193/#195" is stale, they are merged | dropped: merged into this branch only, still open on GitHub |

### Round 2 (proposal; sonnet reviewer, opus red-team)
Both: CHANGES, no blocker; both keep 1B.

| # | finding | verdict |
|---|---|---|
| S1, O3 | bg `modelUsage` keys are aliases (`tier-3`); haiku splits into two rows | applied: requested model recorded, `modelFamily()` groups names |
| S2, O4 | timeout or spawn error records nothing; `SIGKILL` leaves no result | applied: row with `ok: false`, null tokens, counted as unknown spend |
| S3, O5 | concurrent SessionEnd ingests race; ledger grows | applied: `mkdir` lock, skip when held, rewrite past 20 MB |
| O6 | last-row-per-key keeps rows whose key moved on re-parse | applied: `src` + `gen`, latest generation per source |
| S4 | project from the slug is lossy; bank-cache transcript dirs | applied: `projectOf(cwd)`; those dirs hold no transcripts, so no double count |
| S5, O7 | run-dir file names would get a private copy | applied: `runCounts()` in `curate-runs.mjs` |
| S6, O1 | rejecting USD per run was wrong: transcript models are real names, 9router gives a day rate | applied: est. USD section; rejection line replaced |
| O2 | `cost-state` unknown for 85% of sessions; bg `costBasis` unknown | applied: `usd-session` dropped; `reportedUsd` kept, not summed |
| S7 | orchestrator window inflates per-note ratios | applied: agent `orchestrator`, own column, out of ratios |
| O8 | `carried` recounts after compaction; it is cache-read | applied: stops at compact boundary, labelled |
| S8, O9 | proposal said `stub-claude.mjs` owns `subagentDir()` | applied: owner is `cc-usage.mjs` |
| S9 | result fixture not in-tree | applied: inline result object in `bin/cc-usage.test.mjs` |
| S10 | 9router USD is machine-wide | applied: labelled "all 9router traffic" |
| S11 | retrieval match rule needs one owner; commands are wrapped | applied: `surfaceOf()` matches anywhere in the command |
| S12 | no test and smoke plan | applied: section added |
| O11 | 9router days are UTC, transcript days local | applied: local day for both |
| O10 | fork copies repeat message ids across files | dropped: 0.3% of output tokens; a cross-file id set would have to persist across incremental ingests; stated in Limits |
