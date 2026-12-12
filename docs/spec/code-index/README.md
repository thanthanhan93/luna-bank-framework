# Code index

## Purpose

The code index serves `docs/goals.md` § Framework by helping agents find the right context and assess the effects of code changes.

## Terms

- **Fresh graph**: a graph whose successful freshness stamp matches the current Git HEAD, or whose diff from the stamped commit to HEAD touches no file under `bin/`, `adapters/`, `hooks/`, or `tools/`; this check does not detect uncommitted changes.
- **Semantic pass**: model-based extraction of the whitelisted documentation.

## Owners

- `docs/policies/graphify.md`: relationship queries, freshness, confidence and maintenance rules.
- `prompts/commands/map/SKILL.md`: maintaining the map.
- `prompts/protocol/knowledge.md`: bank knowledge.

## Interfaces

- **Reads**: repository code, whitelisted documentation, Git HEAD and graph freshness stamp.
- **Writes**: a per-worktree graph and freshness stamp; `tools/graphify-fresh/graphify-fresh.mjs` alone writes and judges the stamp, and the git hooks call it; the module catalog is generated from repository modules.
- **Consumers**: agents use the map for orientation, graphify for relationships, the catalog for module roles, specs for behaviour, ADRs for rationale and bank search for durable knowledge.

## Steps

### 1. Set up

**Trigger/Input**: `bank setup` in a repository; graphify availability.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| graphify CLI | normal | setup installs its skills for supported CLIs | - | test: bin/feature/setup-skills.test.mjs "graphify step: installs per-CLI skills, fail-open without the CLI" |
| graphify CLI | absent | setup prints an installation hint and continues | graphify remains unavailable | test: bin/feature/setup-skills.test.mjs "graphify step: installs per-CLI skills, fail-open without the CLI" |

### 2. Check freshness

**Trigger/Input**: graph freshness check in a Git worktree.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| freshness stamp | normal: successful stamp matches HEAD, or diff to HEAD touches no file under `bin/`, `adapters/`, `hooks/`, or `tools/` | `OK`, exit 0 | - | test: tools/graphify-fresh.test.mjs "graphify-fresh: prints OK and exits 0 when meta.json has ok:true and matching head_sha"; test: tools/graphify-fresh.test.mjs "graphify-fresh: prints OK and exits 0 when commits since head_sha only touch docs" |
| freshness stamp | missing, invalid, unsuccessful, unknown/invalid SHA (fail closed), or diff to HEAD touches `bin/`, `adapters/`, `hooks/`, or `tools/` | `STALE`, exit 1 | rebuild before relying on the graph | test: tools/graphify-fresh.test.mjs "graphify-fresh: prints STALE and exits 1 when meta.json is missing"; test: tools/graphify-fresh.test.mjs "graphify-fresh: prints STALE and exits 1 when meta.json is unparseable JSON"; test: tools/graphify-fresh.test.mjs "graphify-fresh: prints STALE and exits 1 when ok is false"; test: tools/graphify-fresh.test.mjs "graphify-fresh: prints STALE and exits 1 when head_sha mismatches current git HEAD"; test: tools/graphify-fresh.test.mjs "graphify-fresh: prints STALE and exits 1 when commits since head_sha touch code dirs" |

### 3. Maintenance

**Trigger/Input**: a new worktree, a merge, changed whitelisted docs or a stale graph; maintenance follows `docs/policies/graphify.md`.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| new worktree | normal | its graph is copied from main, refreshed only when the copied stamp is not fresh for the new HEAD, and stamped | - | test: tools/graphify-fresh/git-hooks.test.mjs "post-checkout: new worktree reuses the main graph without update when commits since the main stamp touch no code dir, and updates when they touch one"; test: tools/git-hooks.test.mjs "post-checkout: new worktree copies full main graphify-out without re-extracting when main stamp is fresh"; test: tools/git-hooks.test.mjs "post-checkout: new worktree copies main graphify-out and runs incremental update when main stamp mismatches"; test: bin/feature/setup.test.mjs "post-checkout hook: main graph unavailable extracts a graph and stamps it" |
| graphify | unavailable during new-worktree setup | checkout continues and freshness is marked unsuccessful | rebuild when graphify is available | test: tools/git-hooks.test.mjs "post-checkout: unavailable graphify lets new worktree checkout succeed and stamps ok:false (STALE)" |
| manual freshness stamp | graph exists | successful stamp records current HEAD and graph digest | - | test: tools/graphify-fresh.test.mjs "graphify-fresh --stamp: writes ok:true meta.json when graph.json exists and makes check OK" |
| manual freshness stamp | graph missing | `STALE`, exit 1 | build the graph before stamping | test: tools/graphify-fresh.test.mjs "graphify-fresh --stamp: prints STALE and exits 1 when graph.json is missing" |
| failed build stamp | graph build or copy failed | `graphify-fresh --stamp-error <reason>` writes an unsuccessful stamp at HEAD; check prints `STALE` | - | test: tools/graphify-fresh/graphify-fresh.test.mjs "graphify-fresh --stamp-error: writes an ok:false stamp with the reason at HEAD and makes check STALE" |

### 4. Ask

**Trigger/Input**: an agent needs orientation, a code relationship, a module role, behaviour, rationale or durable knowledge.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| relationship question | normal | graphify is queried and confidence is reported per its policy | - | prompt: docs/policies/graphify.md § Quoting conclusions |
| relationship claim | based on a non-`EXTRACTED` edge | agent opens the source before stating the claim | claim is not stated without verification | prompt: docs/policies/graphify.md § Quoting conclusions |

## Invariants

| Invariant | Proven by |
|---|---|
| Graph relationship claims follow the graphify policy. | prompt: docs/policies/graphify.md § Quoting conclusions |

## Reference

- `docs/adr/0044-code-index-layering.md`: index layers, scope and decisions.
- `docs/map.md`: repository orientation and entry points.

## Open

### Code versus intent

- `hooks/git/post-checkout:125`: a stale copied graph uses `graphify update` when available, whereas ADR 0044 specifies a code-only checkout hook; whether that update can run semantic extraction is not established here.

### Undecided

- Whether agents use community labels and whether the bank repository needs its own graph.
