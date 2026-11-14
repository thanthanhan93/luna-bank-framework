# Project index

Purpose: for each part of the framework, where its goal, spec, decisions, map and measures live, and which are missing.
Standard behind the columns: `$MEMORY_BANK/personal_policies/project-standard.md` (owner's personal standard, outside this repo).
This file holds pointers only; each artifact stays the owner of its content.
State read on 2026-11-14.
Each spec lists its known code-versus-intent gaps and undecided questions under its own "Open".

## Parts

The framework has three parts, one goal each (owner, 2026-11-14; goals in `docs/goals.md`):
- **bank-memory:** the bank, its guards, its work layer (backlog), and the adapters that bring it into each CLI.
- **curate:** turns session logs into rules, skills and knowledge notes.
- **orchestrate:** runs every kind of work with coding agents from a request to its deliverable.

A part has one goal and its own measures; a component inside a part has its own spec, ADRs and map, and shares the part's goal and measures.

## How to read it

- **Goal:** what the part is for and how success is observed.
- **Spec:** how it must behave, including rejected input and failure paths; a correctness audit compares code to it.
- **ADR:** settled decisions and rejected options; a proposal is an option set before the decision.
- **Map:** where the code lives and how it runs.
- **Measure, baseline, bar:** the number that answers "does it work well", its last value, and the pass value the owner set; an effectiveness audit needs all three.
- `missing` means no artifact exists; `partial` names what the artifact lacks.

## bank-memory

- **Goal:** `docs/goals.md` "bank-memory".
- **Measure:** partial, rule eval pass rate (`eval/run.mjs`) and search recall@k, hit@1, MRR (`eval/search.mjs`); no measure of retrieval in real sessions.
- **Baseline:** partial, rule eval 77/81 on 2026-10-24 (`eval/README.md` "Baseline"); no search eval baseline recorded.
- **Bar:** missing.

### Component: bank

- **Spec:** `docs/spec/memory/README.md` (inject, context switch, backlog, log and stub, recent, search, sync, check, UI).
- **ADRs:** `docs/adr/0032-memory-bank.md`, `0034-backlog-replaces-state.md`, `0036-ollama-embeddings.md`, `0037-layer-membership-definitions.md`, `0039-work-layer-derived-states.md`, `0040-rule-skill-boundary-retrieval-reachability.md`.
- **Map:** `docs/map.md`, `docs/overview/12-retrieval.html`, `docs/overview/03-knowledge-lifecycle.html`.

### Component: adapters

- **Spec:** `docs/spec/memory/adapters.md` (one step per lifecycle event, failure rows per CLI).
- **ADRs:** `docs/adr/0038-pi-coding-agent-adapter.md` (pi only); none for Claude Code or opencode.
- **Map:** `docs/map.md`, `docs/overview/04-adapter-parity.html`, `13-opencode-context-load.html`, `14-claude-context-load.html`.

### Component: guards

- **Spec:** `docs/spec/memory/guards.md`.
- **ADRs:** `docs/adr/0032-memory-bank.md` (amended by `docs/proposals/2026-11-01-guard-definition-and-management.md` and `docs/proposals/2026-11-06-guard-engine-v2.md`); no guard ADR of its own.
- **Map:** `docs/map.md`, `docs/overview/10-guard-engine.html`.
- **Serves:** the "Followed" line of `docs/goals.md` "bank-memory".

### Component: backlog (work layer)

- **Spec:** `docs/spec/memory/README.md` (backlog verbs and backlog sync steps).
- **ADRs:** `docs/adr/0034-backlog-replaces-state.md`, `0039-work-layer-derived-states.md`.
- **Map:** `docs/map.md`, `docs/overview/11-backlog-orchestrate.html`.
- **Main user:** orchestrate (item, link, worktree); the code and spec belong to bank-memory.

## curate

- **Goal:** `docs/goals.md` "curate".
- **Spec:** `docs/spec/memory/curator.md`.
- **ADRs:** `docs/adr/0033-curate-trace-and-signals.md`, `0035-session-error-signals.md`, `0037-layer-membership-definitions.md`, `0040-rule-skill-boundary-retrieval-reachability.md`.
- **Map:** `docs/map.md`, `docs/overview/06-curate.html`.
- **Measure:** named, not recorded: share of written notes later corrected or invalidated, share of runs failing on pipeline bugs (bank `work/luna-bank-framework/docs/2026-11-14-audit-inputs-spec.md`).
- **Baseline:** missing.
- **Bar:** missing.

## orchestrate

- **Goal:** `docs/goals.md` "orchestrate".
- **Spec:** `docs/spec/orchestrate/README.md`; points where a proposal is unsettled are marked open.
- **ADRs:** missing.
- **Proposals, not settled into an ADR:**
  - `docs/proposals/2026-10-24-orchestrate-briefs.md` (accepted 2026-10-24)
  - `docs/proposals/2026-10-25-orchestrate-one-item.md` (accepted 2026-10-25)
  - `docs/proposals/2026-11-01-orchestrate-audit-fixes-options.md` (no status line)
  - `docs/proposals/2026-11-08-auto-mode-override-block.md` (proposed)
  - `docs/proposals/2026-11-08-pstack-gap-import.md` (no status line)
  - `docs/proposals/2026-11-09-task-tiers-in-orchestrate.md` (draft)
- **Map:** `docs/map.md` "agent-skills", `docs/overview/11-backlog-orchestrate.html`.
- **Measure:** named, not recorded: avoidable waste share of session cost, spawns on their pick-model band, cost per deliverable against a single-agent run (bank `work/luna-bank-framework/docs/2026-11-14-audit-inputs-spec.md`).
- **Baseline:** partial, one day: about $374 in the top sessions, about 25-35% avoidable waste (bank `work/luna-bank-framework/backlog/session-cost-discipline.md` Notes).
- **Bar:** missing.

## Not indexed yet

- **Out of this index for now (owner, 2026-11-14):** coordinator (spec `docs/spec/coordinator/README.md`, proposal `docs/proposals/2026-11-11-multi-task-coordinator.md`).
- **Inside bank-memory, not yet listed as components:** eval (search and sync are steps of the bank spec).
