# Coding standards
Reviewers and implementers check code against this file.

## Rules for new code (apply now)
- Stack: Node.js ≥22.5 (`node:path` `matchesGlob`), ESM `.mjs`, no npm deps in this repo's code; external tools the bank uses are an ADR decision.
- One owner per invariant: a bank file format, path or regex (run id, project name, `.cache` root, stub marker, layer list) lives in exactly one module; everyone else imports it. No private copies (copies cause drift and shotgun surgery).
- An environment assumption is an invariant: a tunable threshold, timeout, time window or default path/host/model is a key in `config/defaults.json`, overridable by env and read through `cfg()` (`bin/infra/config.mjs`). A literal scattered in code is a private copy.
- A shared mechanism has one owner too: reading, writing, parsing or spawning for a stored format goes through that format's owner. A swallowed error is a decision: the fallback is set before the `try` (fail-open for probes, cleanup and hook paths); an error that silently changes a stored-data result (a failed parse or write) is reported.
- Placement test: an answer that changes when a file format changes belongs in an entity module; one that changes when a flow changes belongs in a feature module.
- A module has one reason to change: a new function joins a module only if it shares the flow or format of its exports (placement test). Size is a signal to re-run the test, not a rule.
- A function does one step of its flow: a body made of several independent steps (a list of checks, several phases) splits into named functions, one per step, so a change to one step cannot touch another. Review item: a machine cannot judge a step.
- Enforcement: a rule a machine can check gets a structure test in `bin/map.test.mjs`; a rule it cannot check is named as a review item.
- Imports go one way, no cycles, never upward: `bin/bank.mjs`/`bin/cmd/` (entry) → `feature/` → `entity/` → `infra/`; `source/` (CLI transcript readers) sits at the edge, below `feature/` and above `infra/` only.
- `bin/cmd/` files are thin descriptors descriptors whose shape and names `bin/registry.mjs` owns; a new command is one descriptor + one domain module.
- Cold commands are lazy-loaded at the registry level (`bin/registry.mjs` `load`); top-level `../feature/` imports in cold command descriptors are acceptable.
- A behaviour change updates its spec in `docs/spec/` in the same PR; a fixed "Code versus intent" item leaves Open.
- Hook and adapter standards (hot path, process boundary, recorded payloads): see `docs/policies/hook-standards.md`.

## Invariants (the test that holds each)
- Import direction and thin `cmd/`: `structure[imports]`, `structure[cmd-thin]`.
- One owner per file format, path or regex: `structure[owners]`; layer-name arrays: `structure[layers]`.
- No timeout literals, no env reads outside `bin/infra/config.mjs`: `structure[timeouts]`, `structure[envnames]`.
- Review items (no machine check): single reason to change, one step per function, comments, spec updated in the same PR.

## Architecture (as built)
Layers, imports point down only: `cmd` → `feature` → `entity` → `infra`, with `source/` (CLI transcript readers) at the edge.
Layers are folders under `bin/` (`cmd/`, `feature/`, `entity/`, `infra/`, `source/`); the import test reads folder names.
One `LAYERS` table (`entity/layers.mjs`) replaces hand-copied `rules`/`knowledge`/`skills` arrays; `curate-inputs` is the one exception (see the proposal, 4B).
Structure tests in `bin/map.test.mjs` plus contract tests on recorded adapter fixtures enforce it.
Migration order and open questions: `docs/proposals/2026-10-31-code-architecture.md`.

## Design philosophy
- Small change (default): a bug fix or small adjustment uses the smallest change that solves the problem; no new design branches.
- Redesign from first principles: when a new requirement makes a foundational assumption false, do not bolt it on. Redesign as if the requirement had been there from the start, propagate through every reference (types, docs, examples, rationale), and deliver as small incremental diffs.
- Boundary: an assumption is false when the requirement forces edits across several modules, or when one invariant ends up with more than one owner (see "Rules for new code"). Then redesign; otherwise small change.
- Review: reject a diff that adds a dependency edge or a private copy of an invariant only to avoid touching the existing design.

## Comments
- Keep only: external dependency, platform or protocol rules with their source; the module's first-line role comment with its `Used by:` text (`tools/module-catalog.mjs` reads it); public API doc comments; legal headers, `prettier-ignore`, and issue/RFC links.
- Fix everything else by rename, extract or type, never by a comment; review rejects trailing comments, narration and commented-out code.

## Tests
- Assert behavior users or callers observe (see `principle-test-behavior-not-implementation`); never test constants or export lists.
- No literal `pstack` or dependency versions (read `prompts/pstack/version`), no dates, no network, and no sleeps.
