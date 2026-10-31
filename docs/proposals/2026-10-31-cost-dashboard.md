# Proposal: cost dashboard for curate and retrieval

- **Status:** design (critic round 2)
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
1. **Usage parser, one owner:** new leaf `bin/cc-usage.mjs` owns the Claude Code usage rules: `usageByMessage(records, keep?)` (dedup by `message.id`, max per counter), `resultUsage(json)` (the `claude -p --output-format json` result: tokens, `total_cost_usd`, model from `modelUsage`), `agentLabel(agentType)` (`luna-bank:critic` and `critic` both show as `critic`; plugin prefix stripped).
   `tools/session-audit.mjs` imports `usageByMessage` instead of its private copy.
   `bin/stub-claude.mjs` exports `subagentDir()`, the one owner of the `<stem>/subagents/` layout.
2. **Background runs:** `runAgent` returns `resultUsage()` fields on success and failure; `curate-bg-run.mjs` appends one row per call (role, ok, model, tokens, usd, ms) to `<run>/agents.jsonl`, owned by `bin/curate-runs.mjs` (`appendAgentRow`, `readAgentRows`).
3. **Ledger:** `bank:.cache/cost/ledger.jsonl`, one owner `bin/cost-ledger.mjs` (path, row kinds, append, read with last-row-per-`key` wins, ingest state `bank:.cache/cost/seen.json`).
   Rows hold numbers, ids, agent types, model names, run ids, surface names and project names, never prompt or tool text, so there is nothing to redact.
   Row kinds and keys:
   - `usage` (key `<session>/<agent-id|main>|<model>|<run>`): `day`, `project`, `session`, `agent`, `model`, `run` (or empty), `msgs`, `in`, `cw`, `cr`, `out`.
   - `retrieval` (key `<session>/<agent-id|main>|<surface>`): `surface` (`context glossary|protocol|rules|index`, `search`, `recent`, `note read`, `log read`), `n`, `tok` (`tokenCost(bytes)` from `bin/tokens.mjs`), `carried` (tok x assistant messages after the output, a measure of context carried on later turns), `shown`, `readThrough` (index rows and search hits whose note the same session later Read).
   - `curate` (key `<run>`): counts from the run dir, `null` where the file is missing, `partial: true` when the run predates the current schema.
   - `usd-day` (key `<day>|<model>`): 9router `cost`, `promptTokens`, `completionTokens`, `requests`.
   - `usd-session` (key `<session>`): last `cost-state` per session: `usd`, `unknown` (`hasUnknownModelCost`), `models` (alias keys as written).
4. **Run link:**
   - A curate subagent's first record names `.cache/curate/<run>/` (verified: 205 of 205 curate subagent transcripts), so its usage row carries that run.
   - In the orchestrator's main transcript, the window opens at the `curate prep` result line `run <id> <project>: N units` and closes at the last record naming `<id>`; messages inside it carry `run=<id>` with agent `main`.
   - Background runs have no orchestrator; their rows come from `agents.jsonl`.
5. **Ingest:** `bank cost` ingests first (incremental: transcripts by path+size+mtime, run dirs by newest file mtime, 9router from the last ingested day, re-reading that day); a changed file is re-parsed whole and its rows re-appended.
   `SessionEnd` runs `bank cost --ingest --bg` (detached, quiet; no-op under `BANK_BG`), so history is kept before Claude Code cleans transcripts.
6. **Cache ignore, one owner:** `ensureCacheIgnored(bank)` in `bin/paths.mjs` writes `bank:.cache/.gitignore` (`*`); `curate-prep`, `search` and `cost` call it (today two private copies), so `bank sync` never commits the ledger.

### Dashboard
- `bank cost [--days N] [--project p] [--html [--out <file>]] [--json] [--ingest] [--bg]`; default window 30 days.
- Terminal: totals, curate runs, agent x model, retrieval surfaces, USD by model (four short tables).
- `--html`: writes `bank:.cache/cost/dashboard.html` (or `--out`), prints its path; data embedded as JSON with `<` escaped, rendered with `textContent` only; client-side project filter and column sort; no network, no npm.
- Sections: totals; curate runs (mode manual/background, units, logs, stubs, facts, lessons, drops, notes new/updated/skipped, drafts, applied/declined/vetoed, committed, tokens by role, tokens per note written, per rule applied, per claim); agent x model (msgs, in, cache write, cache read, out); by day; retrieval by surface (outputs, tokens, carried, read-through as a lower bound); USD (9router per model per day; Claude Code session USD with unknown-cost flag); bank snapshot (per project: knowledge notes, rules, logs, stubs, uncurated logs).

### Limits stated in the dashboard
- USD is not per run or per agent: 9router has no session link and `cost-state` uses aliases; the page shows tokens per run and USD per model/day separately.
- Read-through is a lower bound of usefulness: an index row or snippet can answer without a Read.
- pi and opencode sessions are not ingested (no Claude Code transcript).
- History before the first ingest is limited to transcripts Claude Code still keeps.

## Rejected
- 1A terminal table only: cannot drill down across run, agent, model and surface at once; kept as the default text output.
- 1C `bank ui` tab: needs the server running for read-only numbers and couples the cost code to `bin/serve.mjs`.
- A price table to turn tokens into USD per run: prices change and alias model names would be guessed.
- Scan-only, no ledger: loses history after the 30-day cleanup.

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
