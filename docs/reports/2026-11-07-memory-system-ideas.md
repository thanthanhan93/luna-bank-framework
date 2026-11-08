# Ideas from other memory systems for Luna Bank

Date: 2026-11-07.
Goal (user): "Tôi muốn tìm ý tưởng dựa trên các memory system khác để cải thiện Luna Bank" - find ideas from other memory systems to improve Luna Bank.
Backlog item: `chore-memory-system-ideas-report`.

## Sources and evidence tags

- Bank reports: `work/luna-bank-framework/docs/2026-11-04-memory-systems-mechanics-report.md`, `work/luna-bank-framework/docs/2026-11-04-memory-derive-entities-report.md`, `work/luna-bank-framework/docs/2026-10-27-signet-hermes-memory-comparison-report.md`.
- Bank knowledge notes: `knowledge/global/{agentmemory,claude-mem,hindsight-memory-mechanics,mem0,openviking-context-db-internals,signet-memory-mechanics,memory-frameworks-comparison}.md`.
- Repos read this run: local clones of rohitg00/agentmemory and vectorize-io/hindsight; getzep/graphiti, langchain-ai/langmem, WujiangXu/A-mem, basicmachines-co/basic-memory via raw GitHub files.
- Docs read this run: https://docs.letta.com/guides/agents/architectures/sleeptime, https://code.claude.com/docs/en/memory.
- Two researcher agents gathered the ideas (sonnet); two thinker agents ranked them (sonnet and opus); the main session re-checked the Luna-side claims cited below.
- Tags: [code-read] = source file opened this run; [doc] = vendor docs or an earlier bank report; [measured] = number produced this run; [vendor-claim] = self-reported by the vendor, not used for ranking.

## Measured baseline

Search eval on `eval/search-queries*.jsonl`, n=102 scored queries, k=5, run by the opus thinker this run [measured]:

| Mode | recall@5 | hit@1 |
|---|---|---|
| hybrid (FTS5 + bge-m3, RRF) | 0.75 | 0.50 |
| sem | 0.72 | 0.50 |
| fts | 0.55 | 0.43 |
| rg | 0.50 | 0.31 |

- Hybrid recall@20 is 0.80, so recall@5 has about 5pp of headroom.
- Search returns hits for 9 of 9 negative queries, so it has no absence signal; `bin/feature/search.mjs:14` states `MIN_COS` cannot separate positives from negatives.
- 23 of 123 expected paths in the fixtures are missing or invalidated (12 missing + 11 invalidated) [measured, verified by the reviewer].
- Of 31 hybrid misses, 10 expect gone or invalidated notes, 3 expect notes that moved scope, and 18 are real ranking misses [measured, verified by the reviewer].

## Ranked ideas

Ranking follows the opus thinker; the main session verified its Luna-side code claims.

### Step 0. Repair the search eval fixtures

- Source: none outside; it is the precondition for judging every retrieval idea below.
- Luna today: `eval/search-queries*.jsonl` expect paths that no longer exist or are invalidated (23 of 123 paths, see Measured baseline) [measured].
- Gain: rankings and reranker spikes are measured against live notes, not rotten fixtures.
- Cost/risk: low; dropping rows shrinks an already small set.
- Size: S.
- First step: re-point or drop the rows whose expected path is missing or carries `invalid_at`, then re-baseline the table above.
- Changes the rank: none; every retrieval measurement depends on it.

### 1. Propose-only neighbour check at write time, fed by the uncollapsed INDEX

- Source: Hindsight consolidator compares a new item to its nearest neighbours and answers merge or keep, defaulting to keep on a bad reply (`hindsight-api-slim/hindsight_api/engine/consolidation/consolidator.py:168-212`) [code-read].
- Source: Graphiti resolves contradictions at write time and invalidates the older edge (`graphiti_core/utils/maintenance/edge_operations.py:715-785`) [code-read].
- Source: A-Mem shows a new note its 5 nearest neighbours and suggests links or neighbour updates (`memory_layer.py:757-832`) [code-read].
- Luna today: `bin/feature/curate/inputs.mjs:24` writes `index.txt` from `indexOutput`, which collapses to one clipped line per scope when rows exceed `INDEX_MAX` (`bin/feature/context.mjs:73,79`).
- Luna today: the writer's `dup-note` skip reason relies on that `index=` input (`agent-skills/user-invoked/curate/agents/curate-writer.md:29`), so it sees slugs, not summaries, once the bank is over the cap.
- Distinction from idea 2: idea 1's first step feeds the curate writer the uncollapsed INDEX (`index.txt`, writer input); idea 2 changes the INDEX shown at SessionStart (session context).
- Both fix the same collapse at `bin/feature/context.mjs:79` for different readers.
- Gain: the writer can see which existing note a new fact duplicates, updates or contradicts, instead of relying on a witnessed `CORRECTS` line.
- Cost/risk: one extra search per fact claim; any label stays a proposal, since knowledge changes only via /curate approval or user order.
- Size: S for the uncollapsed input, M for neighbours.
- First step: write the uncollapsed `indexRows(proj).all` to `index.txt` (S).
- Second step: add `neighbours.json` with the top-5 search hits per fact claim; the writer labels each new, update, merge or supersede, defaulting to new on a bad reply, and the user approves (M).
- Changes the rank: run transcripts showing the writer already reads note bodies would drop it.

### 2. INDEX keeps a priority order instead of collapsing everything

- Source: agentmemory injects pinned slots first at SessionStart and PreCompact (`src/functions/context.ts:71-88`) [code-read]; Signet uses a `critical:` prefix [doc].
- Luna today: over `INDEX_MAX`=120 rows, `indexOutput` collapses every scope to a slug list (`bin/feature/context.mjs:73,79`); live global notes alone (141) [measured, verified by the reviewer] exceed the cap, so SessionStart shows no summaries.
- Distinction from idea 1: idea 2 changes the INDEX shown at SessionStart (session context); idea 1's first step feeds the curate writer the uncollapsed INDEX (`index.txt`, writer input).
- Both fix the same collapse at `bin/feature/context.mjs:79` for different readers.
- Gain: the agent sees summaries for the notes most likely to apply, which is the INDEX's purpose.
- Cost/risk: an order key must be chosen; harm from collapse is inferred, not measured.
- Size: S.
- First step: over the cap, keep all current-project rows in full, fill the rest with global rows in a declared order, and collapse only the remainder.
- Changes the rank: a live eval A/B on KNOWLEDGE questions showing equal pass rates with collapsed and full INDEX would drop it.

### 3. `superseded_by:` beside `invalid_at`

- Source: agentmemory memories carry `supersedes`, `isLatest`, `forgetAfter`, and a `contradicts` edge type (`src/types.ts:149-153,324`) [code-read].
- Source: Graphiti keeps `valid_at`/`invalid_at` plus `expired_at` per edge [code-read].
- Luna today: `invalid_at` is a date with no pointer to a replacement; `CORRECTS` is free text in a log (`protocol/log.md:29`).
- Luna today: 108 note files in the bank carry `invalid_at` [measured, main-session count]; the thinker counts 98 of 131 project notes invalidated; its count of 8 pointing to a replacement is a thinker count, not reproduced (the reviewer's grep for superseded/replaced/moved-to found 0).
- Gain: search and readers can follow a dead note to the live one.
- Dependency: the writer-filled `superseded_by:` depends on idea 1's supersede label (blocked by idea 1's M step); a hand-filled field works without it.
- Note: the 3 eval misses on notes that moved scope are re-pointed by step 0, so they are not a gain of this idea.
- Cost/risk: a new optional frontmatter field and a `bank check` link lint; no backfill.
- Size: S-M.
- First step: add the optional field, have the writer fill it when idea 1 labels a claim supersede, and let search follow it to the live note.
- Changes the rank: a sample of 20 invalidated notes showing they are mostly "fact dead" rather than "fact replaced" would drop it.

### 4. Rerank the top-20 with a cross-encoder, MMR as a variant

- Source: Hindsight cross-encoder rerank with recency and temporal multiplicative boosts (`hindsight-api-slim/hindsight_api/engine/search/reranking.py:37-46`) [code-read].
- Source: Graphiti named rerankers RRF, MMR, cross-encoder, node-distance, episode-mentions (`graphiti_core/search/search_config_recipes.py:34-143`) [code-read].
- Source: Signet local mxbai-rerank-xsmall cross-encoder [doc].
- Luna today: RRF with k=60 and nothing after the merge (`bin/feature/search.mjs:13`); `MIN_COS` cannot separate positives from negatives (`bin/feature/search.mjs:14`).
- Gain: targets hit@1 (0.50) and the missing absence signal.
- Cost/risk: a model dependency; recall@5 can rise at most about 5pp; gains elsewhere are vendor claims.
- Size: M.
- First step: offline spike on the repaired eval, measuring hit@1 and negative-query precision only.
- Changes the rank: a hit@1 gain of 15pp or more would raise it.

### 5. Generated likely queries per note, indexed in FTS

- Source: Signet prospective hints, generated at write time [doc].
- Luna today: no equivalent; the 18 real ranking misses are mostly paraphrase, cross-language and exact-term misses (thinker analysis).
- Gain: recall on cross-language queries; measured `kind:cross-lang` recall@5 is FTS 0.00 and hybrid 0.71 (reviewer ran `node eval/search.mjs --k 5`) [measured].
- Hints mainly help the FTS channel; hybrid already reaches 0.71.
- Cost/risk: write-path cost per note; an LLM-written field nobody reviews.
- Size: M.
- First step: hand-write hints for the 18 missed notes, rerun the eval, and adopt a writer-emitted `aliases:` field only if they hit.
- Changes the rank: hand-written hints recovering fewer than 6 of 18 would reject it.

### 6. Per-turn recall on UserPromptSubmit, FTS only

- Source: Signet injects on entity or alias match per prompt [doc]; Hindsight and OpenViking inject on every prompt; mem0 on the first prompt only, at most 5 memories and 4000 chars [doc].
- Luna today: the hook exists (`hooks/hooks.json:97`) and runs `context-check` only; recall depends on the agent running `bank search`.
- Gain: covers a note that exists but nobody searched for.
- Cost/risk: per-turn tokens and latency; with the weak noise filter it may inject noise.
- Size: M.
- First step: count sessions in logs or transcripts where a matching note existed and no search ran.
- Changes the rank: a substantial count raises it; a weak noise filter after idea 4 parks it.

### 7. Background-curate triggers and review pass

- Tracked: `background-curate-outside-the-main-session`.
- Source: OpenViking auto-commit at 150000 tokens, 100 messages or 24 h idle; mem0 flush at 5 exchanges, idle or exit; Signet at 100k tokens or 6 h [doc].
- Source: Letta sleep-time agents trigger after N agent steps or on compaction, with an optional agent review pass before applying [doc].
- Source: LangMem debounced reflection (`src/langmem/reflection.py:255-279`) with inserts on and deletes off by default (`src/langmem/knowledge/extraction.py:196-235`) [code-read].
- Luna today: `/curate` runs only when the user starts it.
- Gain: removes "the user must remember to curate".
- Cost/risk: LLM spend; Letta applies without the user, which conflicts with Luna's approval gate, so any adoption stays propose-only.
- Size: L.
- Changes the rank: moves up if curate backlog lag (uncurated logs piling up) is measured as a real cost.
- First step: add the Letta step and compaction triggers, the review pass, and the LangMem debounce as options to the tracked item; no new item.

### 8. Recall by time and by file

- Tracked: `feat-episodic-recall-by-time-and-by-file`.
- Source: Hindsight occurred interval per fact and a temporal channel; OpenViking `since` parameter; agentmemory file index; claude-mem PreToolUse file context [doc; Hindsight columns code-read].
- Luna today: `bank search` has no date or file filter; `bank recent` is separate.
- Gain: answers "what happened around time T / to file F" without reading logs by hand.
- Cost/risk: new index over logs/stubs plus a search channel; blocked on the topic-1 proposal in `feat-episodic-recall-by-time-and-by-file`.
- Size: M-L.
- First step: none now; the tracked item is blocked on its own proposal.
- Changes the rank: stays last until the topic-1 proposal lands.

## Disagreement between the thinkers

- Sonnet ranked the empty-search hint first and a rerank ablation second, then the supersede pointer and a propose-only contradiction check.
- Opus ranked fixture repair and the collapsed curate INDEX first, and rated the empty hint low because `# no matches` almost never prints (9 of 9 negative queries return hits).
- This report follows opus: its Luna-side claims checked out in code (`bin/feature/curate/inputs.mjs:24`, `bin/feature/context.mjs:73,79`).
- Sonnet's claim that UserPromptSubmit is unused is wrong (`hooks/hooks.json:97` runs `context-check`).
- Both agree on supersede pointers, propose-only contradiction handling, and rejecting decay, purge and neighbour rewriting.

## Rejected or parked

- Per-category write policy (OpenViking add_only/upsert/replace/patch): parked; Luna has few note types and new, updated, skip and `invalid_at` already cover them.
- Heuristic contradiction check by lexical negation (Signet): rejected; low precision, and idea 1 covers the need.
- Strength decay and access reinforcement (agentmemory, Signet): rejected; decay does not show a fact is false; access counts parked as a possible order key for idea 2.
- Soft delete with 30-day purge (Signet): rejected; breaks "invalidate, never delete", and invalid notes cost nothing because INDEX and search skip them.
- Capture redaction (agentmemory): already done; `bin/feature/log-stub.mjs:9` imports `redact` and `bin/feature/check.mjs:24` lints `SECRETS`; event dedup by id stays unchecked.
- Neighbour rewriting (A-Mem): rejected; it edits `knowledge/` outside /curate; the link suggestion folds into idea 1.
- Authored valid-time intervals (basic-memory `src/basic_memory/temporal.py`): parked; no current query needs "what was true then".
- Corrective hint on empty search (basic-memory `services/search_guidance.py`): parked; `# no matches` almost never prints; revisit with idea 4's threshold.
- Claude Code auto memory (200 lines or 25KB of `MEMORY.md` loaded): cross-check only for INDEX budget constants.

## Corrections to earlier claims

- `bin/feature/context.mjs:15` "nothing is shed" covers the warning budgets only; the INDEX does shed, by collapse at `bin/feature/context.mjs:79`.
- `docs/spec/memory/curator.md:87` "No dedup or todo artifacts exist" describes the commit step's run artifacts, not a missing dedup; dedup exists as `dup-note`, but its input is collapsed.
- The findings' "secrets coverage not checked" is outdated; see the redaction line above.

## Not verified

- Letta code and memory-block internals were not read; only the sleep-time doc page.
- LangMem cancel-on-resubmit is inferred from the docstring and signature, not the executor loop.
- Cognee and Memobase were not studied.
- Line numbers cited "per the mechanics report" come from earlier subagent reads and were not re-opened.
- That the collapsed INDEX hurts answers is inferred, not measured.
- Whether ollama can serve a cross-encoder locally is unchecked.
- `agent-skills/user-invoked/curate/agents/curate-writer.md:4` disallows only NotebookEdit and Agent, so Bash is allowed; whether `bank search` works inside a curate run is unverified.
- No source tested whether auto-derived lessons are trustworthy.
- All benchmark scores (LongMemEval, LoCoMo and similar) are vendor claims.
- The thinker's count of 8 notes pointing to a replacement was not reproduced.

## Suggested backlog items

Not added; each needs the user's go-ahead.

- **Repair search eval fixtures** (chore): every expected path in `eval/search-queries*.jsonl` exists and is live, and the baseline table is re-measured.
- **Curate sees full INDEX** (fix): `curate inputs` writes uncollapsed INDEX rows to `index.txt`, and the writer receives top-5 neighbour notes per fact claim with a propose-only label.
- **INDEX priority instead of collapse** (feat): over `INDEX_MAX`, SessionStart shows full project rows and ordered global rows, collapsing only the remainder.
- **Superseded-by pointer on notes** (feat): an optional `superseded_by:` field is linted by `bank check`, written by the curate writer, and followed by `bank search`.
