# 0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand

- **Status:** accepted (settled with the owner 2026-11-23 in session; the spec this ADR explains is `docs/spec/code-index/README.md`)
- **Date:** 2026-11-23
- **Relates to:** ADR 0032 (bank layers), ADR 0039 (work layer derived states); backlog grafts `graphify-stamp-and-worktree-cache`, `wip-node-overlap-between-branches`, `graphify-edge-certainty-annotations`, `graphify-drift-health-checks`.

## Context

- The owner's recurring failure: an agent claims a change is safe, a re-check shows it breaks another part; and agents spend session tokens reading the wrong files (`docs/map.md` carried a 102-line per-module catalog that duplicated the generated catalog, trimmed in commit `2b8a16fa`).
- The owner reviewed a friend's system ("syzon", data snapshot `data.rar`: nen/ky_thuat/quy_trinh/do_phu/dang_sua) that indexes business rules, code, processes and mandate coverage in one bundle with trust stamps, WIP-collision tracking and embedded health checks; it has strong data trust but no engine an agent can query.
- graphify (PyPI `graphifyy`, v0.9.115) was already in the checkout hook as a code-only AST pass, and a semantic pass over an LLM backend costs real money and has known issues (#4923 hook rebuild forgets `--code-only` scope, #4914 doc deletion re-queues all docs, #4943 interrupted extraction looks finished).
- The bank's layers already hold durable facts and work state (`docs/adr/0032-memory-bank.md`); a code index must not duplicate them.

## Decisions

1. **The code space is indexed in five layers, each answering one question class:** orientation (`docs/map.md`), code relationships (graphify), module roles (generated catalog), rationale (ADRs), behaviour (spec tree); durable facts stay in the bank. Each layer earns its place by the failure it prevents — a layer that prevents none is removed.
   - Rejected: one tool answering everything — the friend's system bundles business rules, code, processes and mandate coverage, but a bundle without a query engine cannot serve an agent, and per-tool layers keep freshness rules separate (measured: graphify rebuild per worktree 3.1s cold, 1.5s incremental; syzon's bundle is a central snapshot that goes stale on commit).
2. **graphify is the relationship engine; the checkout hook stays `--code-only`:** the AST pass costs no tokens and rebuilds per worktree; the semantic (LLM) pass over whitelisted docs runs only by hand, env-keyed, never in a hook.
   - Rejected: semantic in the hook — recurring token cost on every worktree, and upstream #4923 makes a hook rebuild forget the `--code-only` scope.
   - Rejected: `graphify hook install` as the hook owner — it rebuilds in its own scope and skips linked worktrees by design; the bank owns its hook (`hooks/git/post-checkout`).
3. **The index scope is a whitelist, not a blacklist:** `.graphifyignore` starts `/*` and re-includes allowed dirs. Scope settled 2026-11-23: code dirs (`bin/`, `adapters/`, `hooks/`, `tools/`) for AST, and `protocol/`, `rules/`, `docs/adr/`, `docs/spec/`, `docs/map.md`, `docs/project-index.md` for semantics (measured: 556KB docs, 33→34 files, $0.4044 est. deepseek cost for one full pass).
   - Rejected: indexing all docs — `docs/proposals/` alone is 1.0MB of settled history (80% of the md corpus), and the bank run measured 3234 files where 2612 were disposable session logs.
   - Rejected: blacklisting by exclusion list — every new directory would silently enter the index.
4. **Doc edges carry native confidence, and claims must honour it:** graphify stamps `confidence` (`EXTRACTED`/`INFERRED`/`AMBIGUOUS`) and `_origin` (`ast`/`semantic`) on every edge (measured run: 8551 ast vs 306 semantic edges). A claim resting on non-`EXTRACTED` edges is verified at the file before it is stated.
   - Rejected: a bank-side annotator writing `edge-meta.json` — graphify already carries the field; an extra file would duplicate it.
5. **Viz and wiki exports are for humans, never agents:** `graph.html` may be generated; `export wiki`/`obsidian` are rejected — they duplicate the spec/map/bank as a second source of truth and go stale on the next commit.
   - Rejected: committing `graph.json` to git (native merge-driver path) — +2.9MB churn per commit; per-worktree rebuild is 1.5s incremental.
   - Rejected: importing the syzon artifacts (viewer UI, process graph, mandate layer) — no engine, per-domain generator, hand-maintained layers lag (measured in `data.rar`: action_resolved 70/1128, decisions unlinked 207/499); only the graft ideas were adopted (four backlog items).
6. **Setup knowledge lives in the spec, not in tribal memory:** `docs/spec/code-index/README.md` holds the new-repo checklist (bank setup → hook → whitelist → first semantic pass with env key → probe → CLAUDE.md routing) and maintenance; `CLAUDE.md` and `docs/map.md` point to it, never restate it.

## Status

Accepted 2026-11-23. The four graft backlog items refine it (stamp, WIP overlap, certainty relay, health checks); landing them amends the spec, not this ADR.
