# How does verification work?

**Verification** in Luna combines three layers—**static**, **dynamic**, and **formal**—to catch defects from file structure to runtime behavior and prompt changes.

```mermaid
flowchart LR
    S["1. Static\nReads code and text\nRuns no behavior"] --> D["2. Dynamic\nRuns code, hooks, UI\nRuns prompt eval"]
    D --> F["3. Formal\nChecks all reachable states\nVia TLA+ model"]
```

The static layer runs fast locally and in CI; the dynamic layer tests real CLI, hook, web UI, and prompt behavior; the formal layer model-checks concurrency invariants of the curate lifecycle with TLA+.

## Static verification

**Static verification** reads code, configuration, Markdown, and metadata without executing runtime behavior.
Use it whenever you edit code, add rules, or update docs to catch structural violations, broken links, or invalid bank formats before running heavier suites.

What Luna runs today:

- **Structure tests** in `bin/map.test.mjs`: machine-enforced checks tied to rules in `docs/policies/coding-standards.md`, such as `structure[owners]` (one owner per invariant), `structure[imports]` (one-way import direction), `structure[timeouts]`, `structure[git-timeout]`, `structure[swallow]`, and `structure[guard-parity]`.
- **`node bin/bank.mjs check`**: validates note format, secrets, rule budgets, guard declarations and fixtures, and line references.
- **`uvx --with mkdocs-material --with mkdocs-static-i18n mkdocs build --strict`**: builds the guide pages under `docs/guide/` per `mkdocs.yml` and fails on links outside `docs/guide/` or structural errors.
- **pstack playbook check**: `check-playbooks.mjs` from `pstack-claude` validates `prompts/pstack/` files against the pstack playbook schema.
- **Lint (`eslint.config.mjs`)**: the `Lint` step in `.github/workflows/ci.yml` runs `npx --yes eslint@9.39.5 bin adapters tools eval guards` (ESLint 9).
- **CI (`.github/workflows/ci.yml`)**: runs automatically on every `pull_request` and `push` to `main`, executing the `Lint` step, `node tools/test-run.mjs --no-lock`, `node bin/bank.mjs check` against a temporary bank, `mkdocs build --strict`, and the playbook check.

Planned: `tsc-checkjs-in-ci`, `comment-check-in-ci`.

Rejected: **Prettier** is not used as a gate because it reformats most files in the repository.

!!! example "Example: catching an upward import with `structure[imports]`"
    When a file under `bin/entity/` imports `bin/feature/`, `node tools/test-run.mjs --changed` runs `bin/map.test.mjs` and fails with:

    ```text
    bin/entity/a.mjs:1: entity imports feature (bin/feature/b.mjs) - ...
    ```

    Fix: move the shared piece down into `bin/entity/` or `bin/infra/`, or reverse the dependency so `feature/` calls `entity/`.

## Dynamic verification

**Dynamic verification** executes code, hooks, servers, or prompts in a real runtime environment to prove behavior matches intent.
Use it when you need to confirm business logic, CLI/hook/UI interactions, or the effect of a prompt change.

What Luna runs today:

- **Unit and integration tests**: run `node tools/test-run.mjs` for the full suite (using a machine-wide lock across worktrees) or `node tools/test-run.mjs --changed` to run only tests covering changed files.
- **The `verify` skill (`.claude/skills/verify/`, also symlinked into `.agents/skills/verify` for `agy`)**: drives Luna's three user-facing surfaces end to end—the `bank` CLI, Claude hook stdin/stdout payloads, and the `bank ui` web/HTTP server—inside an isolated temporary bank and repo via `.claude/skills/verify/scripts/verify.mjs` (`launch`, `doctor`, `cleanup`).
- **Prompt eval**: evaluates edits to prompts, skills, commands, agents, or hook output (see [Prompt eval](#prompt-eval) below).
- **Runtime checks and self-measurement**: audit measures ([Audit](audit.md)), guards ([Guards](guards.md)), and the ledger.

Planned: `mutation-test-bin-entity` (mutation testing, deferred until CI existed; method in skill `run-long-mutation-tests`) and `property-tests-for-parsers`.

Rejected: **Coverage is not a gate** because `node --test --experimental-test-coverage` misses spawned child processes, causing per-module coverage numbers to understate real coverage.

```mermaid
flowchart LR
    L["launch\nCreate temp bank & repo"] --> K["doctor\nCheck ok: true"]
    K --> D["Drive\nRun CLI / hooks / UI"]
    D --> E["Evidence\nSave logs & read-only state"]
    E --> C["cleanup\nDelete /tmp/bank-verify-*, keep evidence"]
```

!!! example "Example: one `verify` session on the `bank` CLI"
    Initialize an isolated workspace, check preconditions, run a search against the seeded `QuokkaVerifyTerm`, and clean up:

    ```sh
    RUN_ID="run-1"
    .claude/skills/verify/scripts/verify.mjs launch --run-id "$RUN_ID"
    .claude/skills/verify/scripts/verify.mjs doctor --run-id "$RUN_ID"
    # After exporting MEMORY_BANK, HOME, BANK_TRASH and cd into /tmp/bank-verify-$RUN_ID/repo:
    node "$BANK_BIN" search QuokkaVerifyTerm
    .claude/skills/verify/scripts/verify.mjs cleanup --run-id "$RUN_ID"
    ```

    `doctor` returns `ok: true`; `search` returns `knowledge/repo/sample-note.md`; `cleanup` removes `/tmp/bank-verify-run-1/` while preserving evidence under `/tmp/bank-verify-evidence-run-1/`.

### Prompt eval

**Prompt eval** belongs to the dynamic layer because ordinary unit tests cannot tell whether reworded text in `prompts/` or `rules/` makes an agent behave better, or at least no worse.

The selection flow lives in `prompts/skills/evaluation/evaluate-prompt-change/SKILL.md` and the minimum policy table in `docs/policies/prompt-standards.md`: run the cheapest method first, covering every row that matches the change.

| Method | Question answered | Uses model? | Harness / command |
|---|---|---|---|
| **Static** | Do all cited keys, paths, and slice values resolve | No | `node eval/static/static.mjs` |
| **Probe** | Does an agent reading only the changed text get it right | Yes (few calls) | `eval/probe/probe.mjs` |
| **A/B** | Compares old (`origin/main`) and new text on the same cases | Yes | `eval/ab/session/run.mjs`, `eval/ab/curate-roles/` |
| **Trigger** | Does a skill `description` load when it should and not otherwise | Yes | `eval/trigger/trigger.mjs` |
| **Live smoke** | Does the real flow run end to end on new code in a sandbox | Yes | Dedicated sandbox (e.g. `eval/smoke/curate/setup.sh`) |

For headless model methods, the default runner is `agy -p` due to its larger budget; use `claude -p` when budget allows and the prompt's real reader is Claude (`prompts/skills/evaluation/evaluate-prompt-change/references/headless-cli.md`).
An `agy` smoke keeps the real `HOME` (where `agy` login lives) and changes only `MEMORY_BANK` to a sandbox bank for isolation.

Two built-in suites live under `eval/`:

- **Session A/B eval**: run the model-free self-check with `node eval/ab/session/run.mjs --dry`, then run live with `--model sonnet --jobs 4` (control `--no-bank`).
- **Search eval**: run `node eval/ab/search/search.mjs` to score `bin/feature/search.mjs` search modes (add `--queries eval/ab/search/search-queries-entity.jsonl` to test entity recall).

Full harness flags and output formats are documented in `eval/README.md`.

```mermaid
flowchart LR
    S["1. Static (no model)\nnode eval/static/static.mjs"] --> P["2. Probe / Trigger (few calls)\nprobe.mjs or trigger.mjs"]
    P --> A["3. A/B or Live smoke\nCompare vs origin/main or sandbox"]
```

!!! example "Example: checking a reworded prompt line"
    When editing an instruction or threshold in `prompts/protocol/`, run the cheapest method first:

    ```sh
    node eval/static/static.mjs
    node eval/probe/probe.mjs --cases <file> --repeat 3
    ```

    `static.mjs` checks without a model that every cited key and path resolves; `probe.mjs` (defaulting to `agy -p`) then runs 3 trials on an agent reading only the changed text and checks its tool calls and final state.

## Formal verification

**TLA+ model checking** describes a system as states and transitions and exhaustively checks every reachable path for invariant violations.
Unlike tests, which sample specific scenarios, model checking uncovers rare race conditions and ordering bugs.

What Luna runs today via `.claude/skills/curate-run-model/` (`.claude/skills/curate-run-model/SKILL.md`):

- **What it checks**: verifies concurrency and staleness properties across background gating, foreground runs, lock reclamation, crashes, completion, failure, resume, and apply (`OneOpenRunPerProject`, `LockReclaimOnlyStale`, `StaleRunNeverPublished`) for the curate run lifecycle (see [Curate](curate.md)).
- **Command**: `node .claude/skills/curate-run-model/run.mjs` (pass `--traces` for full TLC output and counterexample traces). On the first run, the script downloads a pinned JRE and `tla2tools.jar` into the OS user cache, verifies SHA-256 checksums, and reuses the cache on later runs.

!!! example "Example: TLA+ counterexample from `curate-run-model`"
    Running `node .claude/skills/curate-run-model/run.mjs --traces` prints a counterexample for `good:OneOpenRunPerProject` showing the 3h lock-staleness race:

    ```text
    Invariant OneOpenRunPerProject is violated.
    State 1: bg.mjs gate() takes bg.lock (t = 0) and starts run 1 on p1 (status = running, alive = true)
    State 2: t advances past STALE_MS (bg.lock mtimeMs is never refreshed)
    State 3: driver.mjs foreground takeLock() reclaims the live lock and starts run 2 on p1 -> both runs alive and running
    ```
