# Rework memory philosophy toward tiered memory

Status: discussion, no decisions yet.
Captured 2026-10-28 for a fresh session to pick up.
Source research: `knowledge/global/claude-mem.md` (v15.4 source-verified + official docs), log `log/2026-10-28-0649-claude-mem-docs-research.md`.

## Trigger

The user judges claude-mem's features clearly superior and wants a philosophy rework for the bank, borrowing what is worth borrowing without giving up the bank's core values.

## How the two systems differ (one paragraph)

Luna is curated semantic memory: evidence-gated rules (always loaded), knowledge notes (INDEX + `bank search` FTS5+semantic), manual end-loaded session logs with hook stubs as fallback. claude-mem is automatic episodic memory: hooks capture every tool call, an LLM compresses into typed observations in SQLite, retrieval is progressive disclosure (index ~50-100 tok/row -> timeline -> details ~500-1,000 -> raw evidence <=64KB, ~10x savings vs upfront RAG). The strengths do not overlap: claude-mem has no rules layer, no evidence gate, no curation approval, no git-diffable data; luna has no automatic capture, no cost-visible tiered retrieval, no perception tools, no corpora.

## Gaps worth borrowing

- Automatic capture: hooks observe per tool call, agent zero effort (luna logs are end-loaded and depend on the agent remembering; stubs are thin, no LLM compression). PostToolUseFailure captures failed calls; edge skip-list filters noise tools.
- Progressive disclosure with visible cost: every index row carries a ~token estimate; the agent makes ROI decisions; 4 layers with raw evidence as never-default layer 4. Luna's INDEX and search output carry no cost signal.
- Perception of the present: smart_outline/unfold (~1-2% of file) + by-file context injection, so "do not store what the repo shows" gets a tool answer.
- Corpora: topic packs, prime once query many (luna /curate only distills permanent notes).
- Measured token economics: waste ratio (relevant/total >80%), selective fetching, time-to-relevant-info; luna's eval measures recall only.
- Title discipline: summaries specific, actionable, self-contained, searchable, ~10 words.

## Not borrowed (with corrected reasons)

- SQLite as source of truth: ADR 0032 rejected it (not diffable); markdown/git stays; indexes are rebuildable caches.
- LLM-only uncurated memory at the semantic tier: violates the evidence principle. Resolution: the episodic tier may be lossy because it is a pointer into the transcript (verifiable); the semantic tier may not.
- External-system dependencies (Bun runtime, Express worker, third-party plugin machinery): the criterion is external dependency, not operational complexity - a viewer like `bank ui` (pure stdlib) is borrowable (user correction 2026-10-28).
- Provider lock (claude-mem corpora hardcode the Claude Agent SDK).

## Proposed philosophy: 5 pillars

1. Episodic + semantic, one bank: Work = episodic (auto-captured, lossy, pointer to transcript, high volume); Knowledge + Rules = semantic (curated, evidence-gated). Capture is a byproduct of work, not a session-end chore.
2. Write cheap, read tiered, cost visible: index card (<=80 chars) -> card + chunk (~100-300 tok) -> full body -> raw evidence (transcript, never default); every tier shows its ~token cost.
3. Memory is past, perception is present: never store repo-visible facts; give cheap eyes on the present instead.
4. Agent appends, human erases: already true; state it as a pillar.
5. Token cost is a measured property per tier: compression ratio and cost-per-retrieval in eval, not only recall.

## Luna-native translation (no daemon, no new deps)

"hooks enqueue, worker processes async" maps to: hooks spool raw events to a per-session JSONL on disk (crash-safe, exit 0 always); LLM compression runs detached at SessionEnd or inside /curate; observations land as markdown (typed, files, transcript pointer). Layer 4 raw evidence = the transcript, which stubs already point at.

## Options

| Option | What it does | Gain | Cost/risk |
|---|---|---|---|
| 1A Restate + gap-fill (recommended) | Rewrite Principles around 5 pillars; each gap a backlog item | Keeps git, curation, zero external deps; clear direction | Drift if items never built |
| 1B Dual-run claude-mem as episodic engine | claude-mem captures now; bank stays semantic | Auto-capture today, zero build | Two stores, provider fragility, uncurated noise |
| 1C Port claude-mem architecture | Build worker, generator, SQLite observations | Full control, one system | Weeks; breaks ADR 0032, external deps |

Recommendation: 1A, keeping claude-mem installed as a living lab to measure real costs before building each tier.

## Open questions (block the proposal)

1. First feature to prioritize: cost-visible INDEX/search, auto-capture (spool + curate compression), smart tools, corpora?
2. Episodic store format: markdown in the bank (git-diffable, curator-readable) vs rebuildable cache from transcript + spool?
3. LLM in the write path: accept cost and hallucination risk at the episodic tier? Provider 9router?
4. Keep claude-mem running in parallel as the measurement lab?

## After decisions

Write `docs/proposals/<date>-<slug>.md` in the repo, amend ADR 0032 ("amended by <proposal>"), then queue implementation items.
