# How Curate works

Curate turns session logs into knowledge notes (`knowledge/`), rules (`rules/`) and skills (`skills/`) in the bank.
`curate-bg` runs on its own once a project has enough `8` finished logs; `/curate` allows a manual run.
You review the results, decide each draft rule/skill, and can veto notes before the system archives logs into `archive/`.

## At a glance

A **run** is one processing pass over a project's logs.
A log and a **stub** (a session summary card created by a hook) of the same session form a **unit**.
Only outputs that have all been resolved allow archiving the pair.

```mermaid
flowchart LR
    A["Finished log"] --> B["Pick batch, create drafts"]
    B --> C["You review"]
    C -->|"Resolved"| D["Archive log and sync bank"]
    C -->|"Held items remain"| E["Log stays for the next run"]
    B -.->|"Run fails"| E
```

| If you want | Go to |
|---|---|
| To understand which logs are picked and what a run does | [Processing branches](#processing-branches) |
| To know where a run can get stuck | [When the background run does not start](#when-the-background-run-does-not-start) |
| To see what is only a draft and what gets persisted | [Outputs and where they live](#outputs-and-where-they-live) |
| To check a run or audit metrics | [Checking and measuring](#checking-and-measuring) |

## Processing branches

### 1. Which logs are finished?

**Settled** means the session attached to the log has finished and is no longer being written.
The system checks conditions in order; once an earlier condition decides, the rest are not considered:

```mermaid
flowchart LR
    A{"Valid closed?"} -->|"Yes"| Z["Settled"]
    A -->|"No"| B{"PID state known?"}
    B -->|"Shut down"| Z
    B -->|"Alive"| O["Still open"]
    B -->|"Unknown"| C{"Silent for at least 2 hours?"}
    C -->|"Yes"| Z
    C -->|"No"| O
```

1. **Valid `closed:`.** For a log, the file's modification time (`mtime`) must not exceed the `closed` mark by more than `windows.log_closed_tolerance_ms` (`5` seconds). For a stub, a valid `closed:` mark is enough.
2. **Process state.** If `session:` has a PID record, a live PID keeps the log open even after more than `2` hours of silence; a shut-down PID lets the log be picked immediately. The system reads Claude and OpenCode session records, plus agy records when present.
3. **Silence.** Only when the PID cannot be determined does an `mtime` at least `windows.session_idle_ms` (`2` hours) in the past allow picking the log.

A session left open in the background with a live PID is never picked up by curate.

| When, who | Block or branch | What is left behind and checked |
|---|---|---|
| `curate-bg` or `prep` reads `work/<p>/log/`; the hook writes `closed:` | A live PID keeps the log open; without a PID, `2` hours of silence is needed | The log stays in `log/`; `settledLogDates()` excludes held stubs and logs from the pick list. There is no dedicated read-only command that counts settled logs. |

### 2. Which logs does a run take?

`prep` pairs a log with the stub of the same `session:`; the stub's content is not sent to the extractor.
Orphaned stubs of finished sessions, or logs that finished without extractable content, are classified **noise**: no agent is called to process them, but they are still considered for archiving at the end.

```mermaid
flowchart TD
    A{"How is the run started?"} -->|"Background"| B["Check threshold and cooldown"]
    A -->|"Manual"| C["Pick eligible logs"]
    B -->|"Eligible"| C
    B -->|"Not yet or waiting"| D["Not started"]
    C --> E["Gather the oldest batch"]
    E --> F["Newer logs wait for the next run"]
```

The diagram describes runs started by the driver; a direct `prep` call can create several batches.

- **Background run.** `gate()` requires a project with at least `curate.trigger_logs_count` (`8`) settled logs that are not held, and a `cooldown` that has passed (`6` hours after a background failure). `pick()` chooses the project with the oldest settled logs.
- **Manual run.** `/curate` calls `drive`; it does not depend on the `8` threshold or the cooldown, and it also skips the breaker and the `ready`-run checks of other projects. `/curate review` only takes runs already `ready`, and starts no new pipeline.
- **Packaging.** The driver uses `prep --one-batch` to fetch the oldest batch within `curate.batch_budget_chars` (`40,000` characters). Newer logs wait for the next run. A direct `prep` call without `--one-batch` can create several batches.
- **No double-picking.** Logs in a `running` or `ready` run are held. A `failed` or already `reviewed` run releases unpersisted logs for the next pass.

| When, who | Block or branch | What is left behind and checked |
|---|---|---|
| `curate-bg` runs `gate()` and `pick()`; `prep` classifies units and closes batches | `below-threshold`, `cooldown`, or logs held by another run; the first two reasons only block background runs | `units.json` records `startCommit`, `units`, `noise`; `prep/batch-<k>.prompt.md` holds the line-numbered log; `status.json` is `running`. See `curate runs` or `curate status <run-id>`. |

### 3. How does a run produce drafts?

A **claim** is a proposition taken from a log, labeled `fact` or `lesson`.
The driver runs the steps below in order; only the roles named with a step run in parallel.

```mermaid
flowchart TD
    A["Split and validate claims"] --> B["Grep, gather context"]
    B --> C["Writer: draft notes"]
    B --> D["Drafter: draft rules, skills"]
    C --> E["Verify drafts"]
    D --> E
    E -->|"Pass"| F["Wait for your review"]
    E -->|"Still failing after retry"| G["Run failed"]
```

1. **Extract and validate.** `curate-extractor` writes claims per batch; the pool runs at most `curate.bg_parallel_count` (`4`) batches. A driver-started run has a single batch. `validate` checks source lines and labels; a failing batch is retried once.
2. **Grep and inputs.** `grep` cross-checks facts against the project scope's repo, not `global`. `inputs` fetches the INDEX, the list of rules/skills and the most recent `90`-day decision slices from `curate/decisions.jsonl` per layer.
3. **Write and draft.** `curate-writer` and `curate-drafter` run at the same time. The writer creates notes in `write/stage/` and `write/manifest.json`. The drafter groups lessons into rule, skill or skip, writing to `draft/` with `drafts.json` and a `decline_hint` for reference.
4. **Repair and verify.** The driver cross-checks claim IDs, target scope, frontmatter and draft files. The driver retries a role once only when the role ran past its deadline, was stopped for repeating a failing tool call (by default, 5 consecutive failures with the same tool and input kill the process group immediately, cost unknown), or produced output that is missing or malformed; a startup error, a nonzero exit or `is_error` fails the step immediately, with no retry. Success moves the run to `ready`; failure records `failed` and `findings.jsonl`.

A noise-only run does not call the three agents; it still passes the verification step and becomes `ready`.
If a run is `failed`, only run `drive --resume <run-id>` at your request; completed steps and outputs are reused, and only the failed role runs again.
One resume does not recheck logs edited after `prep`.

| When, who | Block or branch | What is left behind and checked |
|---|---|---|
| The driver runs after `prep`, calling the three agents and CLI steps | `preflight`, `context agent`, timeout, or validate/verify failures after retry | `extract/`, `validate/`, `grep/`, `inputs/`, `write/`, `draft/`, `verify/summary.txt`, `roles.jsonl`, `findings.jsonl`; `curate status <run-id> --why` explains a failed run. |

### 4. What do you review?

`ready` is the stop where it waits for you; a run does not expire on its own.
`/curate` presents a Report block about notes and excluded items before commit, even when there are no draft rules/skills.
`curate apply --run <run-id> --show` prints `DRAFTS <n>`, the numbered drafts, diffs, `quote:`, `src:`, `declined-before:` if previously declined, and `decline-hint:`.
Draft rules/skills are presented in groups of at most `10` items.

| Decision | What happens |
|---|---|
| `y` or `--yes` | Writes the selected draft rules/skills to the bank; writer notes you approved move from the staging area into `knowledge/`. |
| `n` or `--decline-reasons` | The draft is not written. You may give a reason; otherwise the agent writes one prefixed `agent:`. When using the CLI directly, you must supply a reason. `decline_hint` cannot substitute. The decision goes into `curate/decisions.jsonl` so later runs avoid repeating it. |
| `e` | The agent proposes an edit; your confirmation also approves writing it. The agent updates the staged file and displays it again before writing. If you reject the edit, the staged file stays unchanged and you choose again. |
| Veto notes (`--veto-notes`) | Notes are not brought into the bank; the notes' source logs stay in `log/` for next time. |
| The `from` file of a move was edited after the run started | `apply` keeps `from` and prints `from-kept`. |
| Write fails mid-run | Targets already written count as applied; rerunning converges to the same result. |
| Target changed after `startCommit` | `apply` reports `dropped` or `refused` with `target-changed`; the source stays in `log/` for reprocessing. |

`--show` is a preview step; an older numbered choice is rejected if the draft list changed after viewing.
Even with no drafts, `apply --yes none` is still required before `commit`.

| When, who | Block or branch | What is left behind and checked |
|---|---|---|
| You choose via `/curate`; `apply` carries out the decision when the run is `ready` | Missing decline reasons; drafts changed after `--show`; target changed after `startCommit` | The bank receives the approved items; `apply/shown.json`, `apply/apply.json`, `apply/dropped.json` or `apply/refused.json` record the outcome. Preview with `curate apply --run <run-id> --show`. |

### 5. Which logs get archived?

`commit` uses **archive proof**: a log or stub moves into `work/<p>/log/archive/` only when every output derived from it has been handled.
Notes must be applied or skipped; drafts must be approved, declined or skipped; noise needs no claim resolution.
If one side of the log/stub pair still has `dropped`, `refused`, `vetoed`, held-for-secret, or undecided items, both sides stay in `log/`.

```mermaid
flowchart LR
    A["Log and stub of the same session"] --> B{"All outputs resolved?"}
    B -->|"Yes"| C["Both go to archive"]
    B -->|"No"| D["Both stay in log"]
```

The system moves files byte-for-byte, adds no frontmatter, and never deletes logs.

`commit` writes `commit/body.txt`, runs `bank check` but only prints `warn:` lines, then calls `bank sync` to create a commit carrying `run: <id>` and writes `committed.txt`.
The run moves to `reviewed`; unpersisted logs leave the `held` state.
If sync fails, commit returns an error; if the commit was made locally but the push failed, the line `<sha> not pushed: ...` must be reported again.

| When, who | Block or branch | What is left behind and checked |
|---|---|---|
| After `apply`, `commit` checks each source and syncs the bank | Missing decision or `apply/apply.json`, missing `verify/summary.txt`, run already committed, or sync failure | Resolved logs go to `archive/`; logs with issues stay in `log/`; `commit/body.txt` and `committed.txt` record the outcome. Read the `committed <sha>` line and every `warn:`. |

## When the background run does not start

`gate()` checks in order `off`, `no-claude`, `no-key`, `running`, `breaker`, `unreviewed`, project selection (`cooldown` or `below-threshold`), `no-router`, then `locked`.
The first matching reason decides the outcome; the tables below group by how to handle it, not by check order.
`curate-bg` can write or delete `bg-skip.json` even when blocked, so this command is not a read-only check.

### Fix configuration or services

| Reason | Meaning | How to fix |
|---|---|---|
| `off` | Background runs are disabled | Run `node bin/bank.mjs curate-bg --on`. |
| `no-claude` | No `claude` in `PATH` | Install the CLI or fix `PATH`. |
| `no-key` | Missing `NINEROUTER_KEY` or `NINEROUTER_URL` | Set both environment variables. |
| `no-router` | `NINEROUTER_URL` cannot be reached | Check the URL and the 9router service. |

### Resolve an existing run

| Reason | Meaning | How to fix |
|---|---|---|
| `running` | Another run is in progress; a `running` run not updated for longer than `RUN_FAILED_AFTER_MS` is read as `failed` | Check `curate status <run-id>`; `curate runs` only lists finished runs. |
| `locked` | Another background run holds `bg.lock` | Wait for the lock to release; a lock older than `3` hours may be reclaimed. |
| `breaker` | The two most recent consecutive runs failed on infrastructure (model, auth, budget or router) | Fix the cause, then run `curate drive` manually once successfully. |
| `unreviewed` | A `ready` run awaits review, possibly in another project | Use `/curate review` and complete the commit. |

### Wait for logs or run manually

| Reason | Meaning | How to fix |
|---|---|---|
| `below-threshold` | No project has enough `8` settled, unheld logs yet | Wait for more logs or call `/curate` manually. |
| `cooldown` | A project with enough logs failed a background run within `6` hours | Wait out the cooldown or use `curate drive --project <p>`. |

Before `gate()`, `curate-bg` exits with code `0` and prints nothing if the bank directory is missing, it is inside a `BANK_BG` process, or it is running inside an Orca worker.
The missing-bank case means fixing `MEMORY_BANK`; the other two cases avoid a background run re-spawning itself.

## Outputs and where they live

### In the temporary run dir

`bank:.cache/curate/<run>/` is ignored by the bank at commit time.
These files serve tracking and resuming the run; they are not final results in the bank.
`failed` and `reviewed` runs older than `curate.prune_days` (`30` days) are pruned when the background gate opens; `ready` runs are not pruned by age.

| Data | Path | Used for |
|---|---|---|
| Units, noise and the original commit | `units.json` | Holding sources and checking targets at `apply`. |
| Status `running`, `ready`, `failed`, `reviewed` | `status.json` | `gate()`, `curate status` and session notifications. |
| Line-numbered batch logs | `prep/batch-<k>.prompt.md` | Extractor input. |
| Claims and claim rejection reasons | `extract/`, `validate/` | Grep and the draft-writing agents. |
| Cross-check results and context | `grep/`, `inputs/` | Writer and drafter. |
| Draft notes and manifest | `write/stage/`, `write/manifest.json` | Verify and apply. |
| Draft rules/skills and their index | `draft/`, `draft/drafts.json` | Display, review and apply. |
| Review outcomes and blocked targets | `apply/` | Archive proof and audit. |
| Check results, commit content, commit code | `verify/summary.txt`, `commit/body.txt`, `committed.txt` | Commit and the reviewed state. |
| Role invocations and failures | `roles.jsonl`, `findings.jsonl` | `curate status --why` and audit. |

`bg.lock`, `bg.log`, `bg-skip.json` and `runs.jsonl` sit directly in `bank:.cache/curate/`, shared across runs.

### In the bank after review

| Data | Path | Who uses it |
|---|---|---|
| New or updated notes | `knowledge/<scope>/<slug>.md` | Search and session context. |
| Approved rules | `rules/<scope>/<slug>.md` | Rules-loading hooks and the drafter. |
| Approved skills | `skills/<scope>/<name>/SKILL.md` | Skills-loading agents and the drafter. |
| Decline reasons and skipped items | `curate/decisions.jsonl` | Later runs read decision slices; audit. |
| Resolved logs/stubs | `work/<p>/log/archive/` | Recent activity; skipped by `prep`. |
| The run's commit | Bank git history | Sync, check and audit. |

## Checking and measuring

The following commands run at the repo holding `bin/bank.mjs`.
`curate runs`, `curate ready`, `curate status` and `apply --show` are for viewing; `curate prep`, `curate drive`, `curate-bg`, `apply --yes` and `commit` can change state.

| Want to know | Command | Reading the result |
|---|---|---|
| Finished runs | `node bin/bank.mjs curate runs` | Each line has a timestamp, run ID, status, error if any, cost and duration; not for finding a running run. |
| Runs awaiting review | `node bin/bank.mjs curate ready` | `ready` runs oldest first; no line means no matching run. |
| A specific run or its errors | `node bin/bank.mjs curate status <run-id> --why` | For a `failed` run, also prints the failing step, role invocations and raw log paths. |
| Drafts and notes before a decision | `node bin/bank.mjs curate apply --run <run-id> --show` | `DRAFTS <n>` is the number of drafts to review, followed by content to read. |
| Checks after commit | The `committed <sha>` line, `warn:` lines and `<sha> not pushed: ...` | Distinguish a successful commit, bank check warnings and an unfinished push. |

### Other branches during a manual run

`/curate` calls `curate drive` and receives `run <id> ready|running|started`; an existing `ready` run is reused, a `running` run is not started again.
`/curate all` processes projects one at a time, one run per project; each `ready` run still needs its own review and commit.
While waiting, `curate status <run-id> --wait` returns code `0` if already `ready` or `reviewed`, code `2` if still running, code `1` on failure, and code `3` if the run cannot be read.
For code `1`, check `status <run-id> --why` and stop; only use `drive --resume <run-id>` when you ask for a retry.
If `drive` reports `nothing to curate` or `locked`, there is no new run to review.

### Audit metrics

| `curate-*` code | Question it measures |
|---|---|
| `curate-failed-run-share` | In the last `30` finished runs, the failure share by cause and step? |
| `curate-success-share` | Per week, the share of runs whose latest status is `ready`, `reviewed` or `committed`? |
| `curate-dropped-items-per-run` | The average number of `dropped` items per run in that set of `30` runs? |
| `curate-omissions-per-run` | The average number of `class: omission` findings per run in that set? Counts recorded findings, including from before the retry. |
| `curate-fix-prs-per-month` | How many PRs fixing curate code per month? |
| `curate-accept-share` | Per layer, the applied share over applied, decline, veto and skip? Uses `curate-run` v3 only, with no direct comparison to the v1/v2 series. |
| `curate-accepted-items-per-run` | Median and p90 of accepted items by `rule`, `skill`, `note`? |
| `curate-duration-and-manual-share` | Median duration and the share of manual runs per week? |
| `curate-decline-reasons-by-layer` | The decline/skip share and reasons per layer? |
| `curate-role-cost-and-timeouts` | Average cost, failed role-invocation share and median duration per role? The timeout share currently lacks a per-layer breakdown. |
| `curate-finding-share-by-kind` | The finding share by `class` or `severity`? |
| `curate-written-invalidated-share` | How many written items were later invalidated or deleted? |
| `curate-usd-per-kept-item` | The USD cost per kept item? |
| `curate-usd-burned` | The cost of failed runs per week? |

`curate-review-seconds-per-draft` is in the audit spec but has no dedicated measuring script in `bin/feature/audit/measure/` yet.

## Sources

- Flow and file formats: `docs/map/curate.md:4-25`.
- Review steps and error handling: `prompts/commands/curate/SKILL.md:20-60`.
- Settled conditions: `bin/entity/log-list.mjs:48-84`; thresholds: `config/defaults.json:75-90`, `config/defaults.json:118-129`.
- Background gate and exits: `bin/feature/curate/bg.mjs:22-54`, `bin/feature/curate/bg.mjs:101-147`.
- Batches, run state and driver: `bin/feature/curate/prep.mjs:40-144`, `bin/entity/run-state.mjs:38-68`, `bin/entity/run-state.mjs:93-118`, `bin/feature/curate/driver.mjs:90-168`, `bin/feature/curate/driver.mjs:267-289`.
- Apply and archive: `bin/feature/curate/apply.mjs:57-150`, `bin/feature/curate/apply.mjs:282-448`, `bin/feature/curate/archive.mjs:89-188`, `bin/feature/curate/commit.mjs:16-158`.
- Audit definitions: `docs/spec/audit/instruments.md:27-37`, `docs/spec/audit/instruments.md:222-240`, `docs/spec/audit/instruments.md:344-447`.
