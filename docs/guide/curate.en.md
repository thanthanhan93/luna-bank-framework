# How Curate works

!!! abstract "10-second summary"
    **Curate** turns session logs into rules (`rules/`) and learned skills (`skills/`) in the bank.
    Knowledge notes (`knowledge/`) are written by the session itself the moment it verifies a fact; curate writes none.
    `curate-bg` runs automatically once a project has `8` finished (`settled`) logs, while `/curate` lets you run and review manually.
    Each session pairs into a **unit** (log + stub); only when every derived output is resolved does **archive proof** move the pair into `work/<p>/log/archive/`.

## Main parts

A **run** is one processing pass over a project's logs, moving through these parts:

<div class="grid cards" markdown>

-   :material-package-variant-closed:{ .lg } **Batches & Units (`prep`)**

    ---

    Pairs each log with the **stub** (a session summary card created by a hook) sharing its `session:` into a **unit**.
    Classifies **noise** and packs the oldest batch within `curate.batch_budget_chars` (`15,000` characters).

-   :material-magnify-scan:{ .lg } **Extractor (`curate-extractor`)**

    ---

    Reads the line-numbered log batch and extracts **claims** labeled `lesson` from the `Lessons:` and `Failures:` sections.
    Runs up to `curate.bg_parallel_count` (`4`) batches in parallel; `validate` checks source lines and labels.

-   :material-shield-edit-outline:{ .lg } **Drafter (`curate-drafter`)**

    ---

    Groups `lesson` claims into `rule`, `skill`, or `skip` drafts in `draft/` along with `drafts.json` and a reference `decline_hint`.

-   :material-account-check-outline:{ .lg } **Staging & Review (`apply`)**

    ---

    A `ready` run waits with no expiry; `apply --show` presents up to `10` drafts per batch for you to choose `y`, `n`, or `e`.

-   :material-archive-check-outline:{ .lg } **Routing & Archive (`commit`)**

    ---

    Checks **archive proof**, moves resolved log/stub pairs byte-for-byte into `work/<p>/log/archive/`, runs `bank check` (`warn:` only), and calls `bank sync`.

</div>

```mermaid
flowchart LR
    L["Settled logs"]:::prep --> P["prep: pack batch"]:::prep
    P --> A["Extractor, Drafter"]:::agent
    A --> H["You review (apply)"]:::human
    H -->|"Resolved"| C["Archive and sync bank"]:::bank
    H -->|"Held items remain"| K["Logs stay in log/"]:::fail
    A -.->|"Run fails"| K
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
    C --> E["prep --max-batches: gather oldest batches"]:::prep
    E --> F["Newer logs wait for the next run"]:::prep
```

- **Background (`curate-bg`).** `gate()` requires a project with at least `curate.trigger_logs_count` (`8`) unheld settled logs and a passed `cooldown` (`6` hours after a background failure). `pick()` chooses the project with the oldest settled logs.
- **Manual (`/curate`).** Calls `drive`, ignoring the `8`-log threshold, `cooldown`, `breaker`, and `ready`-run checks of other projects. `/curate review` only takes runs already `ready` and starts no new pipeline.
- **Packaging & no double-picking.** The driver uses `prep --max-batches` (default `curate.max_batches_per_run_count`, `1`) to fetch the oldest batches within `curate.batch_budget_chars` (`15,000` characters); a direct `prep` call without `--max-batches` can create all batches. Logs in a `running` or `ready` run are `held`; a `failed` or `reviewed` run releases unpersisted logs for the next pass.

=== "1. Scan logs and check settled state"
    `curate-bg` or `prep` reads `work/<p>/log/`.
    Logs with a valid `closed:` (or shut-down PID, or `>= 2` hours of silence when PID is unknown) enter the settled set; logs held by a `running` or `ready` run are excluded.

=== "2. Pair units and classify noise"
    `prep` pairs each log and stub sharing a `session:` into one unit.
    Closed orphaned stubs or empty logs with no extractable content are recorded as `noise` in `units.json`.

=== "3. Pack batch and hold state"
    `prep --max-batches` line-numbers the oldest logs up to `15,000` characters per batch into `prep/batch-<k>.prompt.md` (default cap `curate.max_batches_per_run_count`, `1`).
    `units.json` records `startCommit`, `units`, and `noise`; `status.json` becomes `running`.

??? info "Inspecting `prep` outputs"
    Check `units.json`, `prep/batch-<k>.prompt.md`, and `status.json` inside `bank:.cache/curate/<run>/`, or run `node bin/bank.mjs curate runs` and `node bin/bank.mjs curate status <run-id>`.

## How does a run start, gate, and produce drafts?

### 1. The driver pipeline

A **claim** is a proposition taken from a log, labeled `lesson`.
The driver runs four steps in order; only roles listed in the same step run in parallel:

```mermaid
flowchart TD
    A["1. Extract & Validate<br/>curate-extractor splits lessons"]:::agent --> B["2. Inputs<br/>INDEX + 90-day decisions"]:::prep
    B --> C["3. Drafter<br/>group lessons into rule/skill/skip"]:::agent
    C --> E["4. Repair & Verify<br/>check claim IDs, scope, frontmatter"]:::gate
    E -->|"Pass, drafts remain"| F["ready: wait for your review"]:::human
    E -->|"Pass, 0 drafts"| CL["closed: auto apply and commit"]:::bank
    E -->|"Fails after retry"| G["failed + findings.jsonl"]:::fail
```

1. **Extract and validate.** `curate-extractor` writes claims per batch; the pool runs at most `curate.bg_parallel_count` (`4`) batches (a driver-started run takes up to `curate.max_batches_per_run_count`, default `1`). `validate` checks source lines and labels; a failing batch is retried once. A `Lessons:`/`Failures:` line that yields no lesson becomes a `no-lesson` drop (not an error).
2. **Inputs.** `inputs` fetches the INDEX (so the drafter avoids drafting what a note already holds), rules/skills lists, and the most recent `90`-day decision slices from `curate/decisions.jsonl` per layer.
3. **Draft.** The `curate-drafter` groups `lesson` claims into `rule`, `skill`, or `skip`, writing to `draft/` with `drafts.json` and a reference `decline_hint`.
4. **Repair and verify.** The driver cross-checks claim IDs, target scope, frontmatter, and draft files. It retries a role once only when the role ran past its deadline, was stopped for repeating a failing tool call (by default, 5 consecutive failures with the same tool and input kill the process group immediately, cost unknown), or produced missing or malformed output. A startup error, nonzero exit, or `is_error` fails the step immediately with no retry.

!!! tip "Noise-only runs, dropped items, and resuming on failure (`--resume`)"
    A noise-only run calls no agent, passes validate and verify, then auto-closes `closed` (never `ready`).
    When a run closes itself, the driver prints every dropped item with its reason (including `no-lesson`) and every claim the drafter left out (`omitted claim <id> not in any draft: <claim>`) before running `apply --yes none` and `commit`.
    If a run is `failed`, only run `drive --resume <run-id>` at your request: completed steps and outputs are reused, and only the failed role runs again; a resume does not recheck logs edited after `prep`.
    A run that failed at the `commit` step with `0` non-skip drafts can finish without curating again: `drive --resume` skips preflight and every curate step, runs only `apply --yes none` then `commit`, and writes `closed`; rerunning `apply --yes none` then `commit` directly after the cause is gone is also allowed. A failed run at another step or with a non-skip draft stays refused. If another session already committed the run's pending changes and they are still in HEAD, `commit` finishes with `committed.txt` holding the current HEAD sha. `drive --resume` prints the resumed run's status (`run <id> <state>`) and its `status` exit code instead of `nothing to curate`.

=== "1. Split and validate claims"
    `curate-extractor` reads `prep/batch-0.prompt.md` and outputs claims with source line references (label `lesson`).
    `validate` verifies line numbers and valid labels; on failure, the batch is retried once.

=== "2. Gather context"
    `inputs` loads `INDEX`, existing rules/skills lists, and `90`-day slices from `curate/decisions.jsonl` (`decisions-rule.txt`, `decisions-skill.txt`).

=== "3. Drafter"
    `curate-drafter` groups `lesson` claims into rule/skill drafts under `draft/`, with `drafts.json` and `decline_hint` (display-only).

=== "4. Verify and handle failures"
    The driver checks claim IDs, target scope, frontmatter, and draft files; on pass, it writes `verify/summary.txt` and moves the run to `ready`.
    On `preflight`, `context agent`, timeout, or malformed output after retry, the run moves to `failed` and writes `findings.jsonl`; run `curate status <run-id> --why` to inspect the cause.

### 2. When background curate (`curate-bg`) does not start

Before `gate()`, `curate-bg` exits silently with code `0` if the bank directory is missing (fix `MEMORY_BANK`), it is inside a `BANK_BG` process, or it is running inside an Orca worker (preventing recursive background spawns).

Then `gate()` checks in order: `off` -> engine check (`no-agy` with the default backend; `no-claude` then `no-key` when `BANK_CURATE_BACKEND=claude`) -> `running` -> `breaker` -> `unreviewed` -> project selection (`cooldown` or `below-threshold`) -> `no-router` (claude only) -> `locked`.
The first matching reason decides the outcome.

!!! warning "`curate-bg` is not a read-only check"
    `curate-bg` can write or delete `bg-skip.json` even when blocked; use `curate runs`, `curate ready`, or `curate status` to inspect state.

??? info "Lookup table for `gate()` block reasons (grouped by action)"
    **Fix configuration or services:**

    | Reason | Meaning | How to fix |
    |---|---|---|
    | `off` | Background runs are disabled | Run `node bin/bank.mjs curate-bg --on`. |
    | `no-agy` | The `agy` CLI (`paths.agy_bin`) is not executable | Install agy or set `BANK_AGY_BIN`. |
    | `no-claude` | No `claude` in `PATH` (only when `BANK_CURATE_BACKEND=claude`) | Install the CLI or fix `PATH`. |
    | `no-key` | Missing `NINEROUTER_KEY` or `NINEROUTER_URL` (only when `BANK_CURATE_BACKEND=claude`) | Set both environment variables. |
    | `no-router` | `NINEROUTER_URL` cannot be reached (only when `BANK_CURATE_BACKEND=claude`) | Check the URL and the 9router service. |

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

## How do drafts become rules and skills, and how are they archived?

### 1. Your review and `apply` decisions

A `ready` run waits indefinitely and does not expire on its own.
`/curate` always presents a Report block about excluded items before commit, even when `DRAFTS 0`.
`curate apply --run <run-id> --show` prints `DRAFTS <n>` and numbered drafts in batches of at most `10` items with diffs, `quote:`, `src:`, `declined-before:`, and `decline-hint:`.

| Decision / Case | What happens |
|---|---|
| `y` or `--yes` | Writes the selected draft rules/skills to the bank. |
| `n` or `--decline-reasons` | The draft is not written. You may give a reason; otherwise the agent writes one prefixed `agent:`. When using the CLI directly, you must supply a reason. `decline_hint` cannot substitute. The decision goes into `curate/decisions.jsonl` so later runs avoid repeating it. |
| `e` | The agent proposes an edit; your confirmation also approves writing it. The agent updates the staged file and displays it again before writing. If you reject the edit, the staged file stays unchanged and you choose again. |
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
    B -->|"Drafts approved/declined/skipped<br/>Or noise"| C["Move byte-for-byte to archive/"]:::bank
    B -->|"Dropped, refused,<br/>secret, or undecided items remain"| D["Both stay in log/"]:::fail
```

!!! danger "Logs are never deleted or modified on archive"
    The system moves files byte-for-byte into `work/<p>/log/archive/`, adds no frontmatter, and never deletes logs.

`commit` writes `commit/body.txt`, runs `bank check` (printing failures as `warn:` lines without halting), and calls `bank sync` to create a commit carrying `run: <id>` and write `committed.txt`.
The run moves to `reviewed`; unpersisted logs leave the `held` state.
`commit` refuses immediately on a missing decision or missing `apply/apply.json`, missing `verify/summary.txt`, or an already-committed run (`committed.txt` already exists).
If sync fails, `commit` returns an error; if the local commit succeeded but the push failed, `<sha> not pushed: ...` must be reported.
A run `failed` at the `commit` step with `0` non-skip drafts may still run `apply --yes none` then `commit` once the cause is gone; a run `failed` at another step or with a non-skip draft stays refused.
If `bank sync` makes no `run: <id>` commit because another session already committed the run's pending changes, `commit` checks that HEAD holds them: an archive copy of every archived log added since the run started, a change to every approved target, and a row in `curate/decisions.jsonl` for every skipped or declined draft. It then exits `0`, writes `committed.txt` with the current HEAD sha and prints `committed <sha>: <head> (already committed by another session)`; changes still uncommitted, or deleted in the meantime, fail with `no commit with run:`. An unrelated new log does not affect the check, and a run file held back as a possible secret may be missing as long as another change of the run is in HEAD.

`bank sync` removes a `.git/index.lock` older than `sync.index_lock_stale_ms` (default `60,000` ms, env `BANK_SYNC_INDEX_LOCK_STALE_MS`) when the git-process probe positively finds no git process working in the bank (the sync itself or an editor there does not count), printing one stderr line `bank sync: removed stale .git/index.lock`; a fresh lock, a lock held while a git process works in the bank, or a lock while the probe failed, was denied or timed out (unknown) is kept, and sync still exits `0` on the commit-failed line. Two concurrent syncs queue through `bank:.cache/sync/bg.lock`: the second waits up to `timeouts.lock_wait_ms`, then prints `bank sync: another sync is running, skipped`, exits `0`, and returns `unpushed: another sync is running` so callers report the commit as not pushed.

=== "1. Preview with `--show`"
    Run `node bin/bank.mjs curate apply --run <run-id> --show` to read `DRAFTS <n>` and each batch of up to `10` drafts.

=== "2. Apply decisions (`apply`)"
    Run `curate apply --run <run-id> --yes <list|none>` with `--decline-reasons` (required for any `n`).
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
    | Status `running`, `ready`, `failed`, `reviewed`, `closed` | `status.json` | `gate()`, `curate status`, and session notifications. |
    | Line-numbered batch logs | `prep/batch-<k>.prompt.md` | Extractor input. |
    | Claims and claim rejection reasons | `extract/`, `validate/` | Drafter input; drops record why a claim was rejected. |
    | INDEX, rules/skills, and decision slices | `inputs/` | Drafter. |
    | Draft rules/skills and index | `draft/`, `draft/drafts.json` | Display, review, and apply. |
    | Review outcomes and blocked targets | `apply/` | Archive proof and audit. |
    | Check results, commit body, commit SHA | `verify/summary.txt`, `commit/body.txt`, `committed.txt` | Commit and the `reviewed` state. |
    | Role invocations and failures | `roles.jsonl`, `findings.jsonl` | `curate status --why` and audit. |

    **Inside the bank after review:**

    | Data | Path | Who uses it |
    |---|---|---|
    | Approved rules | `rules/<scope>/<slug>.md` | Rules-loading hooks and the drafter. |
    | Approved skills | `skills/<scope>/<name>/SKILL.md` | Skills-loading agents and the drafter. |
    | Knowledge notes | `knowledge/<scope>/<slug>.md` | Written directly by the session that verified the fact; search and session context. |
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
| A specific run, its errors, drops, or omitted claims | `node bin/bank.mjs curate status <run-id> --why` | Prints the run state; a `failed` run also prints step and error. For every state (including `closed`), `--why` prints role calls, verify errors, a `drops` section with reasons, an `omitted claims` section with each claim no draft covers, and raw log paths. |
| Drafts before a decision | `node bin/bank.mjs curate apply --run <run-id> --show` | `DRAFTS <n>` is the draft count to review, followed by preview content. |
| Checks after commit | Output of `curate commit` | Distinguishes `committed <sha>` (with `(already committed by another session)` when another session committed the run), `warn:` lines, and `<sha> not pushed: ...`. |

- **Manual branches:** `/curate` receives `run <id> ready|running|started` (an existing `ready` run is reused; a `running` run is not restarted). `/curate all` processes projects one at a time; each `ready` run still needs its own review and commit.
- **Waiting:** `curate status <run-id> --wait` exits `0` (`ready`/`reviewed`), `2` (still running), `1` (failed — check `--why` and stop; only run `drive --resume` on request), and `3` (unreadable run). If `drive` reports `nothing to curate` or `locked`, there is no new run to review. With `drive --resume`, the command prints the resumed run's status (`run <id> <state>`) instead of `nothing to curate`.
- **Empty runs auto-close:** If verification leaves zero non-skip drafts, the driver prints every dropped item with its reason (including `no-lesson`) and every omitted claim, then runs `apply --yes none` and `commit` itself and records `closed` in `status.json` instead of leaving a `ready` run waiting for review.

??? info "Audit metrics (`curate-*`) and spec sources"
    | `curate-*` code | Question it measures |
    |---|---|
    | `curate-failed-run-share` | In the last `30` finished runs, the failure share by cause and step? |
    | `curate-success-share` | Per week, the share of runs whose latest status is `ready`, `reviewed`, or `committed`? |
    | `curate-dropped-items-per-run` | The average number of `dropped` items per run in that set of `30` runs? |
    | `curate-omissions-per-run` | The average number of `class: omission` findings per run in that set (including before retry)? |
    | `curate-fix-prs-per-month` | How many PRs fixing curate code per month? |
    | `curate-accept-share` | Per layer, the applied share over applied, decline, veto, and skip (`curate-run` v3 only)? |
    | `curate-accepted-items-per-run` | Median and p90 of accepted items by `rule`, `skill`, `note`, and the median of all items accepted per run (`median.total`)? |
    | `curate-duration-and-manual-share` | Median duration and the share of manual runs per week? |
    | `curate-decline-reasons-by-layer` | The decline/skip share and reasons per layer? |
    | `curate-role-cost-and-timeouts` | Average cost, failed role-invocation share, and median duration per role (timeout share lacks per-layer breakdown)? |
    | `curate-finding-share-by-kind` | The finding share by `class` or `severity`? |
    | `curate-written-invalidated-share` | How many written items were later invalidated or deleted? |
    | `curate-usd-per-kept-item` | The USD cost per kept item? |
    | `curate-usd-burned` | The cost of failed runs per week? |

    `curate-review-seconds-per-draft` is in the audit spec but has no dedicated measuring script in `bin/feature/audit/measure/` yet.

    **Sources:** `docs/map/curate.md`, `prompts/commands/curate/SKILL.md`, `bin/entity/log-list.mjs` (`readSessionPids`, `sessionEnded`, `logState`), `config/defaults.json` (`curate`, `windows`, `timeouts`), `bin/feature/curate/bg.mjs` (`pick`, `gate`, `curateBg`), `bin/feature/curate/prep.mjs` (`parseOptions`, `collectEntries`, `classifyUnits`, `packBatches`, `writeRun`), `bin/entity/run-state.mjs` (`STATES`, `runState`, `openRuns`, `recentFailure`), `bin/feature/curate/driver.mjs` (`prepStep`, `resumeStep`, `verifyStep`, `printLeftOut`, `closeEmptyRun`, `failedAtCommit`), `bin/feature/bank/sync.mjs` (`clearStaleIndexLock`, `acquireSyncLock`), `bin/feature/curate/apply.mjs` (`mergeApplyLog`, `recoverApply`, `reviewDrops`, `buildPlan`, `writeDrafts`, `recordDeclines`, `applyChosen`, `draftWrite`, `apply`), `bin/feature/curate/archive.mjs` (`readOutcomes`, `holdUnresolvedReports`, `holdUnresolvedDrafts`, `holdUnitPairs`, `archiveOne`, `withoutArchiveCopy`), `bin/feature/curate/commit.mjs` (`skipDecisions`, `outcomesOf`, `hasUndecidedDraft`, `decisionsOf`, `recordSkips`, `archiveResolved`, `commitMessage`, `changesInHead`), `docs/spec/audit/instruments.md`.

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
:   A proposition extracted from a log by `curate-extractor`, labeled `lesson`.

Held
:   State of a log belonging to a `running` or `ready` run so another run cannot pick it twice.

Archive proof
:   Rule at `commit`: only move a log/stub pair byte-for-byte into `work/<p>/log/archive/` when every output derived from it has been resolved.

Breaker
:   Background circuit breaker tripped after `2` consecutive infrastructure failures; requires fixing the cause and one successful manual `curate drive`.

Cooldown
:   The `6`-hour waiting window after a background failure before `curate-bg` picks that project again.
