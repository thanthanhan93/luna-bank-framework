# Coding standards
Scope: `bin/`, `adapters/`, `hooks/`, `tools/`, `eval/`, `guards/`. Reviewers and implementers check code against this file.

## Global
- Stack: Node.js ≥22.5 (`node:path` `matchesGlob`), ESM `.mjs`; external tools the bank uses are an ADR decision.
- Enforcement: a rule a machine can check gets a structure test in `bin/map.test.mjs`, named in parentheses at the end of the rule; a rule with no named test is a review item. When code breaks a rule, fix the code or change the rule by decision; never rewrite a rule to describe the code.

## Structure

### Ownership & invariants
- One owner per invariant: a bank file format, path or regex (run id, project name, `.cache` root, stub marker, layer list) lives in exactly one module; everyone else imports it. No private copies (copies cause drift and shotgun surgery) (`structure[owners]`, `structure[layers]`).
- A shared mechanism has one owner too: reading, writing, parsing or spawning for a stored format goes through that format's owner; every detached or own-process-group child in `bin/`, `adapters/`, `hooks/`, `guards/` spawns through `bin/infra/detach.mjs` (env allowlist, injectable spawn), the only file with a `detached:` property (`structure[detach]`). A swallowed error is a decision: the fallback is set before the `try` (fail-open for probes, cleanup and hook paths); an error that silently changes a stored-data result (a failed parse or write) is reported (`structure[swallow]`).

### Module & function shape
- Placement test: an answer that changes when a file format changes belongs in an entity module; one that changes when a flow changes belongs in a feature module.
- A module has one reason to change: a new function joins a module only if it shares the flow or format of its exports (placement test). Size is a signal to re-run the test, not a rule.
- A function does one step of its flow: a body made of several independent steps (a list of checks, several phases) splits into named functions, one per step, so a change to one step cannot touch another. Review item: a machine cannot judge a step.

### Imports & layering
- Imports go one way, no cycles, never upward: `bin/bank.mjs`/`bin/cmd/` (entry) → `feature/` → `entity/` → `infra/`; `source/` (CLI transcript readers) sits at the edge, below `feature/` and above `infra/` only (`structure[imports]`).
- A `bin/cmd/` file is a thin descriptor that imports only `feature/`; `bin/registry.mjs` owns command names, help lines and the descriptor shape; a new command is one descriptor + one domain module (`structure[cmd-thin]`).
- Loading the command registry loads no command, and a hot command's import closure reaches no cold module (`structure[hotpath]`, `structure[hotpath-registry]`).
- `bin/feature/` is one folder per domain; a domain imports lower layers and the domains its DAG allows, never the `bin/feature/` root. Code two domains share moves down to `entity/` (`structure[feature-acyclic]`).

### Outer folders
- `tools/` and `eval/` are dev-only leaves: `bin/`, `adapters/`, `hooks/`, `guards/` never import them.
- `adapters/` and `hooks/` reach `bin/` by spawning `bin/bank.mjs`; their one `bin/` import is `bin/infra/detach.mjs`, a leaf that imports `node:` builtins only (`bin/infra/detach.test.mjs`); the adapter import is `structure[boundary]`.
- A guard's `check.mjs` imports `node:` builtins or a module of a sibling guard folder of the same scope (`../<id>/<file>.mjs`); `bin/` reads guards as data, never imports them.

### Tools
A tool is a script a developer, CI or a skill runs from the checkout; the bank never loads it.
- A tool imports only `bin/infra/`, `bin/source/`, guard `check.mjs` and packages (`structure[tools]`).
- One folder per tool: `tools/<name>/<name>.mjs` plus its helpers, tests and fixtures.
- No tool imports another tool; shared code lives in `bin/`.
- A one-off script is not a tool: delete it after use.
- First line: `// Tool: <what>. Run: <command>. Used by: <CI | skill | owner>.` (`structure[tool-header]`).

## Environment & config
- An environment assumption is an invariant: a tunable threshold, timeout, time window or default path/host/model is a key in `config/defaults.json`, overridable by env and read through `cfg()` (`bin/infra/config.mjs`). A literal scattered in code is a private copy (`structure[timeouts]`, `structure[envnames]`).
- Timeouts and git probes: give any timeout, sleep or poll an env override from the start (fixed short values flake under CPU load); code that probes git takes a generous timeout from `gitMs()` in `bin/infra/git.mjs` (a fail-open timeout under load silently drops project rules) (`structure[git-timeout]`).

## Contracts & checks
- Prompt path contract: every `prompts/...` string literal in `bin/`, `hooks/`, `adapters/`, `guards/`, `eval/`, `tools/` resolves against the repo root (a placeholder like `prompts/agents/<role>.md` resolves when parent dir and at least one matching entry exist). The contract test `bin/prompt-refs.test.mjs` fails naming each referencing file and line (`structure[prompt-refs]`). The rename/move/delete workflow lives in `prompts/skills/evaluation/evaluate-prompt-change/SKILL.md` ("Layers").
- Specs (`docs/spec/`): edit only when promised behaviour changes — write the spec first, then the code; a bug fix, refactor or rename edits no spec, and no code PR has to edit eval or audit docs (`prompts/skills/utility/project-standard/SKILL.md`).
- Lint: CI step `Lint` in `.github/workflows/ci.yml` runs pinned `npx eslint@9.39.5` over `bin adapters tools eval guards` and fails on any error; the rule set is the six rules in `eslint.config.mjs`.
- Guards: author and change guards in `guards/<scope>/<id>/` via PR, never in `<bank>/guards/<scope>/` directly; deploy after merge with `bank setup`, which copies every repo `guards/<scope>/<id>` folder into the bank (`docs/map.md` `guards/`); `bank check` flags a bank copy that is missing or differs, and diffing `bank guard list` before and after verifies behaviour-neutrality. Keep the repo copy (its `*.test.mjs` parity probes run via `TEST_ROOTS`) (`structure[guard-parity]`).
- Hook and adapter standards (hot path, process boundary, recorded payloads): see `docs/policies/hook-standards.md`.

## Comments
- Keep only: external dependency, platform or protocol rules with their source; the module's first-line role comment with its `Used by:` text (`tools/module-catalog/module-catalog.mjs` reads it); public API doc comments; legal headers, `prettier-ignore`, and issue/RFC links.
- Fix everything else by rename, extract or type, never by a comment; review rejects trailing comments, narration and commented-out code.
- Enforcement: CI step `Check added comments` in `.github/workflows/ci.yml` runs `node tools/check-added-comments/check-added-comments.mjs` on PR diffs and fails on added comment lines outside this allowlist.

## Tests
- Assert behavior users or callers observe (see `principle-test-behavior-not-implementation`); never test constants or export lists.
- No literal `pstack` or dependency versions (read `prompts/pstack/version`), no literal dates, and no network.
- Dynamic dates: compare dates using `today()` from `bin/infra/time.mjs`, never a UTC `toISOString()` slice (production writes local dates, so UTC-sliced expectations fail between UTC and local midnight).
- Timeouts: no bare sleeps or wall-clock asserts; use `BANK_GIT_TIMEOUT_MS` or `BANK_ADAPTER_TIMEOUT_MS` from `bin/testkit.mjs`.
- Real processes: a `*.test.mjs` starts a child with `spawn`/`fork` only through `spawnProc` (`bin/testkit/proc.mjs`: run-id tag, temp HOME/bank, group kill at test end, `done`/`waitFor` instead of a deadline); `spawnSync`, `execFileSync`, `execFile` and the in-process `spawnBank` stay, and `trackedSpawn` is the one `spawnFn` to inject when the module under test takes one (`bin/testkit/proc.test.mjs`).
- Fixtures: when a fixture cites evidence, stage the evidence in the fixture (unstaged citations select for parroting).

## Design philosophy
- Redesign from first principles: when a new requirement makes a foundational assumption false, do not bolt it on. Redesign as if the requirement had been there from the start, propagate through every reference (types, docs, examples, rationale), and deliver as small incremental diffs.
- Boundary: an assumption is false when the requirement forces edits across several modules, or when one invariant ends up with more than one owner (see "Ownership & invariants"). Then redesign; otherwise small change.
- Review: reject a diff that adds a dependency edge or a private copy of an invariant only to avoid touching the existing design.

## Architecture (as built)
Layers are folders under `bin/` (`cmd/`, `feature/`, `entity/`, `infra/`, `source/`); the import test reads folder names.
Around `bin/`: `tools/` and `eval/` import it from above, `adapters/` and `hooks/` spawn it, and `guards/` stands alone (see "Outer folders").
One `LAYERS` table (`entity/layers.mjs`) replaces hand-copied `rules`/`knowledge`/`skills` arrays; `curate-inputs` is the one exception.
Structure tests in `bin/map.test.mjs` plus contract tests on recorded adapter fixtures enforce it.
Migration order and open questions: `docs/proposals/2026-10-31-code-architecture.md`.
