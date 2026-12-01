# VC memory system (report section 3)

Date: 2026-10-20.
Repos read: `virtualcolleague` at bf2d0fc (2026-10-12), `vc-architecture-v1` at e0bbc7a (2026-08-14, design docs), `vc-dlc` at a003f44 (2026-09-22), luna-bank-framework at dd3abcb.
Precedence: code (round 2 verification) wins over round-1 notes and over design docs.
Path prefixes: `virtualcolleague/`, `vc-architecture-v1/`, `vc-dlc/` for VC repos; `luna:` for this repo; `~/bank/` for bank data.
`vc:` below is short for `virtualcolleague/src/virtualcolleague/`.
Extracted from `~/bank/docs/luna-bank-framework/reports/2026-10-20-virtualcolleague-memory.md` (worktree vc-memory-research).

## 3. VC memory system in detail

### 3.1 Memory types and scopes

| Kind | Storage | Read | Write |
|---|---|---|---|
| Turn context | opencode session | model window | opencode |
| Session state | `/data/opencode.db` on PVC | session resume | opencode |
| Static markdown | `$MEMORY_BASE_DIR/facts/*.md` | turn 1 XML blocks | `memory_write` tool, AutoLearn append |
| Transcript buffer | in-memory `ConversationTranscript` | idle sweep | `collect_message` |
| Semantic facts | ChromaDB per scope | per-turn hybrid search, bulletin | AutoLearn |
| Graph edges | SQLite `memory_edges` | 1-hop expansion | AutoLearn |
| Skills | `/data/skills-cache` | opencode skills | marketplace sync |

Sources: `vc:memory.py:20-82`, `vc:autolearn.py:253`, `vc:vector_store.py:42-70`, `vc:memory_graph.py:35-95`, `vc:skill_cache.py:334-395`.
Scopes: `global`, `team_<name>`, `channel_<id>`, `user_<id>`, one ChromaDB collection each (`vc:memory_types.py:80-84`).
Files: `facts/global.md`, `facts/channel.md`, `facts/user/<id>.md`, `facts/team_<name>.md` (`vc:memory_store.py:514-526`).
`facts/channel.md` is a single file per pod, so "channel" on disk is effectively "this bot" while ChromaDB keys it by channel id (`virtualcolleague/plugins/memory.ts:19-20`, `vc:memory_store.py:514-526`).

### 3.2 Storage

- **Source of truth**: markdown on the pod PVC only; `memory_repo` is "accepted for backward compatibility but no longer used" (`vc:memory.py:55-56`, `virtualcolleague/plugins/memory.ts:9-34`).
`createGheHelpers` and `sync_from_ghe()` keep GHE names but only read and write local disk (`virtualcolleague/plugins/memory.ts:267-324`, `vc:memory_store.py:422-475`).
The design doc's "GHE markdown is the source of truth ... open a PR to correct the bot's memory" is designed, not implemented (`vc-architecture-v1/docs/virtual-colleague/memory-autolearn.md:24-26`).
- **Markdown format**: three heading kinds parsed on sync: `## Auto-learned (YYYY-MM-DD)`, `## <ISO> #tags` for manual writes, freeform (`vc:memory_store.py:29-65`).
Writes go through a per-file queue writer using tmp file + `replace()` (`vc:memory_store.py:547-621`).
- **Vectors**: `chromadb.PersistentClient` at `/data/autolearn/chromadb`, local ONNX `all-MiniLM-L6-v2` (~80 MB, English-only model), cosine HNSW (`vc:vector_store.py:42-70`, `virtualcolleague/entrypoint.sh:26-30`).
- **SQLite** `/data/autolearn/memory.db`: `memory_edges(source_id, target_id, relation, weight, created_at)`, FTS5 `memory_fts` with `porter unicode61`, `memory_bulletins` cache (`vc:memory_graph.py:35-95`).
- **Index rebuild**: on boot and hourly, `sync_from_ghe()` scans local `facts/*.md` into ChromaDB/FTS with `skip_existing=True` (`vc:autolearn.py:160-166`, `vc:autolearn.py:40`, `vc:memory_store.py:468`).

### 3.3 Fact schema and the 8 types

`MemoryFact` fields include `content`, `memory_type`, `scope`, `tags`, `weight`, `last_accessed`, `reinforcement_count`, sha256 hash of normalised content (`vc:memory_types.py:72-74`, `vc:memory_types.py:103-137`).
LLM output schema is `{content, scope, type, tags}`; no `confidence` field (`vc:memory_extractor.py:71-77`).
Initial weight = type importance (`vc:memory_types.py:39-48`, seeded at `vc:memory_types.py:129-137`):

| Type | Weight | Meaning |
|---|---|---|
| decision | 0.95 | deliberate choice (high value) |
| goal | 0.90 | something being worked towards |
| preference | 0.85 | how the user wants things done |
| identity | 0.85 | who someone is, role |
| todo | 0.80 | explicit action item |
| event | 0.75 | something at a point in time |
| observation | 0.70 | noted pattern |
| fact | 0.70 | plain fact |

Round-1 values (identity 1.0, todo 0.4) are refuted (`tmp-notes/vc-memory-verified.md:234`).

### 3.4 Write path

1. **Collect**: each streamed message is appended to an in-memory transcript keyed by channel + thread (`vc:acp/session.py:257-264`, `vc:autolearn.py:253`).
2. **Trigger**: a sweep runs every 60 s and queues transcripts idle >= 300 s; session eviction also queues (`vc:autolearn.py:36-37`, `vc:autolearn.py:59-60`, `vc:autolearn.py:606-615`, `vc:config.py:252`).
AutoLearn is ON by default (`vc:config.py:250`, `vc:config.py:394-395`); the design doc saying "default off" is stale (`vc-architecture-v1/docs/virtual-colleague/memory-autolearn.md:120`).
3. **Extract**: a throwaway opencode session runs the extraction prompt (`vc:memory_extractor.py:315-335`).
The prompt asks for "reusable learnings" in five categories (preferences, project knowledge, corrections "high-value", procedures, team/org), assigns "the most specific scope", returns a JSON array or `[]`, and receives existing memory plus channel/user/team context (`vc:memory_extractor.py:37-102`).
4. **Dedup and reinforce**: `store_facts` calls `find_similar` (cosine >= 0.85, `SIMILARITY_THRESHOLD`) per fact (`vc:memory_store.py:271-290`, `vc:memory_types.py:257`).
On a hit: `weight = 0.3 * 1.0 + 0.7 * weight`, `reinforcement_count += 1`, `last_accessed = now`, and if wording differs, `existing.content = new.content` (`vc:memory_store.py:494-508`, `REINFORCE_ALPHA` at `vc:memory_types.py:245`).
An `UPDATES` edge links new to old (`vc:memory_store.py:287`).
On a miss: insert into ChromaDB, FTS5, and append to the scope markdown (`vc:memory_store.py:271-290`, `vc:memory_store.py:547-621`).
5. **Edges**: facts with similarity 0.70-0.85 get `RELATED_TO` edges (`vc:autolearn.py:687-739`).
6. **Housekeeping**: touched scopes have their bulletin invalidated; every 50 extractions a prune pass runs (`vc:autolearn.py:801-810`, `vc:autolearn.py:34`).
7. **Feedback**: a thumbs reaction hits `POST /api/feedback`; a dedicated prompt extracts user-scope preferences of what to repeat or avoid (`vc:observability.py:93-113`, `vc:memory_extractor.py:124-167`).
Transcripts are kept 1 h after extraction so late reactions still find them (`vc:autolearn.py:42-45`).
Feedback facts start at 0.85 (preference importance), not the round-1 "1.2" (`vc:memory_extractor.py:485-494`, `vc:memory_types.py:42`).
8. **Agent writes**: `memory_write` tells the model to `memory_read` the whole file, edit, and write back with `replace=true` (`virtualcolleague/plugins/memory.ts:422-475`).

Contradictions: no arbiter, no reflection step; a newer near-duplicate overwrites older text, and a contradiction below 0.85 similarity coexists with the old fact (`vc:memory_store.py:494-508`, `tmp-notes/vc-memory-verified.md:181-187`).

### 3.5 Read path

- **Turn 1 static blocks**: `fetch_memory()` reads `global.md`, `channel.md`, `user/<id>.md`, strips `## Auto-learned` sections (they arrive via semantic search instead), and wraps them in `<global-memory>`, `<channel-memory>`, `<user-memory>` (`vc:memory.py:31-82`, `vc:acp/server.py:264-282`).
No size cap applies to these blocks.
- **Every turn**: `enrich_prompt_async()` adds (`vc:autolearn.py:487-559`):
  - `<memory-bulletin>` for `global` and `team` scopes only: LLM summary (<= 150 words) of the top 30 facts by weight, cached 4 h, regenerated when fact count moves > 10% (`vc:autolearn.py:526-533`, `vc:memory_bulletin.py:18-25`, `vc:memory_bulletin.py:63-67`).
  - `<semantic-memory>` for `channel` + `user` scopes: hybrid search, `SEMANTIC_TOP_K = 10`, `SEMANTIC_MAX_CHARS = 5000`, each line `- content [tags] (relevance: x.xx)` (`vc:autolearn.py:535-546`, `vc:memory_store.py:396-420`, `vc:memory_types.py:260-264`).
  - Facts already shown in the session are excluded; an identical block is skipped (`vc:acp/server.py:925-935`, `vc:autolearn.py:553-558`).
- **Hybrid ranking**: vector top 2K scored `similarity * weight * e^(-0.01 * days) * (1 + 0.5 * e^(-days/30))`, FTS5 BM25 top 2K, merged by RRF `sum 1/(60 + rank)` (`vc:vector_store.py:33-39`, `vc:vector_store.py:138-181`, `vc:vector_store.py:318-345`).
Then 1-hop graph expansion over all hits (not top 3 as round 1 said), neighbours added with score 0, cut to 2K (`vc:memory_store.py:343-391`, `vc:memory_graph.py:170-182`).
- **Bug found**: the server calls `enrich_prompt_async("", ...)` (`vc:acp/server.py:287-288`), and that string is the search query (`vc:autolearn.py:537-538`).
FTS returns nothing on an empty query (`vc:memory_graph.py:358-359`) and Chroma embeds an empty string, so "semantic" recall is close to "top facts by weight and recency in channel+user scope" regardless of the user's message.
The test pins the empty argument (`virtualcolleague/tests/test_acp_server_memory_injection.py:249-255`); introduced around commit 8d8b133 (2026-06-30).
Verify with a live run before citing as fact outside this report.
- **Latency guard**: enrichment is bounded by a 15 s timeout so bulletin regeneration cannot block the prompt (`vc:acp/server.py:86`, `vc:acp/server.py:916-924`).
- **Compaction**: the memory plugin re-injects memory on `experimental.session.compacting` (`virtualcolleague/plugins/memory.ts:830`).

```
WRITE                                         READ (each ACP prompt)
Slack msg -> ACP session                      prompt -> _inject_memory (15 s cap)
  -> collect_message (RAM transcript)           turn 1: facts/{global,channel,user}.md
  -> sweep 60 s, idle >= 300 s                          minus "Auto-learned" -> XML blocks
  -> throwaway opencode session                 every turn:
       extraction prompt -> JSON facts            global+team -> bulletin (top30, 150 w,
  -> per fact: Chroma cosine >= 0.85?                            TTL 4 h, delta 10%)
       yes: EMA w -> 1.0, overwrite text,         channel+user -> hybrid search(query="")
            UPDATES edge                             vector(sim*w*decay*recency) top 2K
       no : Chroma + FTS5 + append .md               FTS5 BM25 top 2K
  -> RELATED_TO edges (0.70-0.85)                    RRF k=60 -> +1-hop graph
  -> invalidate bulletins; prune every 50            -> top 10, <= 5000 chars
thumbs -> /api/feedback -> pref facts (0.85)    -> <session-context> + blocks + prompt
```

### 3.6 Lifecycle

- **Decay**: `w * e^(-0.01 * days)` since last access, computed at query and prune time; half-life ~69 days (`vc:vector_store.py:33`, `vc:memory_types.py:250`).
- **Prune**: decayed weight < 0.1 deletes from ChromaDB with cascade to FTS and edges, every 50 extractions (`vc:memory_types.py:253`, `vc:autolearn.py:808-810`, `vc:memory_graph.py:150-160`).
A fact at 0.70 reaches 0.1 after ~195 days unused.
Pruning does not remove the markdown line, so the next boot sync can re-index it (`vc:memory_store.py:422-475`; inferred, not tested).
- **Caches**: bulletin TTL 4 h plus 10% delta; feedback transcript TTL 1 h; hourly local re-scan (`vc:memory_bulletin.py:18-21`, `vc:autolearn.py:40-45`).
Human edits to the markdown while the pod runs are only picked up by the hourly or boot scan, and edited lines may duplicate rather than replace indexed facts (`tmp-notes/virtualcolleague.md:282-283`).

### 3.7 Agent tools

`memory_read`, `memory_write`, `memory_search`, `memory_list`; there are no `remember`/`forget` tools (`virtualcolleague/plugins/memory.ts:369-699`).
The tools ask the model to pass `channel`, `user`, `team` "extracted from the conversation context" (`virtualcolleague/plugins/memory.ts:371-415`).

### 3.8 Privacy and scoping

- **Partitioning**: separate collections and files per scope; semantic search reads only the active channel + user (`vc:memory_types.py:80-84`, `vc:autolearn.py:511-517`).
- **Leak 1 - scope misclassification**: the LLM picks the scope; a personal fact labelled `channel` becomes visible to everyone in that channel (`vc:memory_extractor.py:72-78`).
- **Leak 2 - tool argument**: `memory_read`/`memory_search` take `user` from the model without checking session identity, so prompt injection can read another user's file (`virtualcolleague/plugins/memory.ts:401-415`, `virtualcolleague/plugins/memory.ts:573-590`).
- **Observability API**: `PRIVATE_MODE` blocks memory endpoints on :4098 (`vc-architecture-v1/docs/architecture/security.md:92`).

### 3.9 Failure modes

- **PVC loss** deletes all learned memory, vectors and edges permanently; no backup or Git push exists (`tmp-notes/vc-memory-verified.md:202-209`).
- **Siloed learning**: each bot pod learns alone; nothing shares facts across bots (`vc-architecture-v1/docs/architecture/system-overview.md:90-93`).
- **Silent overwrite** of facts at >= 0.85 similarity, including negations ("use X" vs "do not use X" embed close) (`vc:memory_store.py:504-508`).
- **No retrieval or extraction eval**: tests cover mechanics only; no hit rate, MRR or extraction precision (`tmp-notes/vc-memory-verified.md:211-225`).
- **Background cost**: one LLM extraction per idle thread plus bulletin regenerations (`tmp-notes/virtualcolleague.md:298-299`).
- **Porter stemming** on ticket keys and symbols gives noisy FTS matches; MiniLM is English-only (`vc:memory_graph.py:35-95`).
- **Empty-query bug** above makes the per-turn block prompt-independent (`vc:acp/server.py:287-288`).

### 3.10 Designed vs implemented

| Feature | Design (`vc-architecture-v1`) | Code (`virtualcolleague`) |
|---|---|---|
| Source of truth | GHE `MEMORY.md`, PR edits | PVC markdown only |
| Hourly sync | GHE <-> local | local disk re-scan |
| AutoLearn default | off | on |
| Conflict rule | Git edits win on sync | cosine >= 0.85 overwrite |
| Remember/forget by chat | via plugin | read/write/search/list only |
| Bulletin scopes | global/team | global/team (matches) |
| Budgets, alpha, lambda | not documented | top 10, 5000 chars, 0.3, 0.01 |
| Shutdown flush | drain pending extraction | not verified |
| Retrieval eval | none | none |

Design sources: `vc-architecture-v1/docs/virtual-colleague/memory-autolearn.md:24-33`, `vc-architecture-v1/docs/virtual-colleague/memory-autolearn.md:114-123`, `vc-architecture-v1/docs/virtual-colleague/plugins.md:62-66`.
Code sources: sections 3.2-3.6.
