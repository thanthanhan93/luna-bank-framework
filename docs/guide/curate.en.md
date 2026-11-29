# How Curate works

!!! abstract "10-second summary"
    **Curate** turns session logs into knowledge notes (`knowledge/`), rules (`rules/`), and learned skills (`skills/`) in the bank.
    `curate-bg` runs automatically once a project has `8` finished (`settled`) logs, while `/curate` lets you run and review manually.
    Each session pairs into a **unit** (log + stub); only when every derived output is resolved does **archive proof** move the pair into `work/<p>/log/archive/`.

## Main parts

A **run** is one processing pass over a project's logs, moving through these parts:

<div class="grid cards" markdown>

-   :material-package-variant-closed:{ .lg } **Batches & Units (`prep`)**

    ---

    Pairs each log with the **stub** (a session summary card created by a hook) sharing its `session:` into a **unit**.
    Classifies **noise** and packs the oldest batch within `curate.batch_budget_chars` (`40,000` characters).

-   :material-magnify-scan:{ .lg } **Extractor (`curate-extractor`)**

    ---

    Reads the line-numbered log batch and extracts **claims** labeled `fact` or `lesson`.
    Runs up to `curate.bg_parallel_count` (`4`) batches in parallel; `validate` checks source lines and labels.

-   :material-notebook-edit-outline:{ .lg } **Writer (`curate-writer`)**

    ---

    Uses `grep` results (cross-checked against the project repo, not `global`) and `inputs` to draft or update notes in `write/stage/` with `write/manifest.json`.

-   :material-shield-edit-outline:{ .lg } **Drafter (`curate-drafter`)**

    ---

    Groups `lesson` claims into `rule`, `skill`, or `skip` drafts in `draft/` along with `drafts.json` and a reference `decline_hint`.

-   :material-account-check-outline:{ .lg } **Staging & Review (`apply`)**

    ---

    A `ready` run waits with no expiry; `apply --show` presents up to `10` drafts per batch for you to choose `y`, `n`, `e`, or veto notes (`--veto-notes`).

-   :material-archive-check-outline:{ .lg } **Routing & Archive (`commit`)**

    ---

    Checks **archive proof**, moves resolved log/stub pairs byte-for-byte into `work/<p>/log/archive/`, runs `bank check` (`warn:` only), and calls `bank sync`.

</div>

```mermaid
flowchart LR
    L["Settled logs"]:::prep --> P["prep: pack batch"]:::prep
    P --> A["Extractor, Writer, Drafter"]:::agent
    A --> H["You review (apply)"]:::human
    H -->|"Resolved"| C["Archive and sync bank"]:::bank
    H -->|"Held items remain"| K["Logs stay in log/"]:::fail
    A -.->|"Run fails"| K

    classDef prep fill:#e0f2f1,stroke:#00695c,color:#004d40
    classDef agent fill:#f3e5f5,stroke:#6a1b9a,color:#4a148c
    classDef human fill:#fff3e0,stroke:#ef6c00,color:#e65100
    classDef bank fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef fail fill:#ffebee,stroke:#c62828,color:#b71c1c
```

## Which logs are picked and packed?

### 1. When a log is settled

**Settled** means the session attached to the log has finished and is no longer being written.
The system checks three conditions in order; once an earlier condition decides, the rest are not considered:

```mermaid
flowchart LR
    A{"Valid closed:?"}:::gate -->|"Yes"| Z["Settled"]:::bank
    A -->|"No"| B{"PID state known?"}:::gate
    B -->|"Shut down"| Z
    B -->|"Alive"| O["Still open"]:::fail
    B -->|"Unknown"| C{"Silent >= 2 hours?"}:::gate
    C -->|"Yes"| Z
    C -->|"No"| O

    classDef gate fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef bank fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef fail fill:#ffebee,stroke:#c62828,color:#b71c1c
```

1. **Valid `closed:`.** For a log, `mtime` must not exceed the `closed` mark by more than `windows.log_closed_tolerance_ms` (`5` seconds). For a stub, a valid `closed:` mark is enough.
2. **Process state (PID).** If `session:` has a PID record (the system reads Claude and OpenCode session records, plus agy records when present), a live PID keeps the log open even after `2` hours of silence; a shut-down PID lets it be picked immediately.
3. **Silence.** Only when the PID cannot be determined does an `mtime` at least `windows.session_idle_ms` (`2` hours) in the past allow picking the log.

!!! tip "Background sessions with a live PID"
    A session left open in the background with a live PID is never picked up by curate.
    `settledLogDates()` excludes held stubs and logs from the pick list; there is no dedicated read-only command that counts settled logs.

### 2. Pairing units and picking a batch

`prep` pairs a log with the stub of the same `session:`; the stub's content is not sent to the extractor.
Orphaned stubs of finished sessions, or logs that finished without extractable content, are classified **noise**: no agent is called to process them, but they are still considered for archiving at the end.

```mermaid
flowchart TD
    A{"How is the run started?"}:::gate -->|"Background (curate-bg)"| B["Check 8-log threshold and cooldown"]:::gate
    A -->|"Manual (/curate)"| C["Pick eligible logs"]:::prep
    B -->|"Eligible"| C
    B -->|"Not yet / waiting"| D["Not started"]:::fail
    C --> E["prep --one-batch: gather oldest batch"]:::prep
    E --> F["Newer logs wait for the next run"]:::prep

    classDef gate fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef prep fill:#e0f2f1,stroke:#00695c,color:#004d40
    classDef fail fill:#ffebee,stroke:#c62828,color:#b71c1c
```

- **Background (`curate-bg`).** `gate()` requires a project with at least `curate.trigger_logs_count` (`8`) unheld settled logs and a passed `cooldown` (`6` hours after a background failure). `pick()` chooses the project with the oldest settled logs.
- **Manual (`/curate`).** Calls `drive`, ignoring the `8`-log threshold, `cooldown`, `breaker`, and `ready`-run checks of other projects. `/curate review` only takes runs already `ready` and starts no new pipeline.
- **Packaging & no double-picking.** The driver uses `prep --one-batch` to fetch the oldest batch within `curate.batch_budget_chars` (`40,000` characters); a direct `prep` call without `--one-batch` can create several batches. Logs in a `running` or `ready` run are `held`; a `failed` or `reviewed` run releases unpersisted logs for the next pass.

=== "1. Scan logs and check settled state"
    `curate-bg` or `prep` reads `work/<p>/log/`.
    Logs with a valid `closed:` (or shut-down PID, or `>= 2` hours of silence when PID is unknown) enter the settled set; logs held by a `running` or `ready` run are excluded.

=== "2. Pair units and classify noise"
    `prep` pairs each log and stub sharing a `session:` into one unit.
    Closed orphaned stubs or empty logs with no extractable content are recorded as `noise` in `units.json`.

=== "3. Pack batch and hold state"
    `prep --one-batch` line-numbers the oldest logs up to `40,000` characters into `prep/batch-<k>.prompt.md`.
    `units.json` records `startCommit`, `units`, and `noise`; `status.json` becomes `running`.

??? info "Inspecting `prep` outputs"
    Check `units.json`, `prep/batch-<k>.prompt.md`, and `status.json` inside `bank:.cache/curate/<run>/`, or run `node bin/bank.mjs curate runs` and `node bin/bank.mjs curate status <run-id>`.

## How does a run start, gate, and produce drafts?

### 1. The driver pipeline

A **claim** is a proposition taken from a log, labeled `fact` or `lesson`.
The driver runs four steps in order; only roles listed in the same step run in parallel:

```mermaid
flowchart TD
    A["1. Extract & Validate<br/>curate-extractor splits fact/lesson"]:::agent --> B["2. Grep & Inputs<br/>cross-check project repo + 90-day decisions"]:::prep
    B --> C["3. Writer<br/>draft notes into write/stage/"]:::agent
    B --> D["3. Drafter<br/>group lessons into rule/skill/skip"]:::agent
    C --> E["4. Repair & Verify<br/>check claim IDs, scope, frontmatter"]:::gate
    D --> E
    E -->|"Pass"| F["ready: wait for your review"]:::human
    E -->|"Fails after retry"| G["failed + findings.jsonl"]:::fail

    classDef prep fill:#e0f2f1,stroke:#00695c,color:#004d40
    classDef agent fill:#f3e5f5,stroke:#6a1b9a,color:#4a148c
    classDef gate fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef human fill:#fff3e0,stroke:#ef6c00,color:#e65100
    classDef fail fill:#ffebee,stroke:#c62828,color:#b71c1c
```

1. **Extract and validate.** `curate-extractor` writes claims per batch; the pool runs at most `curate.bg_parallel_count` (`4`) batches (a driver-started run has 1 batch). `validate` checks source lines and labels; a failing batch is retried once.
2. **Grep and inputs.** `grep` cross-checks `fact` claims against the project scope's repo, not `global`. `inputs` fetches the INDEX, rules/skills lists, and the most recent `90`-day decision slices from `curate/decisions.jsonl` per layer.
3. **Write and draft.** `curate-writer` and `curate-drafter` run at the same time. The writer creates notes in `write/stage/` and `write/manifest.json`. The drafter groups `lesson` claims into `rule`, `skill`, or `skip`, writing to `draft/` with `drafts.json` and a reference `decline_hint`.
4. **Repair and verify.** The driver cross-checks claim IDs, target scope, frontmatter, and draft files. It retries a role once only when the role ran past its deadline, was stopped for repeating a failing tool call (by default, 5 consecutive failures with the same tool and input kill the process group immediately, cost unknown), or produced missing or malformed output. A startup error, nonzero exit, or `is_error` fails the step immediately with no retry.

!!! tip "Noise-only runs and resuming on failure (`--resume`)"
    A noise-only run skips the three agents, still passes verification, and becomes `ready`.
    If a run is `failed`, only run `drive --resume <run-id>` at your request: completed steps and outputs are reused, and only the failed role runs again; a resume does not recheck logs edited after `prep`.

=== "1. Split and validate claims"
    `curate-extractor` reads `prep/batch-0.prompt.md` and outputs claims with source line references (`fact` or `lesson`).
    `validate` verifies line numbers and valid labels; on failure, the batch is retried once.

=== "2. Cross-check repo and gather context"
    `grep` checks `fact` claims against the project repo (skipping `global`).
    `inputs` loads `INDEX`, existing rules/skills lists, and `90`-day slices from `curate/decisions.jsonl` (`decisions-note.txt`, `decisions-rule.txt`, `decisions-skill.txt`).

=== "3. Writer and Drafter in parallel"
    `curate-writer` creates or updates notes in `write/stage/` and writes `write/manifest.json`.
    `curate-drafter` groups `lesson` claims into rule/skill drafts under `draft/`, with `drafts.json` and `decline_hint` (display-only).

=== "4. Verify and handle failures"
    The driver checks claim IDs, target scope, frontmatter, and draft files; on pass, it writes `verify/summary.txt` and moves the run to `ready`.
    On `preflight`, `context agent`, timeout, or malformed output after retry, the run moves to `failed` and writes `findings.jsonl`; run `curate status <run-id> --why` to inspect the cause.

### 2. When background curate (`curate-bg`) does not start

Before `gate()`, `curate-bg` exits silently with code `0` if the bank directory is missing (fix `MEMORY_BANK`), it is inside a `BANK_BG` process, or it is running inside an Orca worker (preventing recursive background spawns).

Then `gate()` checks in order: `off` -> `no-claude` -> `no-key` -> `running` -> `breaker` -> `unreviewed` -> project selection (`cooldown` or `below-threshold`) -> `no-router` -> `locked`.
The first matching reason decides the outcome.

!!! warning "`curate-bg` is not a read-only check"
    `curate-bg` can write or delete `bg-skip.json` even when blocked; use `curate runs`, `curate ready`, or `curate status` to inspect state.

??? info "Lookup table for `gate()` block reasons (grouped by action)"
    **Fix configuration or services:**

    | Reason | Meaning | How to fix |
    |---|---|---|
    | `off` | Background runs are disabled | Run `node bin/bank.mjs curate-bg --on`. |
    | `no-claude` | No `claude` in `PATH` | Install the CLI or fix `PATH`. |
    | `no-key` | Missing `NINEROUTER_KEY` or `NINEROUTER_URL` | Set both environment variables. |
    | `no-router` | `NINEROUTER_URL` cannot be reached | Check the URL and the 9router service. |

    **Resolve an existing run:**

    | Reason | Meaning | How to fix |
    |---|---|---|
    | `running` | Another run is in progress; a `running` run not updated for longer than `RUN_FAILED_AFTER_MS` is read as `failed` | Check `curate status <run-id>`; `curate runs` only lists finished runs. |
    | `locked` | Another background run holds `bg.lock` | Wait for the lock to release; a lock older than `3` hours may be reclaimed. |
    | `breaker` | The two most recent consecutive runs failed on infrastructure (model, auth, budget, or router) | Fix the cause, then run `curate drive` manually once successfully. |
    | `unreviewed` | A `ready` run awaits review, possibly in another project | Use `/curate review` and complete the commit. |

    **Wait for logs or run manually:**

    | Reason | Meaning | How to fix |
    |---|---|---|
    | `below-threshold` | No project has enough `8` settled, unheld logs yet | Wait for more logs or call `/curate` manually. |
    | `cooldown` | A project with enough logs failed a background run within `6` hours | Wait out the cooldown or use `curate drive --project <p>`. |

## How do drafts become notes, rules, and skills?

### 1. Your review and `apply` decisions

A `ready` run waits indefinitely and does not expire on its own.
`/curate` always presents a Report block about notes and excluded items before commit, even when `DRAFTS 0`.
`curate apply --run <run-id> --show` prints `DRAFTS <n>` and numbered drafts in batches of at most `10` items with diffs, `quote:`, `src:`, `declined-before:`, and `decline-hint:`.

| Decision / Case | What happens |
|---|---|
| `y` or `--yes` | Writes the selected draft rules/skills to the bank; writer notes you approved move from the staging area into `knowledge/`. |
| `n` or `--decline-reasons` | The draft is not written. You may give a reason; otherwise the agent writes one prefixed `agent:`. When using the CLI directly, you must supply a reason. `decline_hint` cannot substitute. The decision goes into `curate/decisions.jsonl` so later runs avoid repeating it. |
| `e` | The agent proposes an edit; your confirmation also approves writing it. The agent updates the staged file and displays it again before writing. If you reject the edit, the staged file stays unchanged and you choose again. |
| Veto notes (`--veto-notes`) | Notes are not brought into the bank; the notes' source logs stay in `log/` for next time. |
| The `from` file of a move was edited after the run started | `apply` keeps `from` and prints `from-kept`. |
| Write fails mid-run | Targets already written count as applied; rerunning `apply` converges to the same result. |
| Target changed after `startCommit` | `apply` reports `dropped` or `refused` with `target-changed`; the source stays in `log/` for reprocessing. |

`--show` is a preview step: an older numbered choice is rejected if the draft list changed after viewing.
Even with `DRAFTS 0`, `apply --yes none` is still required before `commit`.

### 2. Archive proof and `commit`

`commit` uses **archive proof**: a log and stub pair moves into `work/<p>/log/archive/` only when every output derived from it has been handled.

```mermaid
flowchart LR
    A["Log and stub of the same session"] --> B{"All outputs resolved?"}:::gate
    B -->|"Notes applied/skipped<br/>Drafts approved/declined/skipped<br/>Or noise"| C["Move byte-for-byte to archive/"]:::bank
    B -->|"Dropped, refused, vetoed,<br/>secret, or undecided items remain"| D["Both stay in log/"]:::fail

    classDef gate fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef bank fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef fail fill:#ffebee,stroke:#c62828,color:#b71c1c
```

!!! danger "Logs are never deleted or modified on archive"
    The system moves files byte-for-byte into `work/<p>/log/archive/`, adds no frontmatter, and never deletes logs.

`commit` writes `commit/body.txt`, runs `bank check` (printing failures as `warn:` lines without halting), and calls `bank sync` to create a commit carrying `run: <id>` and write `committed.txt`.
The run moves to `reviewed`; unpersisted logs leave the `held` state.
`commit` refuses immediately on a missing decision or missing `apply/apply.json`, missing `verify/summary.txt`, or an already-committed run (`committed.txt` already exists).
If sync fails, `commit` returns an error; if the local commit succeeded but the push failed, `<sha> not pushed: ...` must be reported.

=== "1. Preview with `--show`"
    Run `node bin/bank.mjs curate apply --run <run-id> --show` to read `DRAFTS <n>` and each batch of up to `10` drafts alongside notes in the Report block.

=== "2. Apply decisions (`apply`)"
    Run `curate apply --run <run-id> --yes <list|none>` with `--decline-reasons` (required for any `n`) and `--veto-notes` if needed.
    Outcomes are recorded in `apply/shown.json`, `apply/apply.json`, `apply/dropped.json`, or `apply/refused.json`.

=== "3. Archive and sync (`commit`)"
    Run `node bin/bank.mjs curate commit --run <run-id>`.
    Pairs passing archive proof move to `archive/`, unresolved files stay in `log/`, and `committed <sha>` plus any `warn:` lines are printed.

## Outputs, storage, and checking

### 1. Temporary run dir and final bank storage

`bank:.cache/curate/<run>/` is ignored by the bank at commit time and holds tracking/resume state.
`failed` and `reviewed` runs older than `curate.prune_days` (`30` days) are pruned when the background gate opens; `ready` runs are never pruned by age.
Shared across runs, `bg.lock`, `bg.log`, `bg-skip.json`, and `runs.jsonl` sit directly in `bank:.cache/curate/`.

??? info "Detailed layout of the temporary run dir and final bank paths"
    **Inside `bank:.cache/curate/<run>/`:**

    | Data | Path | Used for |
    |---|---|---|
    | Units, noise, and original commit | `units.json` | Holding sources and checking targets at `apply`. |
    | Status `running`, `ready`, `failed`, `reviewed` | `status.json` | `gate()`, `curate status`, and session notifications. |
    | Line-numbered batch logs | `prep/batch-<k>.prompt.md` | Extractor input. |
    | Claims and claim rejection reasons | `extract/`, `validate/` | Grep and the draft-writing agents. |
    | Cross-check results and context | `grep/`, `inputs/` | Writer and drafter. |
    | Draft notes and manifest | `write/stage/`, `write/manifest.json` | Verify and apply. |
    | Draft rules/skills and index | `draft/`, `draft/drafts.json` | Display, review, and apply. |
    | Review outcomes and blocked targets | `apply/` | Archive proof and audit. |
    | Check results, commit body, commit SHA | `verify/summary.txt`, `commit/body.txt`, `committed.txt` | Commit and the `reviewed` state. |
    | Role invocations and failures | `roles.jsonl`, `findings.jsonl` | `curate status --why` and audit. |

    **Inside the bank after review:**

    | Data | Path | Who uses it |
    |---|---|---|
    | New or updated notes | `knowledge/<scope>/<slug>.md` | Search and session context. |
    | Approved rules | `rules/<scope>/<slug>.md` | Rules-loading hooks and the drafter. |
    | Approved skills | `skills/<scope>/<name>/SKILL.md` | Skills-loading agents and the drafter. |
    | Decline reasons and skipped items | `curate/decisions.jsonl` | Later runs read decision slices; audit. |
    | Resolved logs/stubs | `work/<p>/log/archive/` | Recent activity; skipped by `prep`. |
    | The run's commit | Bank git history | Sync, check, and audit. |

### 2. Inspection commands and manual-run branches

Run these commands at the repo holding `bin/bank.mjs`.
`curate runs`, `curate ready`, `curate status`, and `apply --show` are read-only; `curate prep`, `curate drive`, `curate-bg`, `apply --yes`, and `commit` can change state.

| Want to know | Command | Reading the result |
|---|---|---|
| Finished runs | `node bin/bank.mjs curate runs` | Timestamp, run ID, status, error, cost, and duration; not for finding a running run. |
| Runs awaiting review | `node bin/bank.mjs curate ready` | `ready` runs oldest first; empty means none. |
| A specific run or its errors | `node bin/bank.mjs curate status <run-id> --why` | For a `failed` run, prints the failing step, role invocations, and raw log paths. |
| Drafts before a decision | `node bin/bank.mjs curate apply --run <run-id> --show` | `DRAFTS <n>` is the draft count to review, followed by preview content. |
| Checks after commit | Output of `curate commit` | Distinguishes `committed <sha>`, `warn:` lines, and `<sha> not pushed: ...`. |

- **Manual branches:** `/curate` receives `run <id> ready|running|started` (an existing `ready` run is reused; a `running` run is not restarted). `/curate all` processes projects one at a time; each `ready` run still needs its own review and commit.
- **Waiting:** `curate status <run-id> --wait` exits `0` (`ready`/`reviewed`), `2` (still running), `1` (failed — check `--why` and stop; only run `drive --resume` on request), and `3` (unreadable run). If `drive` reports `nothing to curate` or `locked`, there is no new run to review.

??? info "Audit metrics (`curate-*`) and spec sources"
    | `curate-*` code | Question it measures |
    |---|---|
    | `curate-failed-run-share` | In the last `30` finished runs, the failure share by cause and step? |
    | `curate-success-share` | Per week, the share of runs whose latest status is `ready`, `reviewed`, or `committed`? |
    | `curate-dropped-items-per-run` | The average number of `dropped` items per run in that set of `30` runs? |
    | `curate-omissions-per-run` | The average number of `class: omission` findings per run in that set (including before retry)? |
    | `curate-fix-prs-per-month` | How many PRs fixing curate code per month? |
    | `curate-accept-share` | Per layer, the applied share over applied, decline, veto, and skip (`curate-run` v3 only)? |
    | `curate-accepted-items-per-run` | Median and p90 of accepted items by `rule`, `skill`, `note`? |
    | `curate-duration-and-manual-share` | Median duration and the share of manual runs per week? |
    | `curate-decline-reasons-by-layer` | The decline/skip share and reasons per layer? |
    | `curate-role-cost-and-timeouts` | Average cost, failed role-invocation share, and median duration per role (timeout share lacks per-layer breakdown)? |
    | `curate-finding-share-by-kind` | The finding share by `class` or `severity`? |
    | `curate-written-invalidated-share` | How many written items were later invalidated or deleted? |
    | `curate-usd-per-kept-item` | The USD cost per kept item? |
    | `curate-usd-burned` | The cost of failed runs per week? |

    `curate-review-seconds-per-draft` is in the audit spec but has no dedicated measuring script in `bin/feature/audit/measure/` yet.

    **Sources:** `docs/map/curate.md:4-25`, `prompts/commands/curate/SKILL.md:20-60`, `bin/entity/log-list.mjs:48-84`, `config/defaults.json:75-90` and `118-129`, `bin/feature/curate/bg.mjs:22-54` and `101-147`, `bin/feature/curate/prep.mjs:40-144`, `bin/entity/run-state.mjs:38-68` and `93-118`, `bin/feature/curate/driver.mjs:90-168` and `267-289`, `bin/feature/curate/apply.mjs:57-150` and `282-448`, `bin/feature/curate/archive.mjs:89-188`, `bin/feature/curate/commit.mjs:16-158`, `docs/spec/audit/instruments.md:27-37`, `222-240`, `344-447`.

## Glossary

Run
:   One processing pass over a project's logs from batch packaging through review and archiving.

Unit
:   A pair consisting of a session log and stub sharing the same `session:`, grouped during `prep`.

Settled
:   State of a log whose session has finished (valid `closed:`, shut-down PID, or `2` hours of silence when PID is unknown).

Noise
:   A closed orphaned stub or an empty log with no extractable content; skipped by agents but still checked for archive proof.

Claim
:   A proposition extracted from a log by `curate-extractor`, labeled `fact` or `lesson`.

Held
:   State of a log belonging to a `running` or `ready` run so another run cannot pick it twice.

Archive proof
:   Rule at `commit`: only move a log/stub pair byte-for-byte into `work/<p>/log/archive/` when every output derived from it has been resolved.

Breaker
:   Background circuit breaker tripped after `2` consecutive infrastructure failures; requires fixing the cause and one successful manual `curate drive`.

Cooldown
:   The `6`-hour waiting window after a background failure before `curate-bg` picks that project again.
