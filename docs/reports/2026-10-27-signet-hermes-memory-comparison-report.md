# Signet and Hermes memory vs bank (2026-10-27)

Source: Hermes memory lifecycle audit pasted by user 2026-10-27 (not stored); Signet docs read by subagent 2026-10-27 (URLs below).
Docs live under `web/docs/src/content/docs/` in Signet-AI/signetai (`docs/MEMORY.md` is 404).

## Signet facts
- Writes: explicit `remember` (episodic, no approval); background "Dreaming" LLM pass extracts semantic memories when backlog > 100k tokens or every 6h. No user approval. (pipeline-storage.md "Semantic processing: Dreaming")
- Session start: injects identity, generated `MEMORY.md`, session continuity (15 entries / 3000 tokens), recall top 10 by `importance*(1-recencyBias) + 1/(1+age_days)*recencyBias`. (hooks.md "Session Start Hook")
- Per turn: `user-prompt-submit` injects memories only when the prompt names a known entity or alias; no generic recall. (hooks.md "User Prompt Submit Hook")
- Search: FTS5 BM25 + sqlite-vec + knowledge graph traversal + local cross-encoder rerank (mxbai-rerank-xsmall-v1). (api/memory/recall-search.mdx)
- Prospective hints: at write time, generates hypothetical future queries and indexes them in FTS5. (pipeline-storage.md "Prospective hints")
- Dedup: SHA-256 of normalized text + idempotencyKey; no semantic dedup. (memory.md "Deduplication")
- Contradictions: lexical/negation/antonym heuristics, recorded in `ontology_contradictions`, block autonomous update/delete. (memory.md "Contradiction detection")
- Decay: `importance * 0.95^age_days`, hardcoded; `critical:` prefix pins (score 1.0, no autonomous delete). (memory.md "Decay and pinning")
- Forget: soft delete, 30-day recover, then cold archive and purge. (memory.md "Forget and recovery")
- Types: `rule` vs `fact`, plus procedural skill memories. (memory.md "Memory types")
- Storage: SQLite + JSONL transcripts are source of truth; `MEMORY.md` is generated, "Do not hand-edit it"; no git-diffable export. Daemon at localhost:3850 required.
- Other: OS-keychain secrets, credential redaction, 11 harnesses, cache-stable prompt split.

## Hermes audit facts
- 6+ overlapping stores (Claude auto-memory, MEMORY.md/USER.md, Signet, state.db, compactor, RuleMemory); no workflow spans search, semantic dedup, truth check, expiry.
- New SDK gateway route bypassed all configured Hermes memory lifecycles while config said enabled.
- Dedup exact text/hash only; RuleMemory captures on keywords ("never", "always", "remember"); hard rules never decay, soft confidence decays.
- "Decay does not verify falsehood."
- state.db 10.78 GB, `sessions.auto_prune:false`.

## Bank comparison
- Bank better: Markdown in git (diffable, hand-editable), semantic dedup in `curate-dedup`, rules need evidence + approval, no daemon.
- Signet better: automatic extraction, per-turn entity recall, pin, reranker, prospective hints, secret handling, more harnesses.

## Ideas for bank (not decided)
1. Per-turn entity recall: bank relies on the agent running `bank search`. Measure first: share of sessions that touched a topic with an existing note but never searched (transcripts or memory-layers eval).
2. Rule pin: `pin: true` frontmatter, `context` loads pinned rules first. Today budget shedding is by order (bin/context.mjs:62-65); `bank check` 2026-10-27 reported 5 global rules not loaded and project rules 118/100 lines. First check whether the 5 shed rules matter.
3. Prospective hints: curate writes likely queries into a note field indexed by search. Only if search misses are observed.
4. Usage tracking (from Hermes/Signet access counts): data for which rule/note to cut. Hard to measure for always-loaded rules.
5. Write-time contradiction check: low value, curate-dedup covers it.

## URLs
- https://github.com/Signet-AI/signetai/blob/main/web/docs/src/content/docs/memory.md
- https://github.com/Signet-AI/signetai/blob/main/web/docs/src/content/docs/hooks.md
- https://github.com/Signet-AI/signetai/blob/main/web/docs/src/content/docs/architecture/pipeline-storage.md
- https://github.com/Signet-AI/signetai/blob/main/web/docs/src/content/docs/api/memory/write-lifecycle.md
- https://github.com/Signet-AI/signetai/blob/main/web/docs/src/content/docs/api/memory/recall-search.mdx
