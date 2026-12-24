# Code index

## Purpose

The code index serves `docs/goals.md` § Framework by helping agents find the right context and assess the effects of code changes.

## Terms

- **Fresh graph**: a graph whose successful freshness stamp matches the current Git HEAD, or whose diff from the stamped commit to HEAD touches none of the source code directories (`bin/`, `adapters/`, `hooks/`, `tools/`); this check does not detect uncommitted changes.
- **Semantic pass**: model-based extraction of the whitelisted documentation.

## Owners

- `docs/policies/graphify.md`: relationship queries, freshness, confidence and maintenance rules.
- `prompts/commands/map/SKILL.md`: maintaining the map.
- `prompts/protocol/knowledge.md`: bank knowledge.

## Interfaces

- **Reads**: repository code, whitelisted documentation, Git HEAD and graph freshness stamp.
- **Writes**: a per-worktree graph and freshness stamp, written and judged solely by the graph freshness check and called by the git hooks; the module catalog is generated from repository modules.
- **Consumers**: agents use the map for orientation, graphify for relationships, the catalog for module roles, specs for behaviour, ADRs for rationale and bank search for durable knowledge.

## Steps

### 1. Set up

**Trigger/Input**: `bank setup` in a repository; graphify availability.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| graphify CLI | normal | setup installs its skills for supported CLIs | - |
| graphify CLI | absent | setup prints an installation hint and continues | graphify remains unavailable |

### 2. Check freshness

**Trigger/Input**: graph freshness check in a Git worktree.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| freshness stamp | normal: successful stamp matches HEAD, or diff to HEAD touches none of `bin/`, `adapters/`, `hooks/`, or `tools/` | `OK`, exit 0 | - |
| freshness stamp | missing, invalid, unsuccessful, unknown/invalid SHA (fail closed), or diff to HEAD touches `bin/`, `adapters/`, `hooks/`, or `tools/` | `STALE`, exit 1 | rebuild before relying on the graph |

### 3. Maintenance

**Trigger/Input**: a new worktree, a merge, changed whitelisted docs or a stale graph; maintenance follows `docs/policies/graphify.md`.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| new worktree | normal | its graph is copied from main, refreshed only when the copied stamp is not fresh for the new HEAD, and stamped | - |
| graphify | unavailable during new-worktree setup | checkout continues and freshness is marked unsuccessful | rebuild when graphify is available |
| manual freshness stamp | graph exists | successful stamp records current HEAD and graph digest | - |
| manual freshness stamp | graph missing | `STALE`, exit 1 | build the graph before stamping |
| failed build stamp | graph build or copy failed | `--stamp-error <reason>` writes an unsuccessful stamp at HEAD; check prints `STALE` | - |

### 4. Ask

**Trigger/Input**: an agent needs orientation, a code relationship, a module role, behaviour, rationale or durable knowledge.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| relationship question | normal | graphify is queried and confidence is reported per its policy | - |
| relationship claim | based on a non-`EXTRACTED` edge | agent opens the source before stating the claim | claim is not stated without verification |

## Invariants

- Graph relationship claims follow the graphify policy.

## Reference

- `docs/adr/0044-code-index-layering.md`: index layers, scope and decisions.
- `docs/map.md`: repository orientation and entry points.

## Open

- Whether agents use community labels and whether the bank repository needs its own graph.
