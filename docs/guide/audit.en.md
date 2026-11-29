# Audit and Measures

!!! abstract "10-second summary"
    **Audit** checks a claim about the framework against evidence and a threshold you approve before reading numbers.
    Data flows through four stages: **Snapshot** appends source rows into `audit/history.jsonl`, **Report** recomputes 54 **measures** on read, **Dashboard** builds a static HTML page across 4 tabs, and **Audit** compares evidence against your threshold to reach a conclusion.
    Authoritative sources: `docs/spec/audit/README.md`, `docs/spec/audit/instruments.md`, and `bin/feature/audit/`.

## Main parts

<div class="grid cards" markdown>

-   :material-camera-outline:{ .lg } **Snapshot (`bank audit snapshot`)**

    ---

    Collects source rows from sessions, the bank, Curate, and PRs into `audit/history.jsonl`.
    Runs automatically in the background at session start when the 7-day cycle is due, or manually in the foreground.

-   :material-chart-box-outline:{ .lg } **Measures (54 metrics)**

    ---

    Measurements over a defined data group, split across 4 tabs: Overview (10), Curate (13), Orchestrate (13), and Bank memory (18).
    Can be viewed before a threshold exists, without carrying a pass or fail verdict.

-   :material-file-chart-outline:{ .lg } **Report (`bank audit report`)**

    ---

    Recomputes measures from history and available sources on request.
    Supports filtering by ID, viewing all periods (`--all`), JSON output, `--offline` mode, or per-PR context (`--pr <n>`).

-   :material-view-dashboard-outline:{ .lg } **Dashboard & Audit (`audit-dashboard.mjs`)**

    ---

    Builds a static HTML page in `work/<project>/docs/audit-measures-dashboard/` with 4 measure tabs and 1 glossary tab.
    Audit adds the claim, threshold, independent cross-check, and finding decisions (plus a **Judge** for labeled samples).

</div>

```mermaid
flowchart LR
    S["Session, bank,<br/>Curate & PR data"]:::source --> SN["Snapshot<br/>Write audit/history.jsonl"]:::collect
    SN --> RP["Report<br/>Compute 54 measures on read"]:::compute
    RP --> DB["Dashboard<br/>HTML page: 4 tabs + glossary"]:::compute
    RP --> AU["Audit & Judge<br/>Compare against approved threshold"]:::decision

    classDef source fill:#f1f5f9,stroke:#475569,color:#0f172a
    classDef collect fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef compute fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef decision fill:#fff3e0,stroke:#ef6c00,color:#e65100
```

## When does a snapshot run and what does it collect?

A snapshot collects data from available sources and appends it to `audit/history.jsonl` in the bank.
Recollecting over the same source data does not add duplicates of the same source line.

```mermaid
flowchart TD
    T{"Trigger snapshot"}:::source -->|"Session start (--due --bg)"| D{"Past 7-day<br/>cycle?"}:::collect
    D -->|"Not yet due"| SKIP["Skip, leave history unchanged"]:::source
    D -->|"Due"| BG["Run in background (--bg)"]:::collect
    T -->|"Manual (foreground)"| LK{"Check bank &<br/>snapshot lock"}:::collect
    BG --> LK
    LK -->|"Missing bank or held lock"| ERR["Foreground errors;<br/>--bg exits 0 silently"]:::warn
    LK -->|"Ready"| RUN["Run collectors"]:::collect
    RUN -->|"One source fails"| PART["Write completed parts,<br/>mark snapshot partial"]:::warn
    RUN -->|"All sources succeed"| OK["Write snapshot marker<br/>to audit/history.jsonl"]:::compute

    classDef source fill:#f1f5f9,stroke:#475569,color:#0f172a
    classDef collect fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef compute fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef warn fill:#ffebee,stroke:#c62828,color:#b71c1c
```

- **Automatically in the background.** At session start, the system checks whether a snapshot is due (`--due --bg`) and may collect in the background without blocking the session.
- **On a cycle.** Seven days by default, configured via `BANK_AUDIT_SNAPSHOT_DAYS`.
- **Manually in the foreground.** `bank audit snapshot` runs directly so you see results, warnings, or errors.

??? info "Failure branches and status details for snapshots"
    | Situation | What happens |
    |---|---|
    | Not yet due (`--due`) | `bank audit snapshot --due` reports not due, exits `0`, and leaves history unchanged. |
    | One collector fails | The other collectors still run; the snapshot is marked partial; foreground reports the failure on stderr and still exits `0`. |
    | Bank does not exist, or another snapshot holds the lock | Foreground reports the error (exit `1`) and creates no new snapshot; `--bg` exits `0` silently. |
    | A background run fails | The session shows no error. Fix the cause, then run `bank audit snapshot` in the foreground to check and collect again. |
    | Unexpected error mid-run | Some lines already written before the failure may remain in `audit/history.jsonl`. |

## What does a report contain and how do you read it?

Run `bank audit report` to see the latest period of each measure group.
Each result states the ID, period, value, unit, sample size `n`, and any missing data.
`null` means no computable value, not zero.

| When you want to see | Command |
|---|---|
| Latest period of every group | `bank audit report` |
| Earlier periods | `bank audit report --all` |
| One measure by ID | `bank audit report --id <id>` |
| Machine-readable data | `bank audit report --json` |
| Skip fetching PR data from remote | `bank audit report --offline` |
| The change context of one PR | `bank audit report --pr <n>` |

### Worked example: from snapshot to report and dashboard

=== "1. Check and collect a snapshot"

    Run in the foreground to make sure the latest source data is in `audit/history.jsonl` and no collector is silently failing:

    ```sh
    node bin/bank.mjs audit snapshot --due
    node bin/bank.mjs audit snapshot
    ```

=== "2. Read the summary report"

    Inspect the latest period or filter by a specific measure, adding `--offline` when you do not need merged-PR data from GitHub:

    ```sh
    node bin/bank.mjs audit report
    node bin/bank.mjs audit report --id curate-success-share --all
    node bin/bank.mjs audit report --offline --json
    ```

=== "3. Read per-PR context"

    When investigating the impact of a merged PR, use `--pr <n>` to inspect the PR metadata, linked item and sessions, session cost, same-period PRs, fix items citing that PR, and before/after periods around the merge (the period containing the merge is excluded):

    ```sh
    node bin/bank.mjs audit report --pr 745
    ```

    If a daily series is missing, the report states the missing field or `no dated series`.
    The before-and-after numbers help investigate a change, but on their own they do not prove the PR caused it.

=== "4. Build and verify the dashboard"

    Build the static HTML page in `work/<project>/docs/audit-measures-dashboard/` and verify it against the report data:

    ```sh
    node tools/audit-dashboard.mjs
    node tools/audit-dashboard.mjs --verify <file>
    ```

??? info "When a report hits a problem (--offline, loader errors, bad rows, usage errors)"
    - **`--offline`.** Skips measures that need merged-PR data and names the skipped measures (on stderr and in the JSON `skipped` field).
    - **One source loader fails.** The report states the error on the affected measures and keeps computing the others; measures sharing a loader only run that loader once per report run.
    - **Merged-PR cache.** If `.cache/audit/gh-merged-prs.json` is younger than `gh.merged_prs_cache_ttl_ms`, the report serves the cache instead of calling `gh`; if a live fetch fails, it falls back to the stale cache.
    - **A history line with a bad format.** Is skipped with a warning on stderr; valid lines are still read.
    - **Command error.** An ID that does not exist, a missing `--id` value, or combining `--pr` with `--id` or `--all` prints usage on stderr and exits `2`.

## What do the 54 measures measure?

The report and dashboard have 54 measures, split across the dashboard's 4 tabs.
Each measure answers one question; expand each group below to see the full list.

??? info "Tab Overview (10 measures)"
    | Measure | Answers the question |
    |---|---|
    | `session-cost-usd-per-week` | How much do sessions cost per week? |
    | `sessions-per-week` | How many sessions run per week? |
    | `session-cache-hit-share` | Share of prompt tokens hitting cache? |
    | `curate-success-share` | Share of curate runs succeeding? |
    | `guard-block-fires-per-session` | How many guard blocks fire per session? |
    | `knowledge-notes-created-per-week` | New knowledge notes created per week? |
    | `sessions-per-cli-role-week` | Which CLIs and roles run the most sessions per week? |
    | `cost-by-model` | How does weekly session cost split by model? |
    | `role-model-cost-week` | How does weekly cost split by role group and model? |
    | `cost-by-project` | Which projects burn the most session cost? |

??? info "Tab Curate (13 measures)"
    | Measure | Answers the question |
    |---|---|
    | `curate-failed-run-share` | Share of curate runs failing? |
    | `curate-dropped-items-per-run` | Items dropped per run? |
    | `curate-omissions-per-run` | Omissions per run? |
    | `curate-fix-prs-per-month` | How many fix PRs does curate need per month? |
    | `curate-duration-and-manual-share` | How long does a curate run take and what share runs manually? |
    | `curate-usd-burned` | How much USD does curate burn per week? |
    | `curate-role-cost-and-timeouts` | Which role costs the most per call and times out most often? |
    | `curate-usd-per-kept-item` | Curate cost per kept item? |
    | `curate-written-invalidated-share` | Share of curate-written notes later invalidated? |
    | `curate-accept-share` | Share of drafts accepted? |
    | `curate-accepted-items-per-run` | Items accepted per run? |
    | `curate-finding-share-by-kind` | Breakdown of findings curate catches itself? |
    | `curate-decline-reasons-by-layer` | Why are rules, skills and notes declined / skipped? |

??? info "Tab Orchestrate (13 measures)"
    | Measure | Answers the question |
    |---|---|
    | `orchestrate-handoff-to-merge-hours-median` | Are orchestrate tasks merging faster? |
    | `backlog-throughput-and-merge-time` | How many backlog items go from dispatch to merge each week? |
    | `orchestrate-usd-per-run` | Median cost per orchestrate run? |
    | `subagent-cost-share` | Cost share going to subagents? |
    | `orchestrate-prompt-bytes` | How many bytes do orchestrate prompt files weigh now? |
    | `orchestrate-owner-turns-per-run` | How many owner turns to steer one run? |
    | `autonomy-turn-class-share` | Are agents handling more turns autonomously? |
    | `unwanted-stop-or-workaround-share` | Share of runs hitting unwanted stops or workarounds? |
    | `consistency-run-kind-share` | Is the run-kind mix stable across weeks? |
    | `verified-body-complete` | Share of PRs with a complete verified body? |
    | `hq-no-rework-share-proxy` | Share of merged PRs needing no rework PR? |
    | `fix-prs-per-merged-pr` | Fix PRs per merged PR? |
    | `role-map-misses-per-week` | How often do role-map misses happen and how long do workers wait? |

??? info "Tab Bank memory (18 measures)"
    | Measure | Answers the question |
    |---|---|
    | `knowledge-notes-invalidated-per-week` | Is knowledge growing faster than invalidation? |
    | `knowledge-notes-unread-90d` | How many active notes were never read in 90 days? |
    | `knowledge-read-count` | Knowledge note reads per week? |
    | `knowledge-summary-defects-share` | Share of notes with summary defects (missing or >80 chars)? |
    | `bank-search-calls-per-session` | How often do agents call bank search per session? |
    | `bank-search-zero-hit-share` | Share of bank searches returning zero hits? |
    | `session-start-chars` | Is session-start context below the bloat threshold (12k)? |
    | `session-start-composition` | What makes up session-start context each week? |
    | `skill-miss-share` | Share of missed skill triggers and which skills never loaded? |
    | `rule-skill-stock` | Weekly rule & learned-skill stock by scope (count & tokens)? |
    | `cleanup-actions-per-month` | Which cleanup actions run each month? |
    | `cleanup-tokens-saved-per-batch` | How many tokens does each cleanup batch save? |
    | `rule-skill-stock-flow` | Growth vs cleanup: tokens added and removed per month? |
    | `guard-inject-fires-per-session` | How many guard injects fire per session? |
    | `guard-pass-fail-and-top-5` | Which guards run most and what are the pass / fail shares? |
    | `corrects-lines-per-month` | How many CORRECTS lines are recorded per month? |
    | `recorded-mistakes` | How many mistakes are recorded per month? |
    | `tool-errors-per-session` | How many tool errors per session and which are most common? |

### Examples of reading with limits

The five measures below illustrate how to read a measure together with its limits; full definitions for all 54 measures are in `docs/spec/audit/instruments.md`.

| Question | Measure and how to read it | Limits to keep in view |
|---|---|---|
| What does a session cost? | `session-cost-usd-per-week` sums session cost by week and platform. | `agy` cost is an estimate; missing sources or missing pricing can make the value missing. |
| Do Curate runs complete? | `curate-success-share` divides runs whose latest status is `ready`, `reviewed` or `committed` by all runs in the week. | A run still `running` is not yet counted as success; success does not mean every draft has been reviewed. |
| How many Curate drafts are accepted? | `curate-accept-share` computes applied items over applied, declined, vetoed and skipped decisions, per layer. | The measure only reads Curate v3 lines; v1 and v2 runs lack the required data. |
| Is knowledge found and read? | `bank-search-zero-hit-share` is the share of searches with no results; `knowledge-read-count` counts note reads. | Searches with no output are not counted in the share; injected notes leave no Read trace. |
| How do guards behave? | `guard-pass-fail-and-top-5` gives the pass and fail shares and the busiest guards per week. | These are outcomes guards recorded; they do not by themselves prove every rule is followed. |

!!! warning "Check `n`, period, platform and `missing` before comparing"
    A measure can be a **proxy**, meaning a number standing in for what you actually want to know, or hold only partial data.
    For example, not seeing a Read does not prove the agent never used a note injected into context.

## What does the dashboard show?

Run `node tools/audit-dashboard.mjs` to build the static HTML page in the bank's `work/<project>/docs/audit-measures-dashboard/`.

- **Four metric tabs and a glossary tab.** Overview, Curate, Orchestrate, Bank memory, and a glossary tab.
- **Measure cells.** Read from `bank audit report --all --json`; each cell carries the ID, period, value, sample size `n`, and a missing-data marker when present.
- **Curate detail and PR impact.** Also reads the Curate cache and shows a change-impact panel when `prImpacts` is passed.

!!! tip "How to read trends and markers on the dashboard"
    - **Trends** are drawn only when there are at least three periods; one or two periods show as early status.
    - **The `*` marker** marks the period in progress, so its value can still change.
    - **`good = up` or `good = down`** states the measure's direction of improvement, not a pass against a threshold.

??? info "When the dashboard hits a problem (--offline, PR impact error, --verify)"
    - **`--offline`.** Skipped cells still appear and a page banner names the measures skipped.
    - **A PR impact report fails.** The dashboard records the error for that PR and still builds the rest.
    - **Verify.** `node tools/audit-dashboard.mjs --verify <file>` checks that every measure cell matches the report JSON (exits `1` on mismatch).

## When does a number become an audit conclusion?

Without a threshold approved by you beforehand, the report and dashboard only present numbers, with no pass or fail conclusion.
A complete audit follows a closed loop from approving criteria to deciding each finding.

```mermaid
flowchart TD
    C["1. Approve charter<br/>(claim, threshold, cross-check,<br/>baseline, exclusions)"]:::decision --> M["2. Compute measure<br/>(+ run Judge if needed)"]:::compute
    M --> J{"Needs Judge<br/>labels?"}:::compute
    J -->|"No"| P["3. Present conclusion,<br/>evidence & impact"]:::compute
    J -->|"Yes"| SC["Blind-label first 5 items<br/>per 20-item block"]:::decision
    SC -->|"Mismatch"| STOP["Do not use Judge numbers<br/>until rechecked"]:::warn
    SC -->|"Match"| P
    P --> DEC{"4. Decide each<br/>finding"}:::decision
    DEC -->|"Accept / Defer"| BL["Record decision +<br/>create backlog item"]:::collect
    DEC -->|"Reject"| REJ["Record rejection<br/>with date"]:::source

    classDef source fill:#f1f5f9,stroke:#475569,color:#0f172a
    classDef collect fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef compute fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef decision fill:#fff3e0,stroke:#ef6c00,color:#e65100
    classDef warn fill:#ffebee,stroke:#c62828,color:#b71c1c
```

### Audit and Judge workflow step by step

=== "1. Approve the charter before reading data"

    Before reading data for an audit, you approve all five items:

    1. The claim to check.
    2. The threshold (bar).
    3. Data and an independent cross-check source.
    4. A baseline, meaning the result kept as the reference for later comparison.
    5. The exclusions.

=== "2. Run the Judge (when labeling is needed)"

    A **Judge** is a model that labels data samples against a fixed question, recording a label and evidence per item along with the prompt, model, and sample used.
    Some Curate and bank-memory measures have been placed out of scope by the owner.

    ```sh
    node bin/bank.mjs audit judge
    ```

    `bank audit judge` runs for the most recent finished ISO week and skips label files already present on a rerun; when there is no data or the Judge fails, the output states the corresponding status.

=== "3. Spot-check the Judge's sample"

    You spot-check part of the Judge's sample in three steps:

    1. For each block of 20 items, you label items 1 to 5 in that order, before seeing the Judge's labels.
    2. A script compares the two label sets.
    3. If the two sets do not match, numbers produced by the Judge are not used until rechecked.

=== "4. Present findings and decide"

    The person performing the audit computes the measure, presents the conclusion with evidence, and records the impact of each finding.
    You decide to accept, reject, or defer; an accepted or deferred finding gets a backlog item.

!!! danger "Rules to keep the Judge objective"
    - Use one fixed model not from the Claude family; if the model fails, the run fails for the whole week rather than switching models.
    - Items the Judge model itself handled are excluded from the sample.
    - Changing the prompt or model starts a new baseline, with no direct comparison to the old baseline.

## Sources

- `docs/spec/audit/README.md` defines the snapshot, report, audit and dashboard flow.
- `docs/spec/audit/instruments.md` defines measures, data sources, limits and the Judge.
- [Curate](curate.md) explains how the drafts tracked by the Curate measures are created and reviewed.

## Glossary

Snapshot
:   One collection pass appending source lines into `audit/history.jsonl` with a collection timestamp; rerunning over the same data adds no duplicates.

Measure
:   A quantitative measurement over a defined data group, returning a value, period, unit, sample size `n`, and missing-data list.

Proxy
:   A stand-in measurement for what you actually want to know (such as Read counts standing in for whether an agent used a note).

Report
:   Measures recomputed on request from history and available sources when running `bank audit report`.

Audit
:   Checking a claim with a measure, evidence, and a threshold approved by you before reading data.

Judge
:   A fixed non-Claude model that labels data samples with evidence against a fixed question, spot-checked blind by the user.
