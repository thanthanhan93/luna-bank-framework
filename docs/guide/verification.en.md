# How does verification work?

!!! abstract "The 10-second summary"
    **Verification** in Luna combines three layers—**static**, **dynamic**, and **formal**—to catch defects from file structure to runtime behavior, prompt changes, and concurrent state.
    The static layer runs fast locally and in CI; the dynamic layer runs CLI, hook, web UI, and prompt eval checks; the formal layer model-checks the curate lifecycle with TLA+.

```mermaid
flowchart LR
    S["1. Static\nReads code and text\nRuns no behavior"]:::static --> D["2. Dynamic\nRuns code, hooks, UI\nRuns prompt eval"]:::dynamic
    D --> F["3. Formal\nChecks all reachable states\nVia TLA+ model"]:::formal
```

<div class="grid cards" markdown>

-   :material-file-code-outline:{ .lg } **Static verification**

    ---

    Reads code, configuration, Markdown, and metadata without executing runtime behavior; catches structural, lint, and link issues early.

-   :material-play-circle-outline:{ .lg } **Dynamic verification**

    ---

    Runs unit/integration tests, the `verify` skill across CLI/hooks/UI, and prompt eval on text edits.

-   :material-sitemap:{ .lg } **Formal verification**

    ---

    Uses TLA+ model checking to explore all reachable states and catch race conditions in the curate lifecycle.

</div>

## Static verification

**Static verification** reads code, configuration, Markdown, and metadata without executing runtime behavior.
Use it whenever you edit code, add rules, or update docs to catch structural violations, broken links, or invalid bank formats before running heavier suites.

What Luna runs today:

- **Structure tests** in `bin/map.test.mjs`: machine-enforced checks tied to rules in `docs/policies/coding-standards.md`, such as `structure[owners]` (one owner per invariant), `structure[imports]` (one-way import direction), `structure[timeouts]`, `structure[git-timeout]`, `structure[swallow]`, and `structure[guard-parity]`.
- **`node bin/bank.mjs check`**: validates note format, secrets, rule budgets, guard declarations and fixtures, and line references.
- **`uvx --with mkdocs-material --with mkdocs-static-i18n mkdocs build --strict`**: builds the guide pages under `docs/guide/` per `mkdocs.yml` and fails on links outside `docs/guide/` or structural errors.
- **pstack playbook check**: `check-playbooks.mjs` from `pstack-claude` validates `prompts/pstack/` files against the pstack playbook schema.
- **Lint (`eslint.config.mjs`)**: the `Lint` step in `.github/workflows/ci.yml` runs `npx --yes eslint@9.39.5 bin adapters tools eval guards` (ESLint 9).
- **CI (`.github/workflows/ci.yml`)**: runs automatically on every `pull_request` and `push` to `main`, executing the `Lint` step, `node tools/test-run/test-run.mjs --no-lock`, `node bin/bank.mjs check` against a temporary bank, `mkdocs build --strict`, and the playbook check.

Planned: `tsc-checkjs-in-ci`, `comment-check-in-ci`.
Rejected: **Prettier** is not used as a gate because it reformats most files in the repository.

### Example: catching an upward import with `structure[imports]`

=== "1. Run the check"

    When editing files under `bin/`, run the change-scoped test suite:

    ```sh
    node tools/test-run/test-run.mjs --changed
    ```

=== "2. On failure & fix"

    When a file under `bin/entity/` imports `bin/feature/`, `bin/map.test.mjs` fails with:

    <!-- example-path -->
    ```text
    bin/entity/a.mjs:1: entity imports feature (bin/feature/b.mjs) - ...
    ```

    Fix: move the shared piece down into `bin/entity/` or `bin/infra/`, or reverse the dependency so `feature/` calls `entity/`.

## Dynamic verification

**Dynamic verification** executes code, hooks, servers, or prompts in a real runtime environment to prove behavior matches intent.
Use it when you need to confirm business logic, CLI/hook/UI interactions, or the effect of a prompt change.

What Luna runs today:

- **Unit and integration tests**: run `node tools/test-run/test-run.mjs` for the full suite (using a machine-wide lock across worktrees) or `node tools/test-run/test-run.mjs --changed` to run only tests covering changed files.
- **The `verify` skill (`.claude/skills/verify/`, also symlinked into `.agents/skills/verify` for `agy`)**: drives Luna's three user-facing surfaces end to end—the `bank` CLI, Claude hook stdin/stdout payloads, and the `bank ui` web/HTTP server—inside an isolated temporary bank and repo via `.claude/skills/verify/scripts/verify.mjs` (`launch`, `doctor`, `cleanup`).
- **Prompt eval**: evaluates edits to prompts, skills, commands, agents, or hook output (see [Prompt eval](#prompt-eval) below).
- **Runtime checks and self-measurement**: audit measures ([Audit](audit.md)), guards ([Guards](guards.md)), and the ledger.

Planned: `mutation-test-bin-entity` (mutation testing, deferred until CI existed; method in skill `run-long-mutation-tests`) and `property-tests-for-parsers`.

!!! warning "Coverage is not a gate"
    `node --test --experimental-test-coverage` misses spawned child processes, causing per-module coverage numbers to understate real coverage.

!!! danger "Never"
    Never drive `~/bank` or any bank instance not started by the current `verify` run, and never treat a per-module coverage floor as a merge gate.

```mermaid
flowchart LR
    L["launch\nCreate temp bank & repo"]:::dynamic --> K["doctor\nCheck ok: true"]:::dynamic
    K --> D["Drive\nRun CLI / hooks / UI"]:::dynamic
    D --> E["Evidence\nSave logs & read-only state"]:::dynamic
    E --> C["cleanup\nDelete /tmp/bank-verify-*, keep evidence"]:::dynamic
```

### Example: one `verify` session on the `bank` CLI

=== "1. launch"

    Initialize an isolated workspace under `/tmp/bank-verify-$RUN_ID/`:

    ```sh
    RUN_ID="run-1"
    .claude/skills/verify/scripts/verify.mjs launch --run-id "$RUN_ID"
    ```

=== "2. doctor"

    Verify preconditions before driving any feature:

    ```sh
    .claude/skills/verify/scripts/verify.mjs doctor --run-id "$RUN_ID"
    ```

    `doctor` returns `ok: true`.

=== "3. Drive"

    After exporting `MEMORY_BANK`, `HOME`, `BANK_TRASH` and `cd` into `/tmp/bank-verify-$RUN_ID/repo`, search against the seeded `QuokkaVerifyTerm`:

    ```sh
    node "$BANK_BIN" search QuokkaVerifyTerm
    ```

    `search` returns `knowledge/repo/sample-note.md`.

=== "4. cleanup"

    Tear down the temporary workspace while preserving proof artifacts:

    ```sh
    .claude/skills/verify/scripts/verify.mjs cleanup --run-id "$RUN_ID"
    ```

    `cleanup` removes `/tmp/bank-verify-run-1/` and keeps evidence under `/tmp/bank-verify-evidence-run-1/`.

### Prompt eval

**Prompt eval** belongs to the dynamic layer because ordinary unit tests cannot tell whether reworded text in `prompts/` or `rules/` makes an agent behave better, or at least no worse.

The policy splits into two layers (`docs/policies/prompt-standards.md`, `prompts/skills/evaluation/evaluate-prompt-change/SKILL.md`): the **check** layer (`tools/check-prompts/check-prompts.mjs`, `bin/prompt-refs.test.mjs`, `bank check`, `check-playbooks`) runs in CI on every PR with no tokens; the **eval** layer is only suggested, with a cost estimate per scope (a few cases, part, full), and runs only the scope the owner picks, which may be none.

| Method | Question answered | Uses model? | Harness / command |
|---|---|---|---|
| **Static** | Do all cited keys, paths, and slice values resolve | No | `node tools/check-prompts/check-prompts.mjs origin/main` |
| **Probe** | Does an agent reading only the changed text get it right | Yes (few calls) | `node eval/run.mjs <suite> --only <ids>` |
| **A/B** | Compares old (`origin/main`) and new text on the same cases | Yes | `node eval/run.mjs <suite> --mode compare` |
| **Trigger** | Does a skill `description` load when it should and not otherwise | Yes | `node eval/run.mjs skills/<skill>` |
| **Live smoke** | Does the real flow run end to end on new code in a sandbox | Yes | Dedicated sandbox (e.g. `eval/suites/curate/sandbox.sh`) |

For headless model methods, the default runner is `agy -p` due to its larger budget; use `claude -p` when budget allows and the prompt's real reader is Claude (`prompts/skills/evaluation/evaluate-prompt-change/references/headless-cli.md`).

!!! warning "Caveat for `agy` smoke"
    An `agy` smoke keeps the real `HOME` (where `agy` login lives) and changes only `MEMORY_BANK` to a sandbox bank for isolation.

??? info "Details on `agy` smoke isolation"
    Setting `HOME` to a sandbox fails with `"Please sign in"`. The runner overrides only `MEMORY_BANK=<sandbox bank>` and unsets `ORCA_TERMINAL_HANDLE` and `ORCA_AGENT_LAUNCH` unless the run must start workers.

Four built-in suites live under `eval/suites/` (all run via `node eval/run.mjs <suite>`):

- **Memory protocol eval** (`memory-protocol`): run the model-free self-check with `node eval/run.mjs memory-protocol --dry`, then run live with `node eval/run.mjs memory-protocol --jobs 4` (compare old/new with `--mode compare`; see `eval/suites/memory-protocol/README.md`).
- **Search eval** (`search`): run `node eval/run.mjs search` to score `bin/feature/bank/search.mjs` search modes (see `eval/suites/search/README.md` for `--queries`).
- **Curate eval** (`curate`): run the curate role eval with `node eval/run.mjs curate` or sandbox `eval/suites/curate/sandbox.sh` (see `eval/suites/curate/README.md`).
- **Skill evals** (`skills/`): run per-skill probe or trigger suites, such as `node eval/run.mjs skills/evaluate-prompt-change`.

Full harness flags and output formats are documented in `eval/README.md`.

```mermaid
flowchart LR
    S["1. Static (no model)\nnode tools/check-prompts/check-prompts.mjs origin/main"]:::static --> P["2. Probe / Trigger (few calls)\nnode eval/run.mjs <suite>"]:::dynamic
    P --> A["3. A/B or Live smoke\nCompare vs origin/main or sandbox"]:::dynamic
```

### Example: checking a reworded prompt line

=== "1. Static (no model)"

    Check without a model that every cited key and path resolves:

    ```sh
    node tools/check-prompts/check-prompts.mjs origin/main
    ```

=== "2. Probe (model)"

    Run 3 trials on an agent reading only the changed text and check its tool calls and final state:

    ```sh
    node eval/run.mjs skills/evaluate-prompt-change --only q1 --repeat 3
    ```

    `eval/run.mjs` runs `claude -p` on each case via `probe.mjs`.

## Formal verification

**TLA+ model checking** describes a system as states and transitions and exhaustively checks every reachable path for invariant violations.
Unlike tests, which sample specific scenarios, model checking uncovers rare race conditions and ordering bugs.

What Luna runs today via `.claude/skills/curate-run-model/` (`.claude/skills/curate-run-model/SKILL.md`):

- **What it checks**: verifies concurrency and staleness properties across background gating, foreground runs, lock reclamation, crashes, completion, failure, resume, and apply (`OneOpenRunPerProject`, `LockReclaimOnlyStale`, `StaleRunNeverPublished`) for the curate run lifecycle (see [Curate](curate.md)).
- **Command**: `node .claude/skills/curate-run-model/run.mjs` (pass `--traces` for full TLC output and counterexample traces).

??? info "JRE + `tla2tools.jar` download and cache mechanics"
    On the first run, the script downloads a pinned JRE and `tla2tools.jar` into the OS user cache (`~/Library/Caches/curate-run-model` on macOS, `$XDG_CACHE_HOME/curate-run-model` otherwise), verifies SHA-256 checksums, and reuses the cache on later runs.

### Example: TLA+ counterexample from `curate-run-model`

=== "1. Run the model"

    Run the TLA+ model check with counterexample traces:

    ```sh
    node .claude/skills/curate-run-model/run.mjs --traces
    ```

=== "2. Read the counterexample"

    `good:OneOpenRunPerProject` prints a counterexample showing the 3h lock-staleness race:

    ```text
    Invariant OneOpenRunPerProject is violated.
    State 1: bg.mjs gate() takes bg.lock (t = 0) and starts run 1 on p1 (status = running, alive = true)
    State 2: t advances past STALE_MS (bg.lock mtimeMs is never refreshed)
    State 3: driver.mjs foreground takeLock() reclaims the live lock and starts run 2 on p1 -> both runs alive and running
    ```

## Terms

Static verification
:   Checks that read code, configuration, Markdown, and metadata without executing runtime behavior.

Dynamic verification
:   Checks that execute code, hooks, web UI, or prompts in a real runtime environment.

Prompt eval
:   Evaluating edits to prompts, skills, commands, agents, or hook output using methods from Static through Live smoke.

Formal verification
:   Exhaustive TLA+ model checking over all reachable states to find invariant violations.
