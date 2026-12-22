# Project index

Purpose: for each part of the framework, where its goal, spec, decisions, map and measures live, and which are missing.
Standard behind the columns: `prompts/skills/utility/project-standard/SKILL.md`.
This file holds pointers only; each artifact stays the owner of its content.
State read on 2026-11-14.
Each spec lists its known code-versus-intent gaps and undecided questions under its own "Open".

## Parts

The framework has three parts, one goal each (owner, 2026-11-14; goals in `docs/goals.md`):
- **bank-memory:** the bank, its guards, its work layer (backlog), and the adapters that bring it into each CLI.
- **curate:** turns session logs into rules, skills and knowledge notes.
- **orchestrate:** runs every kind of work with coding agents from a request to its deliverable.

A part has one goal and its own measures; a component inside a part has its own spec, ADRs and map, and shares the part's goal and measures.
How parts are checked is not a part: audits in `docs/spec/audit/README.md`; eval, diagnosis and design review in `docs/spec/practices/README.md`.

## How to read it

- **Goal:** what the part is for and how success is observed.
- **Spec:** how it must behave, including rejected input and failure paths; a correctness audit compares code to it.
- **ADR:** settled decisions and rejected options; a proposal is an option set before the decision.
- **Map:** where the code lives and how it runs.
- **Measure, baseline, bar:** the number that answers "does it work well", its last value, and the pass value the owner set; an effectiveness audit needs all three.
- `missing` means no artifact exists; `partial` names what the artifact lacks.

## bank-memory

- **Goal:** `docs/goals.md` "bank-memory".
- **Measure:** defined per success line in `docs/spec/audit/README.md` "Piece 2"; recorded today: rule eval pass rate (`eval/suites/memory-protocol/run.mjs`) and search recall@k, hit@1, MRR (`eval/suites/search/search.mjs`).
- **Baseline:** partial, rule eval 77/81 on 2026-10-24 (`eval/suites/memory-protocol/README.md`); no search eval baseline recorded.
- **Bar:** missing.

### Component: bank

- **Spec:** `docs/spec/memory/README.md` (inject, context switch, backlog, log and stub, recent, search, sync, check, UI).
- **ADRs:** `docs/adr/0032-memory-bank.md`, `0034-backlog-replaces-state.md`, `0036-ollama-embeddings.md`, `0037-layer-membership-definitions.md`, `0039-work-layer-derived-states.md`, `0040-rule-skill-boundary-retrieval-reachability.md`.
- **Map:** `docs/map.md`, `docs/overview/01-component-map.html`, `docs/overview/12-retrieval-context.html`, `docs/overview/06-curate.html`, `docs/overview/15-verification.html`.

### Component: adapters

- **Spec:** `docs/spec/memory/adapters.md` (one step per lifecycle event, failure rows per CLI); role x CLI x context-part matrix: `docs/spec/memory/role-context.md`.
- **ADRs:** `docs/adr/0038-pi-coding-agent-adapter.md` (historical; pi adapter removed); none for Claude Code or opencode.
- **Map:** `docs/map.md`, `docs/overview/04-adapter-parity.html`, `docs/overview/12-retrieval-context.html`.

### Component: guards

- **Spec:** `docs/spec/memory/guards.md`.
- **ADRs:** `docs/adr/0032-memory-bank.md` (amended by `docs/proposals/2026-11-01-guard-definition-and-management.md` and `docs/proposals/2026-11-06-guard-engine-v2.md`), `0041-guards-definition-and-engine.md`.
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
- **ADRs:** `docs/adr/0033-curate-trace-and-signals.md`, `0035-session-error-signals.md`, `0037-layer-membership-definitions.md`, `0040-rule-skill-boundary-retrieval-reachability.md`, `0043-curate-pipeline-shape.md`.
- **Map:** `docs/map.md`, `docs/overview/06-curate.html`.
- **Measure:** defined per success line in `docs/spec/audit/README.md` "Piece 2"; not yet computed.
- **Baseline:** missing.
- **Bar:** missing.

## orchestrate

- **Goal:** `docs/goals.md` "orchestrate".
- **Spec:** `docs/spec/orchestrate/README.md`; behaviour owners are pstack `poteto-mode`, `prompts/pstack/bank.md`, `prompts/pstack/models.md`, `prompts/bots/bot.md`, `prompts/commands/lead/SKILL.md`, `prompts/protocol/dispatch.md`, `prompts/protocol/backlog.md` and `prompts/agents/`.
- **ADRs:** `docs/adr/0045-orchestrator-picks-per-unit-effort.md`; `docs/adr/0042-orchestrate-one-item-loop.md` is superseded (the orchestrate skill family is archived).
- **Map:** `docs/map.md` "Annotated directory tree" (`prompts/pstack/`, `prompts/agents/`), `docs/overview/11-backlog-orchestrate.html`.
- **Measure:** defined per success line in `docs/spec/audit/README.md` "Piece 2"; not yet computed.
- **Baseline:** partial, one day: about $374 in the top sessions, about 25-35% avoidable waste (bank `work/luna-bank-framework/backlog/session-cost-discipline.md` Notes).
- **Bar:** missing.

## Not indexed yet

- **Out of this index for now (owner, 2026-11-14):** coordinator (proposal `docs/proposals/2026-11-11-multi-task-coordinator.md`; its spec was removed by the owner on 2026-11-23).
- **Inside bank-memory, not yet listed as components:** eval (search and sync are steps of the bank spec).
