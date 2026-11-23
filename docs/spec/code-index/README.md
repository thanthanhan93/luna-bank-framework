# Code index: how this code space is indexed and asked

## Purpose

Serves the goal in `docs/goals.md` section "Framework": every coding action (write, edit, review) starts from a correct picture of the code space, so edits do not break other parts and agents read the codebase like a maintainer instead of guessing.

## Terms

- **Layer (of the index)**: one indexed view of the code space, with its own source of truth, freshness rule and question it answers.
- **Semantic pass**: the LLM extraction over whitelisted docs; runs by hand, never in a git hook.
- **Whitelist**: `.graphifyignore` that excludes everything at root (`/*`) then re-includes allowed dirs (`!`) — the index scope is what is re-included, not what is excluded.
- **Stale graph**: `graphify-out/graph.json` whose build does not match the current working tree.

## Layers

| Layer | Holds | Built by | Question it answers | Failure it prevents |
|---|---|---|---|---|
| `docs/map.md` | orientation and routing | hand-written, linted by `bin/map.test.mjs` | "where do I start for task X?" | wandering, reading the wrong files |
| Graphify graph (`graphify-out/graph.json`) | code relationships + doc links | `graphify extract`; AST in `hooks/git/post-checkout` (code-only, per worktree), semantic by hand | "who calls A / what breaks if A changes?" | fixing A and breaking B |
| Module catalog (`docs/overview/specs/09-module-catalog.json`) | role of every module, layer membership | `node tools/module-catalog.mjs`, drift test `tools/module-catalog.test.mjs` | "what does module M do, which layer is it in?" | placing code in the wrong layer, breaking imports-go-down |
| ADR (`docs/adr/`) | why the code is as it is | hand-written, append-only after acceptance | "why is it built this way?" | reverting a settled decision |
| Spec tree (`docs/spec/<system>/`) | how each system must behave | hand-written | "how does system X work, what is its contract?" | editing against the contract |
| Bank knowledge (`$MEMORY_BANK/knowledge/`) | durable facts, including ones outside this repo | sessions per `protocol/knowledge.md` | "what is already known about this?" | re-discovering recorded facts |

## Asking

| Question | Ask |
|---|---|
| where do I start for task X | read `docs/map.md` "Start here by task" |
| who calls A / what breaks if A changes | `graphify affected "A"` |
| what is symbol A, what does it connect to | `graphify explain "A" --all` |
| what does module M do | module catalog JSON spec + `graphify explain` |
| why is it built this way | `docs/adr/` (search by topic) |
| how does system X behave | `docs/spec/<system>/README.md` |
| is this already known | `node bin/bank.mjs search <terms>` |

Every claim about code relationships carries the graphify output it came from, or the `path:line` it was verified at; the graph marks each edge with `confidence` (`EXTRACTED`/`INFERRED`/`AMBIGUOUS`) and `_origin` (`ast`/`semantic`) — a claim resting on non-`EXTRACTED` edges is verified by opening the file before it is stated.

## Setup for a new repo

1. `bank setup` installs the graphify skill per CLI (`graphifyStep()`, fail-open when the CLI is absent).
2. The repo keeps a bank-owned `hooks/git/post-checkout` (and post-merge path) that runs `graphify extract . --code-only` — code-only and fail-open; it never runs a semantic pass (known issue #4923: a hook rebuild forgets the scope).
3. Write `.graphifyignore` as a whitelist: `/*` first, then `!` for every dir that belongs in the index, then re-exclusions for unwanted subtrees (this repo excludes `docs/proposals/`, `docs/reference/`, `docs/reports/`, `docs/research/`, `docs/goals.md`, `docs/wayfinder/`, `docs/plans/`, `*.html`, `bin/feature/serve.html`).
4. Run the first semantic pass by hand: `DEEPSEEK_API_KEY=<key> graphify extract . --backend deepseek --json --max-concurrency 16`; the key travels in the command env only and is never committed or written to a file.
5. Verify the probe: the run's scan line lists files found vs classified; the count must match the whitelist before the result is trusted.
6. Route agents through `CLAUDE.md` (relationship questions go to graphify; orientation goes to `docs/map.md`).

## Maintenance

- Re-extract semantics by hand when whitelisted docs change; incremental runs re-chunk only changed files (measured 2026-11-23: 34 files re-extracted, 291 cached, $0.4044 est. deepseek cost, 183,401 in / 245,200 out tokens).
- After changing `.graphifyignore`, stale nodes of removed files are purged by `graphify update . --force` at zero LLM cost (measured 2026-11-23: 22 stale nodes purged, semantic edges untouched; graphify keeps its own backup of the previous semantic graph under `graphify-out/<date>/`); a full `graphify extract --force` re-runs the semantic pass and costs ~$0.40 — only for scope-wide rebuilds.
- `graphify update --force` also regenerates `GRAPH_REPORT.md` and `graph.html` free (communities named by hub node, not LLM) — the human-facing views; agent-facing answers come from the graph itself.
- AST freshness per worktree comes from the checkout and merge hooks, which write `graphify-out/meta.json` (`head_sha`, `graph_sha256`, `checked_at`, `ok`), including `ok: false` on failure; staleness is checked with `node tools/graphify-fresh.mjs` (re-stamped after manual extract with `--stamp`).

## Invariants

- The checkout hook never runs a model: semantic passes are always explicit, env-keyed, hand-triggered.
- `graphify-out/` is never committed; the graph is rebuilt per worktree, not shared.
- Every indexed doc tree is whitelisted in `.graphifyignore`, never enumerated in a command flag.
- No index layer duplicates another's question: rationale lives only in ADRs, behaviour only in specs, orientation only in `docs/map.md`.

## Reference

- ADR: `docs/adr/0044-code-index-layering.md` (why this layering, what was rejected).
- Backlog: `graphify-stamp-and-worktree-cache` (in flight), `wip-node-overlap-between-branches` (parked, triage), `graphify-drift-health-checks` (dropped by owner 2026-11-23), `graphify-edge-certainty-annotations` (landed: PR #581).
- Related: `docs/spec/memory/README.md` (the bank, the sibling context layer), `protocol/knowledge.md`, `agent-skills/user-invoked/map/SKILL.md`.

## Open

- Communities are LLM-named (`graphify label`, deepseek, 132 communities, 2026-11-23); whether any agent question actually reads them is undecided — revisit if unused after a few sessions.
- The bank repo has its own `graphify-out/` (one abandoned build); undecided whether the bank keeps a graph at all — its corpus is prose, and `bank search` may cover it.
