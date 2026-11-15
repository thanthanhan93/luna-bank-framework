# Memory systems: entities, write, retrieve, episodic (Hindsight, agentmemory, OpenViking, claude-mem, mem0)

Date: 2026-11-04.
Purpose: understand how five agent-memory systems work, to judge Luna's three concerns.
Concern 1: logs are written by the agent, and the agent forgets.
Concern 2: curate is manual, the user must remember to run it.
Concern 3: episodic recall is weak.

## How to read the evidence

- **[code]** means a subagent read the source file at the cited `file:line` on 2026-11-04. I re-opened only the 3 items marked **[checked]**.
- **[doc]** means the project's own docs or README. **[paper]** means arXiv 2512.12818.
- mem0 and claude-mem come from bank notes written 2026-10-28 (`knowledge/global/mem0.md`, `knowledge/global/claude-mem.md`): mem0 from docs, claude-mem from live tests on this machine.
- Self-reported benchmark numbers are not repeated here. They are vendor claims.
- "claudemem" is ambiguous. `thedotmack/claude-mem` (112k+ stars, v15.9.0 on 2026-11-02, per subagent) is the one in the bank note and the one covered below. `MadAppGang/claudemem` (now `mnemex`, 45 stars) is a different project and was not studied.

## The one pattern that matters

All five separate **raw capture** from **LLM-derived memory**, and run both without the agent doing anything.
- Raw capture is done by hooks or a wrapper: a deterministic copy of what happened.
- Derivation (facts, summaries, merges) is done by a background worker with an LLM, triggered by a timer, a token threshold or a session end.
- The agent is only a reader, or an optional writer for explicit "remember this".

Luna has the first half (hook-written stubs) but derivation (`/curate`) starts only when the user runs it.
Concern 2 is the missing background trigger, not a missing mechanism.

## 1. Hindsight (vectorize-io/hindsight, paper + repo)

**Entities** [code `hindsight_api/models.py`]
- `banks`: one memory space, with `disposition` (skepticism, literalism, empathy) and `mission`.
- `documents` hold the raw input text with a SHA256 `content_hash`; `chunks` are its pieces.
- `memory_units`: the extracted fact. Text shaped `what | when | where | who | why`, an embedding, `occurred_start`, `occurred_end`, `mentioned_at`, `tags`, `proof_count`, `source_memory_ids`, `history`.
- `fact_type` check constraint is `world | experience | observation` **[checked: models.py:170]**. The paper's fourth network, opinion with a confidence score, is not in the schema. Paper and code differ.
- `entities`, `unit_entities`, `entity_cooccurrences`: entity resolution tables.
- `memory_links`: typed edges `temporal | semantic | entity | causes | caused_by | enables | prevents`, with weight.
- `mental_models` (active code writes only `pinned`; `structural`, `emergent`, and `learned` are legacy schema subtypes with no active writer found) and `directives`: higher-level synthesized pages and standing instructions.

**Write**
- Coding agents (Claude Code, Codex, Cursor) use `@vectorize-io/hindsight-coding-agents`: the `Stop` hook calls retain, `SessionStart` seeds git history and a repo survey [doc `coding-agents/README.md:85,210-220`].
- The `hindsight-litellm` wrapper retains after every completion with no agent action [doc README:208-235].
- Plain MCP use requires the agent to call `retain`; if it does not, the experience is lost [doc README:236-238].
- Extraction: an LLM returns structured facts (what, when, where, who, why, entities, causal relations, occurred interval) [code `engine/retain/fact_extraction.py:169-316`].
- Dedup: exact duplicates dropped by content hash. In the background consolidator, the 5 nearest observations by cosine are fetched and an LLM decides `merge` or `keep` [code `engine/consolidation/consolidator.py:139-228`].
- Contradiction does not overwrite. It refines the observation and logs the transition in `history` [doc `observations.mdx:105-135`].

**Retrieve**
- 4 parallel channels: vector, BM25, graph traversal over entity/causal/temporal links, temporal window [code `engine/search/retrieval.py:1-45`].
- Fuse with RRF (k=60), rerank with a cross-encoder, multiply by recency and temporal-proximity boosts (alpha 0.2 each) [code `fusion.py:8-50`, `reranking.py:22-60`].
- Fill facts in rank order up to `max_tokens` [code `fact_budget.py:43-80`].
- Relative times ("last week") resolve to a UTC interval against the question date [code `retrieval.py:100-120`].
- Tag filters: any, all, any_strict, all_strict, exact.
- `reflect` is a separate agentic read loop (search mental models, observations, recall, expand). It does not run inside a normal `recall` [code `engine/reflect/agent.py:1-8`].

**Agent use**
- Coding-agent hooks inject recall on `UserPromptSubmit` and `SessionStart` every turn; timeout 20 s, then falls back to knowledge pages, then observations, then no memory [code `coding-agents/src/core/hook.ts:102-120`].

**Episodic**
- Events are `experience` units with an occurred interval, linked by temporal and causal edges.
- Raw text stays in `documents.original_text` and `chunks.text`, reachable via `include_chunks` or the `expand` tool.

## 2. agentmemory (rohitg00/agentmemory v0.9.31)

**Entities** [code `src/types.ts`]
- `Session`, `RawObservation` / `CompressedObservation` (title, narrative, facts, concepts, files, importance).
- `Memory` (type, content, `strength`, `version`, `supersedes`, `isLatest`, `forgetAfter`).
- `SessionSummary`, `SemanticMemory` (fact, confidence), `ProceduralMemory` (steps, triggerCondition, frequency).
- `Lesson` and `Insight` (confidence, reinforcements, `decayRate`), `GraphNode`, `GraphEdge`.
- Storage is a key-value store, no SQL tables.

**Write**
- Hooks post every tool call to `/agentmemory/observe` [code `plugin/scripts/_capture.mjs:859`]. The agent does nothing.
- The agent may call `remember` and `lesson-save` for explicit items.
- Default install with no LLM key: `NoopProvider` returns empty strings **[checked: `src/providers/noop.ts`]**. Consolidation is off, summarize returns `no_provider`, graph extraction and semantic/procedural synthesis skip. Only raw observations with deterministic compression are kept, indexed by BM25 [code `compress-synthetic.ts`, `summarize.ts:307`].
- With a provider (or `CONSOLIDATION_ENABLED=true`): a 2-hour interval plus a debounce after session stop [code `src/index.ts:752-758`, `triggers/events.ts:97-101`].
- Working to episodic: needs at least 10 observations, LLM compresses [code `consolidate.ts:70`].
- Episodic to semantic: needs at least 5 session summaries, LLM extracts facts with confidence [code `consolidation-pipeline.ts:95-165`].
- Semantic to procedural: patterns seen at least twice become procedures; repeats add +0.1 strength [code `consolidation-pipeline.ts:186-265`].
- Decay: strength x 0.9 per period. Lessons gain `0.1 x (1 - c)` per reinforcement, decay weekly, and are soft-deleted at confidence <= 0.1 with zero reinforcements [code `lessons.ts:56-62,322-362`]. Insights come from `reflect`, clustering memories with an LLM [code `reflect.ts:308`].

**Retrieve**
- BM25 + vector + graph, RRF k=60, at most 3 results per session [doc README].
- Injection only at `SessionStart` and `PreCompact`, and only if `AGENTMEMORY_INJECT_CONTEXT=true` (2000-token default) [doc README]. Per-turn injection is not documented.

**Episodic**
- `mem::timeline`: around an anchor, a count window of N observations before and after, not a time range [code `timeline.ts:14-60`].
- `mem::file-context`: observations that touched the same file across earlier sessions, newest session first [code `file-index.ts:23-90`].
- Search has no time-range parameter; filters are project, cwd, agent [code `search.ts:740-799`].

## 3. OpenViking (volcengine/OpenViking)

**Entities** [doc + code]
- Everything is a file under `viking://`: resources, skills (under `viking://agent/skills/` or `viking://user/{space}/skills`), and memories in `viking://~/memories/`.
- Skills can be written during background commit when `session_skill_extraction_enabled` is true and `agent_evolution_enabled` is false, and by the app via REST or MCP.
- Memory categories are templates in `system_assets/memory/memory_templates/builtin/*.yaml`: profile, identity, soul, preferences, entities, events, cases, trajectories, experiences.
- Each template sets an `operation_mode` per category, which is the key design:
  - `events`: `add_only`, stored under `events/{year}/{month}/{day}/`, fields immutable [code `events.yaml:89-129`].
  - `cases`: fields immutable.
  - `trajectories`: `add_only`, `agent_only`, file name carries the session timestamp.
  - `experiences`: `upsert`, `agent_only`.
  - `entities`: merge by `replace` or `patch`; the prompt asks to fold duplicates.
  - `soul`: `upsert`, `patch`.
- Every memory has `created_at` and `updated_at` [code `session/memory/dataclass.py:279-280`].
- Relation enum includes `contradicts` and `evolved_from`, but no code that resolves a contradiction was found [code `dataclass.py:52,95-98`].
- L0/L1/L2 layers are in `knowledge/global/openviking-context-db-internals.md`.

**Write**
- Server auto-commit policy defaults: 150000 pending tokens, 100 messages, 86400 s idle **[checked: `auto_commit_policy.py:19-21`]**. Who scans for the idle timeout was not found.
- Claude Code plugin (`examples/claude-code-memory-plugin`): hooks `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `Stop`, `PreCompact`, `SessionEnd`, `SubagentStart/Stop`. The `Stop` hook calls commit when pending tokens >= 20000 [code `auto-capture.mjs:406-424`, `config-schema.mjs:156`].
- If nothing commits, messages stay in `pending_messages` until a threshold, idle or explicit commit.
- Extraction and merge: vector similarity only proposes candidates; the LLM decides the merge under the category's policy [code `merge_policy.py:7-8`, `streaming_memory_updater.py:522`]. The exact candidate threshold was not found.

**Retrieve**
- The plugin calls `auto-recall.mjs` on `UserPromptSubmit` and returns context in `additionalContext` every turn [code `auto-recall.mjs:37`].
- `search` takes a `since` parameter [code `server/routers/search.py:143,238`]. How storage applies it was not verified.
- No decay or hotness in `session/`, `storage/`, `core/`. A TTL config exists for user and peer events [code `config/ttl.py:18-25`].

## 4. claude-mem (thedotmack/claude-mem v15.4, live-tested here)

Details are in `knowledge/global/claude-mem.md`. Summary:
- **Entity**: `observations` (type, title, facts, narrative, concepts, files_read, files_modified, prompt_number), `user_prompts` stored verbatim, `session_summaries`, plus corpora (filtered observation packs).
- **Write**: each tool call goes through a hook into a disk-spooled queue; a Bun worker has an LLM compress it into a typed observation; trivial calls produce 0. Turn end writes a summary. No agent action needed. The agent's MCP surface is append-only.
- **Retrieve**: `SessionStart` injects an index. The agent then runs 3 MCP steps: `search`, `timeline` (around an anchor id), `get_observations`. `search` has `dateStart` and `dateEnd`.
- **Episodic**: the best of the five by design, since every tool use is a time-ordered observation with files attached, and prompts are kept verbatim.
- **Cost seen live**: about 4.7k input tokens per compression call, growing as context accumulates, with no prompt caching on the openai-compatible path.

## 5. mem0 (mem0ai/mem0)

Details are in `knowledge/global/mem0.md`. Summary:
- **Entity**: facts in SQL (source of truth), embeddings in a vector DB, entities in an entity store. Scoped by `user_id`, `agent_id`, `app_id`, `run_id`.
- **Write**: `add` runs context lookup, LLM extraction (ADD-only, a new fact does not rewrite the old one), dedupe, embed, entity extraction. Claude Code plugin: hooks capture locally with no model call, then a detached worker flushes every 5 exchanges, after 5 min idle, or on exit or compact.
- **Retrieve**: one fused search over semantic, keyword, entity and temporal signals (Platform; OSS has fewer). The plugin auto-searches on the first prompt of the next session (at least 20 chars) and injects at most 5 memories. After that the agent has one read-only `search_memories` tool.
- **Episodic**: weak. It keeps extracted facts, not event sequences. Time is a ranking signal, not a navigation axis. Staleness handling (Dream, decay) is Platform-only.

## Comparison

| System | Who triggers write | Derivation trigger | Auto-inject | Time recall | Forgetting |
|---|---|---|---|---|---|
| Hindsight | hook / wrapper | background consolidator | every prompt (hook mode) | temporal channel + occurred interval | history log, no decay found |
| agentmemory | hook per tool call | 2 h timer + after stop, needs LLM key | SessionStart, PreCompact only, opt-in | count window around anchor, by file; no time range | strength decay, lesson soft-delete |
| OpenViking | hook + auto-commit thresholds | commit (background phase) | every prompt (plugin) | `since` param, dated event paths | none found |
| claude-mem | hook per tool call | worker per tool call | SessionStart index | anchor timeline, date filters | none |
| mem0 | hook buffer | worker flush (5 exchanges, idle, exit) | first prompt of session only | ranking signal only | Platform-only |

## What the five show about Luna's concerns

No decision is asked in this section; it is input.

1. **Agent forgets to write the log.** None of the five relies on the agent for capture. Luna's `log-stub` hook already does the same job (`docs/map.md:35`). The remaining agent-written part is the hand log with `Lessons:` and `Facts:`, which is the derived layer in the other systems.
2. **Curate must be remembered.** All five start derivation from a trigger the user does not touch: token threshold, timer, session end, idle. Luna's equivalent is backlog item `background-curate-outside-the-main-session` (parked).
3. **Episodic is weak.** Three different designs exist: Hindsight stores an occurred interval per fact and has a temporal channel; OpenViking dates `events/` paths and filters by `since`; claude-mem and agentmemory keep a time-ordered observation stream with file links and navigate by anchor. Luna's `bank search` is FTS5 plus bge-m3 merged by RRF, with no time or entity channel **[checked: `bin/feature/search.mjs:1,13,232`]**. The earlier log cited `bin/search.mjs`; the file is `bin/feature/search.mjs`. Backlog item `feat-episodic-recall-by-time-and-by-file` (blocked) covers this.
4. **What the five do not have.** None has an equivalent of Luna's rules with a recorded miss as witness, or guards. Their "procedural" or "lesson" layers are created automatically by an LLM with a confidence score. Whether that auto-created content is trustworthy was not tested by any source read here; vendor benchmarks only measure question answering.
5. **Cost and noise of automatic derivation.** claude-mem shows the cost live (about 4.7k tokens per call). agentmemory ships with derivation off unless a key is set. Both are reasons the derivation trigger is usually a threshold, not every event.

## Not verified

- Hindsight: benchmark scores (scripts live outside the repo); whether the paper's opinion network exists elsewhere in the code.
- agentmemory: who writes `KV.commits`; where `retention.ts` is called.
- OpenViking: the idle-timeout scanner; the vector threshold for merge candidates; how `since` is applied in storage; chunking of ingested PDF/HTML; any contradiction resolver; the OpenCode and OpenClaw plugins (none in the repo).
- mem0 and claude-mem: not re-read in this pass; versions are those of 2026-10-28.
- All `[code]` line numbers except the 4 marked checked come from subagent reads and were not re-opened.
