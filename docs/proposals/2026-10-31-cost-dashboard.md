# Proposal: cost dashboard for curate and retrieval

- **Status:** implemented (critic round 8)
- **Date:** 2026-10-31
- **Goal (user's words, Vietnamese):** "Bắt cost visible cho cost mỗi curate, retrieval: có dashboard; bắt nhiều signal (bao nhiêu fact, nhiêu lesson, nhiêu log,...); by agent, critic, model,...; kêu critic nhiều vòng để tìm ra phương án tốt nhất cho dashboard; và chạy implement luôn; không hỏi lại."
  English: make the cost of every curate run and of retrieval visible in a dashboard; capture many signals (how many facts, lessons, logs, ...); break down by agent, critic, model, ...
- **Backlog:** `cost-dashboard-for-curate-and-retrieval-by-agent-model-signa`.
- **Depends on (unmerged, merged into this branch):** PR #193 (`bin/tokens.mjs`, the `~Nt` estimator), PR #195 (background curate: `bin/curate-bg-*.mjs`, `bin/curate-runs.mjs`, run `status.json`).
  PR #194 is not needed: its `eval/tokens.mjs` `est()` is the same chars/4 rule as `bin/tokens.mjs` `tokenCost()`; this feature imports `bin/tokens.mjs` only.

## Problem

No place shows what a curate run or a retrieval costs, or what it produced.
- Token usage exists only inside Claude Code transcripts (`$CLAUDE_CONFIG_DIR` or `~/.claude`, then `projects/<cwd-slug>/<session>.jsonl`), as `message.usage` (`input_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`, `output_tokens`) and `message.model` on assistant records.
  One API message is split into several records (one per content block) that repeat the same `usage`: the corpus has about 96k assistant records but about 58k unique `message.id`s (about 1.7x), so usage must be counted once per `message.id` (max per counter, as `tools/session-audit.mjs:66-67` already does).
  Subagents write `<session>/subagents/agent-<id>.jsonl` with a sibling `agent-<id>.meta.json` holding `agentType` (types seen: `general-purpose`, `implementer`, `luna-bank:critic`, `critic`, `Explore`, `curate-writer`, `curate-extractor`, `curate-dedup`, `curate-drafter`, ...).
  Measured: about 2,870 transcript files, 1.9 GB; a full parse takes about 6 s CPU but about 45 s wall time (disk), so only the first ingest is slow.
- `tools/session-audit.mjs` already parses usage per message id and per subagent type, but prints a one-off report: no history, no curate-run join, no retrieval surfaces.
- USD sources, neither linked to a curate run:
  - 9router `~/.9router/db/data.sqlite` table `usageHistory` (`timestamp`, `model`, `promptTokens`, `completionTokens`, `cost`, `tokens` JSON with `cached_tokens` and `cache_creation_input_tokens`): real model names, one row per request, no session id (`meta` is `{}`); read today by `tools/session-audit.mjs:251-257`.
    A request still joins to its transcript message: on 2026-10-30, 1,585 of 1,593 Claude messages match a 9router row exactly on (`completionTokens` = `output_tokens`, `promptTokens` = `input + cache write + cache read`, timestamp within 2 minutes); Gemini messages match on output tokens and time (175 of 175), their prompt count differing by a constant 2,000.
    That day is the best one measured: on 2026-10-20, 3,107 of 3,410 Claude messages match (91%); one session alone has 68 sonnet messages with no 9router row, so some traffic did not go through 9router.
    `usageHistory` starts on 2026-10-16; older messages have no 9router row and no rate.
  - Claude Code `cost-state` records in main transcripts (`totalCostUSD`, `modelUsage`, `hasUnknownModelCost`): several per file (the last one per session is current), model keys are often aliases (`tier-1`, `tier-3`), and `hasUnknownModelCost` can be true.
- Background curate agents run with `--no-session-persistence`, so they leave no transcript; `runAgent` keeps only `total_cost_usd` (`bin/curate-bg-agent.mjs`), and a failed or timed-out call records nothing.
  The `claude -p --output-format json` result carries `usage` and `modelUsage` (verified on the captured fixture `eval/fixtures/stream-tiny.jsonl` of PR #194).
- Curate outcome counts exist per run dir `bank:.cache/curate/<run>/` (`units.json`, `claims-fact.json`, `claims-lesson.json`, `drops.json`, `writer/manifest.json`, `drafts.json`, `apply.json`, `committed.txt`), but most of the 31 real run dirs are partial or use the older schema (only 3 have `claims-fact.json`; 12 have `committed.txt`).
- Retrieval: SessionStart hook output is in main transcripts as `attachment` `{type: 'hook_success', hookEvent: 'SessionStart', command, stdout}`; `bank search`/`bank recent` outputs are Bash `tool_result`s; note and log reads are `Read` calls under `$MEMORY_BANK`. PR #193 tags rows with `~Nt` but nothing sums them per session.
- Claude Code deletes transcripts after `cleanupPeriodDays` (default 30), so a scan-only report loses history.

## Decision

Option 1B: an append-only ledger in the bank cache, filled by an incremental ingest, rendered as a terminal summary by `bank cost` and as one self-contained HTML page by `bank cost --html`.

### Capture
1. **Usage parser, one owner:** leaf `bin/cc-usage.mjs` owns the Claude Code usage rules: `projectsDir()`, `subagentDir()` (the `<stem>/subagents/` layout), `usageByMessage(records, keep?)` (dedup by `message.id`, max per counter), `resultUsage(json)` (the `claude -p --output-format json` result), `agentLabel(agentType)` (`luna-bank:critic` and `critic` both show as `critic`) and `modelFamily(name)` (`claude-haiku-5-5`, the dated `claude-haiku-4-5-20251001` and `haiku` all map to `haiku`; variants such as `claude-opus-5-5-low` and other vendors stay as written); the report groups model rows by it.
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
   - `usage`: `day` (local), `project`, `session`, `agent` (`main`, `orchestrator` or the subagent label), `model`, `run` (or empty), `msgs`, `joined` (messages matched to a 9router request), `in`, `cw`, `cr`, `out`, `usd` (joined), `usdEst`, `unpriced`; background rows add `bg: true`, `calls`, `failed`, `unknown`, `budgetBound`, `ms`, `reportedUsd`, and their `msgs` counts the calls that returned tokens.
     Claude Code's local `<synthetic>` messages (no API call) are skipped.
   - `retrieval`: `surface`, `n`, `tok` (`tokenCost(bytes)` from `bin/tokens.mjs`), `carried` (tok x assistant messages after the output until the next compact boundary; mostly cache-read tokens), `shown`, `readThrough`.
   - `curate`: the `runCounts()` result plus `project`, `mode` (manual or background), `day`.
   - `usd-day`: 9router per local day and model: `cost`, `tokens` (`promptTokens + completionTokens`; prompt includes cache reads and writes), `requests`.
     The joined share is computed when the dashboard reads (sum of `usage.usd` over `usd-day.cost`), never stored, because one incremental ingest sees only the changed transcripts.
5. **Run link:** a curate subagent (`curate-extractor`, `curate-writer`, `curate-drafter`, and the retired `curate-dedup` of older runs) names `<bank>/.cache/curate/<run>/` in its first records, so its rows carry that run; only a curate agent links, because other agents name run dirs too (one `general-purpose` measurement agent, $0.98), and only a run dir under the bank's own roots links, because smoke-test agents name runs in scratch banks (27 of 248 subagents that name a run dir); the report treats usage naming a run with no run dir in this bank as ordinary session usage.
   In the orchestrator's main transcript the window opens at the `curate prep` line `run <id> <project>: N units` and closes at the last record naming `<id>`; those messages get agent `orchestrator` and are shown in their own column, not in per-note ratios, because the user may do other work inside the window.
6. **Retrieval surfaces, one owner:** `surfaceOf(toolUse, bank)` in the ingest module maps a call to a surface: SessionStart attachments by `bank.mjs" context <sub>`; Bash commands with `bank.mjs search|recent|context <sub>` anywhere (they are often wrapped, e.g. `cd x && ...`) or a `bank` command word at the start of a command (`bank search`, not `rg bank search`), a Bash `context <sub>` (skills, curate agents) being its own surface `context <sub> (bash)`; `Read` of `<bank>/knowledge/` (note read) or `<bank>/work/<p>/log/` (log read), with `<bank>` = `$MEMORY_BANK` realpath.
7. **Project:** from the record's `cwd` via `projectOf(cwd)` in `bin/paths.mjs`: `project(cwd)` when the checkout still exists (cached per cwd), else the folder before `/.worktrees/`, else the cwd basename.
8. **Ingest:** `bank cost` ingests first (incremental: transcripts by path+size+mtime, run dirs by newest file mtime, 9router from the last ingested day, re-reading that day), printing progress to stderr on a long first ingest.
   Only conversation records (`user`, `assistant`, `attachment`) count as retrieval; `api-request-blob` and `queue-operation` records repeat message content without a timestamp.
   `seen.json` carries the parse-rule version `PARSE_V`; a change re-reads every source still present (rows of transcripts Claude Code already cleaned keep the old rule); entries of deleted transcripts leave `seen.json`, unless the listing is empty (an ingest under another `CLAUDE_CONFIG_DIR`).
   When another ingest holds the lock, `bank cost` renders from the ledger and prints `ingest running elsewhere; data as of <time>`.
   `SessionEnd` runs `bank cost --ingest --bg` (detached, quiet; no-op under `BANK_BG`), so history is kept before Claude Code cleans transcripts.
9. **Cache ignore, one owner:** `ensureCacheIgnored(bank)` in `bin/paths.mjs` writes `bank:.cache/.gitignore` (`*`); `curate-prep`, `search` and `cost` call it, so `bank sync` never commits the ledger.

### USD
- **Joined USD (real):** the ingest joins each deduplicated transcript message to one 9router request (`joinRouter()` in `bin/router-usage.mjs`, one owner of the rule): same `completionTokens` as `output_tokens`, not already taken, and either an exact `promptTokens` = `input + cw + cr` within 2 minutes or a prompt within 2,500 tokens within 30 seconds (Gemini prompts differ by a constant 2,000, so a relative tolerance drops short Gemini prompts); the exact prompt wins, then the smallest gap, then the nearest time.
  The request's `cost` is added to the usage row's `usd`.
  The taken set is per transcript: across transcripts the join is stateless, so an incremental re-parse of one file joins as it did before; two transcripts can claim one request only when both have a message with the same output tokens and a near prompt within the window; such a double join is stated in Limits, not detected (a share above 100% would need the overlap to exceed all unjoined 9router traffic of that day).
- **Estimated USD (fallback):** a message with no match (and every background row, which has no per-message record) gets tokens x the rate of its price family pooled over the 7 days ending on its day (`sum(cost) / sum(prompt + completion)` from 9router); it goes to `usdEst`, labelled "est." everywhere.
  The price family is `priceFamily()` in `bin/router-usage.mjs`: `modelFamily()`, plus `gemini-<version>-<name>-<variant>` names without the variant, because transcript Gemini names (`gemini-3.8-flash-n`, `gemini-4-argon-trial`) never appear in 9router (`gemini-3.8-flash-medium`, `gemini-4-argon-high`).
- **Row total:** USD shown per row is `usd + usdEst`, with the estimated share beside it.
  The estimate is biased by cache mix, either way: measured haiku real/estimate is 3.24x at cache read below 50%, 1.39x at 50-90% and 0.63x at 90% and above, so a fresh-context call is under-estimated and a cache-heavy one over-estimated.
- **Unpriced tokens:** tokens with neither a match nor a rate are counted in `unpriced` and shown next to every USD total, never dropped silently.
- **Background calls with no result:** spend is unknown; the dashboard shows the count and its upper bound (the role's `--max-budget-usd`).
- **Runs with no usage rows:** a background run from before `agents.jsonl`, or a manual run whose transcripts were cleaned, shows `-` for tokens, USD and ratios, never $0.
- **No 9router DB:** the ingest skips the join and the rates; USD shows `n/a`, tokens stay. The bank reads the file only if present (as `tools/session-audit.mjs` does); it adds no dependency.
- Claude Code `cost-state` is not used: on the last record per session `hasUnknownModelCost` is true for 401 of 469 sessions, and its model keys are aliases.
  The `claude -p` `total_cost_usd` is kept as `reportedUsd` but not summed, for the same reason (`costBasis: "unknown"` in the captured result).

### Dashboard
- `bank cost [--days N] [--project p] [--html [--out <file>]] [--json] [--ingest [--bg]] [--no-ingest]`; default window 30 days.
- Terminal: totals, curate runs, agent x model, retrieval surfaces, USD by model (short tables).
- `--html`: writes `bank:.cache/cost/dashboard.html` (or `--out`), prints its path; data embedded as JSON with `<` escaped, rendered with `textContent` only; client-side project filter and column sort; no network, no npm.
- Sections: totals (USD real + est., est. share, unpriced tokens, joined share and match rate per model); curate runs (mode, units, logs, stubs, facts, lessons, drops, notes new/updated/skipped, drafts, applied/declined/vetoed, committed, tokens and est. USD by role, orchestrator separate, calls with unknown spend, est. USD per note written and per rule applied); agent x model (msgs, in, cache write, cache read, out, est. USD); by day; retrieval by surface (outputs, tokens, carried, read-through as a lower bound; tokens only, no USD: an output is paid inside the next message's prompt with that message's cache mix, so any per-surface USD would be a guess); 9router USD by model and day (all 9router traffic on this machine, not only the bank); bank snapshot (per project: knowledge notes, rules, uncurated logs and stubs via `logs()`).

### Test and smoke plan
- Unit tests per module with inline fixtures: `cc-usage` (dedup, result, family), `cost-ledger` (latest generation per src, lock, compaction), ingest (subagent run link, orchestrator window, retrieval surfaces, compact boundary, 9router day rate), `runCounts` (new and old schema), `runAgent` rows on success and timeout, report and HTML escaping, CLI usage.
- Unit tests for `joinRouter()`: exact match, near match, Gemini offset under a 20k prompt, time windows (exact and near), one request taken once, no DB; `priceFamily()` on Gemini and Claude names.
- Live smoke: `bank cost --ingest` then `bank cost` and `bank cost --html` on `~/bank`; the tables must show real runs, agents, models and joined USD, and the match rate per model on several days.
  No real run has `agents.jsonl` yet (background curate is unmerged), so the smoke shows manual runs only; background rows are covered by unit tests.

### Limits stated in the dashboard
- USD per message is real when joined to a 9router request; unmatched messages and background calls are estimates (labelled), and unpriced tokens are counted.
- Read-through is a lower bound of usefulness: an index row or snippet can answer without a Read.
- Bash calls through a shell variable (`B=.../bank.mjs; node $B search`) are not counted as retrieval (since 10-24: 43 missed against 202 counted `search` calls).
- pi and opencode sessions are not ingested (no Claude Code transcript).
- History before the first ingest is limited to transcripts Claude Code still keeps.
- Forked transcripts repeat some message ids across files (measured 0.3% of output tokens); they are not deduplicated across files, and two such copies can join one 9router request twice.
- 9router history starts on 2026-10-16; messages before it are unpriced. The dashboard shows the earliest priced day of the whole ledger, whatever the window.
- Not all traffic goes through 9router (2026-10-20: 91% of Claude messages matched); unmatched messages are estimated, and the match rate per model is shown.
- Background `--model haiku` resolves through the `tier-3` alias, which 9router may route to a Gemini fallback; an estimated haiku row may have run on another model.

## Rejected
- 1A terminal table only: cannot drill down across run, agent, model and surface at once; kept as the default text output.
- 1C `bank ui` tab: needs the server running for read-only numbers and couples the cost code to `bin/serve.mjs`.
- A fixed price table: prices change; 9router already prices each request.
- A day-average rate as the main USD source (round 2): 2-3x off for a run whose cache mix differs from the day's; kept only as the labelled fallback.
- Scan-only, no ledger: loses history after the 30-day cleanup.
- Claude Code `cost-state` USD per session: 85% of sessions flag unknown cost.

## Critic rounds

### Round 1 (options; sonnet reviewer, opus red-team)
Both: CHANGES; both chose 1B once capture is fixed.

| # | finding | verdict |
|---|---|---|
| S1, O3 | a second transcript parser duplicates `tools/session-audit.mjs` | applied: leaf `bin/cc-usage.mjs`, session-audit imports it |
| S2, O1 | usage repeats per content block; summing inflates it (measured later: ~1.7x) | applied: dedup by `message.id` |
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

### Round 3 (proposal; sonnet reviewer, opus red-team)
Both: CHANGES. Opus raised one blocker.

| # | finding | verdict |
|---|---|---|
| O1 (blocker) | 9router requests join to transcript messages; the day-rate estimate is not needed | applied: `joinRouter()`, real USD per message; verified 1,585/1,593 Claude, 175/175 Gemini on 2026-10-30 |
| O2, S3 | the day rate is 2-3x off by cache mix and volatile on low-traffic days | applied: fallback only, pooled over 7 days, bias stated |
| O3, S2 | Gemini names differ from 9router; unpriced tokens vanish from totals | applied: Gemini joined on output tokens + time; `unpriced` column |
| O4 | `modelFamily` folds `claude-opus-5-5-low` and other variants into `opus` | applied: only exact `claude-<family>-<n>-<n>` and bare aliases fold |
| S1 | "full scan about 6 s" is CPU; wall time is about 45 s | applied: corrected; progress on first ingest |
| S4 | no-DB behaviour unstated; external tool needs an ADR | applied: no DB means USD `n/a`; ADR part dropped: reading an optional local file adds no dependency, as `tools/session-audit.mjs` already does |
| S5 | a skipped ingest renders stale data silently | applied: "ingest running elsewhere; data as of" line |
| S6 | failed calls have an upper bound | applied: count plus `--max-budget-usd` bound |
| O4 (second half) | a token-reconciliation view would need the all-traffic label | dropped: no such view is planned |
| S7 | unverified premises listed | no change: 221/221 was verified by opus in round 2 |

### Round 4 (proposal; sonnet reviewer, opus red-team)
Both: CHANGES. Opus raised two blockers, verified by replaying the written join rule on real transcripts and the 9router db.

| # | finding | verdict |
|---|---|---|
| O2 (blocker), S1 | a 10% prompt tolerance drops Gemini messages under a 20k prompt (2026-10-20: 223 of 2,369) | applied: absolute tolerance 2,500 tokens; test with a 17k Gemini prompt |
| O3 (blocker), S2 | `modelFamily()` keeps Gemini names, which never appear in 9router, so the fallback never prices Gemini | applied: `priceFamily()` drops the last word of a Gemini name |
| O5, S3 | `usd-day.joined` is partial under incremental ingest; the taken set is per ingest | applied: joined share computed at read; taken set per transcript, stateless across files, overlap visible as a share above 100%; persisting taken ids dropped: it would tie every re-parse to every other file's state |
| O4 | 99.5% match comes from one good day (2026-10-20: 91%) | applied: stated in Problem and Limits; match rate per model in the dashboard and the smoke |
| O6 | a 2-minute window lets small near matches mis-join | applied: near matches within 30 s; exact within 2 min |
| O7 | `--model haiku` may run on a Gemini fallback through `tier-3` | applied: stated in Limits |
| O8, S4 | 9router starts on 2026-10-16 | applied: Limits, earliest priced day shown |
| S5 | retrieval USD has no formula | applied: retrieval in tokens only, reason stated |
| S6 | row total unstated | applied: `usd + usdEst` with the estimated share |
| O1 | exact-match counts confirmed | no change |

### Round 5 (proposal and first implementation; sonnet reviewer, opus red-team)
Both: CHANGES, no blocker.

| # | finding | verdict |
|---|---|---|
| S1 | dedup numbers wrong (94k/31k) | applied: 96k records, 58k ids, ~1.7x |
| S2 | dated model ids (`claude-haiku-4-5-20251001`) do not fold | applied: `modelFamily()` accepts an 8-digit date suffix; test |
| S3 | `<synthetic>` messages counted as a model | applied: skipped; test |
| S4 | doc drift: bare `bank` word, `context <sub>` via Bash, bg `msgs` and `bg` fields | applied: Capture text updated |
| O1 | "estimate is a lower bound" is wrong; the bias goes either way | applied: measured ratios per cache-read band stated |
| O2 | "overlap visible above 100%" cannot fire | applied: claim removed; double join stated in Limits (0.3% fork overlap) |
| O3 | a background run without `agents.jsonl` shows $0 | applied: `-` and null ratios when no usage rows; dashboard note says why |
| O4 | the smoke cannot show background usage | applied: stated in the smoke plan |
| O5 | `context <sub>` run from Bash is not a surface | applied: `context <sub> (bash)` |
| O6 | `docs/map.md` and the SessionEnd hook tests lag the new hook | applied: map, specs and hook tests updated |
| O7 | the `BANK_BG` no-op is untested | applied: CLI test |
| live smoke | `?` day retrieval rows; orchestrator window never found; stale rows after a parser fix | applied: conversation-record filter, prep-line regex on raw JSON, `PARSE_V` re-parse |

### Round 6 (proposal and implemented diff; sonnet reviewer, opus red-team)
Both: CHANGES, no blocker.

| # | finding | verdict |
|---|---|---|
| O1 | any subagent naming a run dir counts as curate cost, including smoke agents on scratch banks (run `20261030-185206`: $0.96 of $1.68) | applied: run link only under the bank's roots; report unlinks runs with no run dir in this bank; `PARSE_V` 3 |
| S1 | a failed first background call sets the role's model to `?`, so its tokens go unpriced | applied: a null model is the requested `BG_MODEL`; test with a failed first call |
| S2 | rows with day `?` pass every window filter | applied: a row needs a date day |
| S3, O8 | `snapshot()` ignores the injected bank | applied: `snapshot(bank)`, `logs(p, bank)`; test |
| O2 | `context 2>/dev/null` becomes surface `context 2 (bash)` | applied: sub-command must start with a letter; test |
| O3 | calls through a shell variable are missed | applied: stated in Limits (43 of 245) |
| O4 | `context index (bash)` never lists shown notes | applied: shown parsed for both; test |
| O5 | `PARSE_V` cannot re-read cleaned transcripts | applied: wording "every source still present" |
| O7 | `readRouter(sinceIso)` parameter unused | applied: parameter removed |
| O9 | `seen.json` keeps deleted transcripts forever | applied: pruned each ingest; test |
| S4 | `priceFamily` strips a bare Gemini name | applied: only `gemini-<v>-<name>-<variant>`; test |
| S5, O6 | Status round, stray `,;` | applied |
| S6, O10 | flaky `recent` and `curate-pure` tests under load | not in this diff: both depend on `project()`'s 2 s git timeout, which the parallel `eval-token-cost-1031` branch is raising; rerun passes |

### Round 7 (proposal and implemented diff; sonnet reviewer, opus red-team)
Both: CHANGES, no blocker.

| # | finding | verdict |
|---|---|---|
| S1 | model rows split one model in two: background `haiku` and transcript `claude-haiku-5-5` | applied: the report groups model rows by `modelFamily()`; test |
| S2 | a bank path given with a trailing `/` never links a run | applied: roots lose trailing slashes; test |
| S3 | the USD section says Gemini names lose "their last word", the code folds only `gemini-<version>-<name>-<variant>` | applied: wording |
| S4 | two takers reclaiming one stale `dirLock` can both win | applied: comment; ingest is safe to repeat (latest gen per source wins) |
| run | `adapters/opencode` "global rules over 10k" failed once at load average 66 (the adapter's 5 s `bank` spawn timeout) | not in this diff: owned by backlog item `opencode-adapter-and-git-child-timeouts-drop-context-under-l`; rerun passes |
| O1 | a non-curate subagent naming a run dir is counted as curate cost (a `general-purpose` measurement agent, $0.98 on run `20261024-223638`) | applied: only `ROLES` agents link; `PARSE_V` 4 |
| O2 | the run-link test has no non-curate agent under this bank | applied: test |
| O3 | By day and Totals curate USD include the orchestrator, the runs table excludes it, with no note | applied: both notes say "agents + orchestrator" |
| O4 | proposal Gemini wording | applied with S3 |
| O5 | a run with no usage shows `-` for USD but `0` for unknown | applied: `-`; test |
| O6 | an ingest under another `CLAUDE_CONFIG_DIR` (eval) lists no transcript and empties `seen.json` | applied: an empty listing prunes nothing; test |

### Round 8
Started on the round 7 fixes; the user then ordered "No more critic or review rounds from now" and "fix everything known in one last pass". Both results arrived after that order; their findings were applied in that last pass, with no further round.

| # | finding | verdict |
|---|---|---|
| O1 | the retired `curate-dedup` agent's usage ($1.95 over 5 runs) is not linked after the round 7 agent filter | applied: `curate-dedup` links; `PARSE_V` 5; test |
| S1 | "9router priced from" shows the window start, not the history start; a window with no 9router day shows USD n/a | applied: earliest priced day from the whole ledger; test |
| S2 | `cost --no-ingest --html` on a bank with no cost dir crashes with ENOENT | applied: the report creates the cost dir; test |
| S3 | Status still says round 7 | applied |
