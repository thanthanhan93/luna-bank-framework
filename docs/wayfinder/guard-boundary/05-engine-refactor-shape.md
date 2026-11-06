---
label: wayfinder:grilling
status: closed
priority: 5
assignee: than.an
blocked-by: [02-guard-boundary, 03-effect-properties]
---
# Engine refactor shape

## Question

What engine change makes the boundary hold, so that the next guard does not need scattered patches?

**Inputs:** the PR 271 and PR 272 diffs.
- PR 271 adds `list(effect)` across 6 files.
- PR 272 adds result `ran` across 4 files.
- PR 271 fixture `env` points to `/tmp`.

**Candidates:**
- **Effect descriptor table:** one module owns each effect's properties, results and CLI paths.
- **`ctx.state`:** an engine-owned state directory per guard, fresh per fixture. The spec already promises staged state (`docs/spec/memory/guards.md:20`, `:113`), but the code never built it.
- **Both,** or a different shape.

**Settled by Guard boundary:** the engine provides 4 capabilities (state across events, check chooses an effect, check reaches framework code, path-less fix with a per-guard time budget), cherry-picked from PR 271 and 272 (user order), and stays open to extension. Effects ask, continue, replace, rewrite, snapshot are disabled in lint, code kept.

**To settle:**
- How the engine provides each of the 4 capabilities.
- Which commits or hunks of PR 271 and 272 to cherry-pick, and what happens to the two PRs.
- How inject queues to the next prompt where the moment has no inject path (folding relay into inject).

## Resolution

Grilled with the user 2026-11-06.

- **Effect Descriptor Table:**
  - Consolidate effect metadata, results, and CLI moment mappings into a single centralized descriptor module.
  - Replaces scattered `switch/case` and ad-hoc mappings in `guard-dispatch.mjs`, `guard-reply.mjs`, and `PATHS`.
  - Holds active definitions for `block` and `inject`. Marks disabled effects (`ask`, `continue`, `replace`, `rewrite`, `snapshot`) cleanly with spec notes.
  - Completely drops `fix` and deletes `SILENT_EFFECTS`.
- **First-class runtime state (`ctx.state`):**
  - Engine passes a standardized context `ctx` with `ctx.state.dir` (isolated per guard) into `check.mjs(event, ctx)`.
  - Eliminates dynamic framework path resolution (`import(join(BANK_FRAMEWORK, ...))`) in checks.
  - When running fixtures, engine stages an isolated, ephemeral state directory in `/tmp`, fulfilling the promise of `docs/spec/memory/guards.md:20, 113`.
- **Handling PR 271 and PR 272:**
  - **PR 271 (`tool-call-cap`):** Cherry-pick commits supporting multi-effect declarations (`list(effect)` in lint, check-chosen effect from declared list, fixture `env`), then close PR 271.
  - **PR 272 (`pull-main`):** Close without merging. Since `fix` is dropped, its infrastructure (result `ran`, stdout captures, hash checking, timeouts for background fix) is obsolete. Re-implement `pull-main` cleanly as `block` or `inject`.
- **Automatic Inject Queuing (Relay folded into Inject):**
  - For moments lacking an immediate inject delivery channel (e.g., Claude Code `turn-end`), engine queues the inject payload and drains it into the subsequent `prompt-submit` event.
  - Guard declarations only specify `effect: inject`; author never has to declare or know about `relay`.

