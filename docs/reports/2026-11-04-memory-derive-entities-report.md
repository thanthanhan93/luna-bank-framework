# Entities written per stage, and which read path reaches them (working notes)

Date: 2026-11-04.
Purpose: feed a new section of `2026-11-04-memory-systems-mechanics-report/2026-11-04-memory-systems-comparison-report.html`, answering the user's ask: what does each external system write during derive, which entity, and which channel it belongs to (like Luna writes rules, skills, notes, guards, work).
Status: agentmemory done. Hindsight and OpenViking agents were still running when this was written; mem0 and claude-mem come from the bank notes of 2026-10-28.
All `file:line` values come from a subagent read of rohitg00/agentmemory main on 2026-11-04 and were not re-opened by me.

## agentmemory: entity -> trigger -> producer -> read path

| Entity | Trigger | Producer | Store | Read path |
|---|---|---|---|---|
| RawObservation (synthetic) | hook capture, `mem::observe` | code: `buildSyntheticCompression` (`src/functions/observe.ts:256`) | `KV.observations(sessionId)` | BM25 + vector index (`observe.ts:372,374`), `mem::search`, `mem::smart-search`, `mem::timeline` |
| CompressedObservation | async after observe, `mem::compress` | LLM `provider.compress` (`compress.ts:165-187`) | same scope | BM25 + vector (`compress.ts:190,195`), search, summarizer and graph input |
| Session, SessionSummary | `event::session::stopped` -> `mem::summarize` | LLM `provider.summarize` (`summarize.ts:427`) | `KV.sessions`, `KV.summaries` | `mem::context` injected at SessionStart and PreCompact (`context.ts:210`), MCP `memory_sessions` |
| Memory (pattern, preference, architecture, bug, workflow, fact) | agent call `memory_save` -> `mem::remember`; or `mem::consolidate`; or `mem::flow-compress` | agent path: code (`remember.ts:157`); background: LLM (`consolidate.ts:149`, `flow-compress.ts:79`) | `KV.memories` | BM25 + vector (`remember.ts:199,210`), search, MCP `memory_recall`, `memory_relations`, Claude bridge `MEMORY.md` |
| SemanticMemory | consolidation pipeline tier semantic, session stop or periodic | LLM `SEMANTIC_MERGE_SYSTEM` (`consolidation-pipeline.ts:117-154`) | `KV.semantic` | not in BM25 or vector search; read by decay loop and `mem::export` (`export-import.ts:650`) |
| ProceduralMemory | pipeline tier procedural, or `mem::skill-extract` at session stop | LLM (`consolidation-pipeline.ts:200`, `skill-extract.ts:135`) | `KV.procedural` | MCP `memory_routine_run` (`routines.ts:90`), `mem::skill-match` (`skill-extract.ts:243`); not in search |
| GraphNode, GraphEdge | `event::session::stopped` -> `mem::graph-extract` | LLM `GRAPH_EXTRACTION_SYSTEM` (`graph.ts:499-580`) | `KV.graphNodes`, `KV.graphEdges` | graph stream in `mem::smart-search` (`smart-search.ts:208`), MCP `memory_graph_query` |
| Lesson | agent call `memory_lesson_save`, or `mem::crystallize` | agent path: code (`lessons.ts:119`); auto: LLM `CRYSTALLIZE_SYSTEM` (`crystallize.ts:58`) | `KV.lessons` | BM25 lesson index (`lessons.ts:165`), smart-search, injected via `mem::context` (`context.ts:127`), MCP `memory_lesson_recall` |
| Crystal, Insight | crystallize at session stop; `memory_reflect` or tier reflect | LLM (`crystallize.ts:58`, `reflect.ts:442`) | `KV.crystals`, `KV.insights` | `memory_crystal_get`, `memory_insight_list`, `mem::insight-search`; not in default BM25 |
| MemorySlot | agent call `memory_slot_*`, or `mem::slot-reflect` at session end | code (`slots.ts:268`) or LLM (`slots.ts:415`) | `KV.slots`, `KV.globalSlots` | pinned slots always injected at SessionStart and PreCompact (`context.ts:71-88`), MCP `memory_slot_get` |
| File index | observation indexing | code (`compress.ts:190-210`) | in-memory BM25 + inverted term index | `mem::search`, `mem::smart-search` with file filter |

Reading the table:
- Written by the agent itself: Memory (explicit save), Lesson (explicit save), MemorySlot.
- Written by hooks without an LLM: synthetic observations, file index.
- Written only by the background pipeline with an LLM: CompressedObservation, SessionSummary, SemanticMemory, ProceduralMemory, graph, Crystal, Insight.
- Reachable by search: observations, Memory, Lesson, graph (via smart-search). Not reachable by search: SemanticMemory, ProceduralMemory, Crystal, Insight; each has its own tool.

Not verified: the real 2 h cron cadence in a running install; only the configured trigger was read.

## Hindsight: entity -> trigger -> producer -> read path

All `file:line` values come from a subagent read of vectorize-io/hindsight main on 2026-11-04 and were not re-opened by me.

| Entity | Trigger | Producer | Store | Read path |
|---|---|---|---|---|
| documents | retain (`retain_batch`) | code (`retain/orchestrator.py:317`) | `documents` | direct fetch `/documents/{id}`; not in recall channels |
| chunks | retain | code (chunker, `orchestrator.py:317`) | `chunks` | only with `include_chunks=True` (`memory_engine.py:2705`); not searched directly |
| memory_units `world` | retain | LLM extraction (`retain/fact_extraction.py:26`) | `memory_units` | all 4 recall channels; reflect via the `recall` tool |
| memory_units `experience` | retain | LLM extraction (same) | `memory_units` | all 4 recall channels; reflect via `recall` |
| memory_units `observation` | background consolidator after retain (`consolidation/consolidator.py:33`) | LLM synthesis (`consolidator.py:700`) | `memory_units` | same 4 channels (UNION ALL arms); reflect via `search_observations` |
| entities | retain (`entity_resolver.py:100`) | LLM extracts names, code resolves and dedups | `entities` | `include_entities=True`; graph expansion; reflect `get_entity` |
| unit_entities | retain (`entity_resolver.py:350`) | code | `unit_entities` | graph hop (`memories/pg/link_expansion.py`); not returned directly |
| entity_cooccurrences | retain flush / maintenance | code (pair counts) | `entity_cooccurrences` | graph edge weighting; not searchable |
| memory_links `temporal` | retain (`retain/link_creation.py:15`) | code (adjacent event_date order) | `memory_links` | temporal and graph channels |
| memory_links `semantic` | retain (`link_creation.py:38`) | code (cosine over threshold) | `memory_links` | graph channel |
| memory_links `causes`/`caused_by` | retain (`link_creation.py:84`) | LLM (`fact.causal_relations`) | `memory_links` | graph channel |
| memory_links `entity` | background maintenance | code (units sharing an entity) | `memory_links` | graph channel; best effort |
| mental_models `pinned` | user API `create_mental_model` (`memory_engine.py:17754`) | user or reflect synthesis | `mental_models` | reflect only (`search_mental_models`, `read_mental_models`); not in recall |
| mental_models `structural/emergent/learned` | legacy subtypes (schema `h3c4d5e6f7g8`) | no active writer found | `mental_models` | refresh by cron or after consolidation |
| directives | user or admin API (`directives/models.py:8`) | user, explicit | `directives` | auto-injected into the reflect agent system prompt (`reflect/agent.py:130`); not searchable |

Reading the table:
- Recall treats `world`, `experience` and `observation` units in the same 4 channels, fused by RRF; `prefer_observations=True` dedups by provenance (`memories/pg/recall.py:55,167,475`, `memory_engine.py:2730`).
- Written only by the background consolidator: observation units.
- Written only at retain: documents, chunks, world and experience units, unit_entities, temporal, semantic and causal links.
- Not reachable by recall: documents, mental models, directives (reflect only or fetch by id).
- Note: the earlier report said mental models come in 4 subtypes; the active code writes only `pinned`. Not verified: any background job creating `emergent` or `learned` models in current code.

## OpenViking: entity -> trigger -> producer -> path -> read path

All `file:line` values come from a subagent read of volcengine/OpenViking main on 2026-11-04 and were not re-opened by me.
Context types are set by URI namespace (`openviking/core/namespace.py:14-18,138-151`): `MEMORY` = `viking://user/{id}/memories/*`, `RESOURCE` = `viking://resources/*` or `viking://user/{id}/resources/*`, `SKILL` = `viking://agent/skills/*`, `viking://user/{id}/skills/*`, `viking://system/example-skills/*`. `search` and `find` filter the vector DB by this scope (`search_service.py:162,204`).

| Entity | Phase and trigger | Producer | Path | Read path |
|---|---|---|---|---|
| messages.jsonl | commit, sync phase (`session.py:1791`) | code | `viking://user/{space}/sessions/{sid}/history/archive_NNN/messages.jsonl` | explicit `read` only; not indexed |
| archive summary `.overview.md`, `.abstract.md` | commit, background phase (`session.py:2747-2778`) | LLM (`_generate_archive_summary_async`) | same archive dir | explicit path, or session context assembly; not put in the vector DB at this phase |
| memory_diff.json | commit, background (`compressor_v3.py:518`, `session.py:2988`) | code | archive dir | explicit `read` only |
| profile, identity, soul | commit, background (`session.py:2882`, `compressor_v3.py:667`, `memory_updater.py:967`) | LLM ReAct `ExtractLoop` | `viking://user/{space}/memories/{profile,identity,soul}.md` | indexed as L2 `memory` (`memory_updater.py:2048`); `search` / `find`; plugin reads `profile.md` at session start (`profile-inject.mjs:7`); auto-recall (`recall-core.mjs:17`) |
| preferences | commit, background | LLM `ExtractLoop` | `memories/preferences/{user}/{topic}.md` | L2 vector, plus directory `.overview.md` as L1 (`memory_updater.py:2240,2265`); search and auto-recall |
| entities | commit, background | LLM | `memories/entities/{category}/{name}.md` | L2 + L1; search and auto-recall |
| events | commit, background | LLM | `memories/events/YYYY/MM/DD/{event}.md` | L2 with search_tags + L1; search and auto-recall |
| cases | commit, background (`compressor_v3.py:7-9`) | LLM | `memories/cases/{case}.md` | L2; search |
| trajectories | commit, background training (`compressor_v3.py:488-490`), only when `agent_evolution_enabled` | LLM `TrajectoryRolloutAnalyzer` | `memories/trajectories/{name}_{timestamp}.md` | L2; search |
| experiences | commit, background training (`StreamingPolicyTrainer`), only when `agent_evolution_enabled` | LLM `ExperienceGradientEstimator` / Optimizer | `memories/experiences/{name}.md` | L2; search and auto-recall |
| skills | commit background when `agent_evolution_enabled=False` and `session_skill_extraction_enabled=True` (`compressor_v3.py:502,826,1819`); or app via REST `/api/v1/skills` or MCP | LLM `TrajectoryRolloutAnalyzer` (session path) | `viking://user/{space}/skills` | `SKILL` context type via search; template `skills.yaml` is `enabled: False` by default |
| L0/L1 sidecars | `MemoryUpdater` for memory parent dirs (`memory_updater.py:2240`); `SemanticQueue` worker for any queued URI (`semantic_processor.py:1140,1153`) | LLM + code | `.abstract.md`, `.overview.md` beside the content | embedded into the vector DB; hierarchical `search` / `find` |

Reading the table:
- Category stages: `experiences` and `trajectories` are `agent_only` (`stage: agent`, `experiences.yaml:6`, `trajectories.yaml:6`, `memory_type_registry.py:175-177`); the rest are `stage: user`.
- Commit extraction produces profile, preferences, entities, events, cases through `ExtractLoop`; trajectories and experiences only with `agent_evolution_enabled=True`.
- `soul` and `identity` are mostly template-initialised or edited by the app or agent; the extraction prompt rarely creates them (the subagent did not read every prompt line, so this is a reading, not a proof).
- Not reachable by search: messages.jsonl, memory_diff.json, archive summaries (explicit path only).
- Not verified: the full YAML prompt text per field of `profile` vs `soul`.

Correction to the earlier report: it said no code writes skills. In fact the session commit can write skills (above), and the app can write them through REST or MCP.

## mem0: entity -> trigger -> producer -> store -> read path

### bank note 2026-10-28, not re-read

| Entity | Trigger | Producer | Store | Read path |
|---|---|---|---|---|
| Facts and metadata | add API, or worker flush (5 exchanges, idle 5 min, exit/compact) | LLM fact extraction | SQL (source of truth) | fused search (semantic, keyword, entity, temporal), MCP `search_memories`, auto-recall |
| Vector embeddings | add pipeline after fact extraction | code (embedder) | vector DB | semantic search arm |
| Entities and relationships | add pipeline entity extraction | LLM | entity store (backs Platform Graph Memory) | entity search arm, multi-hop graph memory |
| Raw messages | add API with `infer=False` | code | SQL | not in note |
| User profile | Platform background synthesis (JSON Schema) | LLM | Platform store | structured profile read; not in note |
| Dream synthesis | Platform background synthesis | LLM | SQL + vector DB | fused search |

Reading the table:
- Written by the agent itself: none directly in Claude Code plugin (read-only MCP tool `search_memories`); API allows explicit `add`/`update`.
- Written by hooks without an LLM: local message and event capture buffer before worker flush.
- Written only by the background pipeline with an LLM: facts, entities, profiles, Dream synthesis.
- Reachable by search: facts, entities, Dream merges via fused ranking. Not reachable by search: raw messages (unless infer=False stored), profiles (structured query).

## claude-mem: entity -> trigger -> producer -> store -> read path

### bank note 2026-10-28, not re-read

| Entity | Trigger | Producer | Store | Read path |
|---|---|---|---|---|
| user_prompts | hook `UserPromptSubmit` / `chat.message` | code | SQLite `user_prompts` | explicit fetch; not in search |
| tool_uses | hook `tool.execute.after` / `PostToolUse` | code | SQLite `tool_uses` | MCP `get_tool_uses` (disclosure layer 4) |
| pending_messages | tool execution hook | code | disk-spooled queue | read only by background generator |
| observations | background worker consuming pending queue | LLM (generator) | SQLite `observations` + FTS5, optional Chroma | SessionStart index, MCP `search` -> `timeline` -> `get_observations`, PreToolUse file-context |
| session_summaries | hook `Stop` (turn end) or `SessionEnd` | LLM | SQLite `session_summaries` | SessionStart injection (last 10 summaries) |
| corpora | user/agent explicit `build_corpus` | LLM + code | SQLite corpora | MCP `query_corpus` after priming |
| work_state | explicit agent call or injection | code | SQLite `work_state_entries` | SessionStart injection, MCP `work_state_read` |

Reading the table:
- Written by the agent itself: explicit `observation_add`, `save_memory`, `work_state_write`, `build_corpus`.
- Written by hooks without an LLM: user prompts, raw tool uses, disk-spooled pending queue.
- Written only by the background pipeline with an LLM: observations, session summaries.
- Reachable by search: observations (via FTS5/Chroma, timeline, file queries), corpora (via query_corpus). Not reachable by search: user_prompts, raw tool_uses, pending_messages (direct id/layer fetch only).


## Luna baseline for the new section (from the glossary, no new reading)

| Layer | Written by | When | Read by |
|---|---|---|---|
| Stub (work) | hook `log-stub` | SessionEnd, PreCompact, idle sweep | `bank recent`, `/curate` |
| Log (work) | the agent, by hand | after work, corrections, handoff | `bank recent`, `/curate` |
| Knowledge note | agent on verified fact, or `/curate` writer | in session or at curate | `bank search`, INDEX at SessionStart |
| Rule | on user order, or `/curate` draft after user approval | explicit | loaded at SessionStart |
| Learned skill | on user order, or `/curate` draft | explicit | trigger line in the skills index |
| Guard | `bank guard add`, user decides | explicit | dispatcher per event |
| Backlog item | `bank backlog add` | before work | SessionStart works listing |
