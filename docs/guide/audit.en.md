# Audit and Measures

Audit helps you check a claim about the framework with evidence and thresholds you set.
A measure is a measurement over a defined data group, such as weekly cost or the share of Curate runs that succeed.
You can view a measure before a threshold exists, but that number carries no pass or fail conclusion yet.

## At a glance

```mermaid
flowchart TD
    A["Session, bank, Curate and PR data"] --> B["Snapshot<br/>Records source lines into history"]
    B --> C["Report<br/>Computes measures when you read"]
    C --> D["Dashboard<br/>Shows numbers and trends"]
    C --> E["Audit<br/>Compares evidence against thresholds you approved"]
```

| Step | What it is |
|---|---|
| Snapshot | One data collection pass, stamped with the collection time. |
| Report | Recomputes measures from history and available sources on request. |
| Dashboard | A static HTML page built from the report and Curate data. |
| Audit | Needs an additional question, evidence and a threshold to reach a conclusion. |

## When does a snapshot collect data?

- **Automatically.** At session start, the system checks whether a snapshot is due and may collect in the background.
- **On a cycle.** Seven days by default, configured via `BANK_AUDIT_SNAPSHOT_DAYS`.
- **Manually.** `bank audit snapshot` runs in the foreground so you see results or errors.
- **Where it is stored.** `audit/history.jsonl` in the bank. Recollecting does not add duplicates of the same source line.

| Situation | What happens |
|---|---|
| Not yet due | `bank audit snapshot --due` reports not due and leaves history unchanged. |
| One source fails | The other sources still run; the snapshot is marked as missing a part. |
| Bank does not exist, or another snapshot holds the lock | The foreground run reports the error and creates no new snapshot. |
| A background run fails | The session shows no error. Fix the cause, then run in the foreground to check and collect again. |
| Another error mid-run | Some lines already written may remain in history. |

## How do you read a report?

Run `bank audit report` to see the latest period of each measure group.
Each result states the value, period, unit, sample size `n` and any missing data.
`null` means no computable value, not zero.

| When you want to see | Command |
|---|---|
| Earlier periods | `bank audit report --all` |
| One measure by ID | `bank audit report --id <id>` |
| Machine-readable data | `bank audit report --json` |
| Skip fetching PR data from remote | `bank audit report --offline` |
| The change context of one PR | `bank audit report --pr <n>` |

### When a report hits a problem

- **`--offline`.** Skips measures that need merged-PR data and names the measures skipped.
- **One source fails.** The report states the error on the affected measures and keeps computing the others.
- **A history line with a bad format.** Is skipped; valid lines are still read.
- **Command error.** An ID that does not exist, or combining `--pr` with `--id` or `--all`.

### Per-PR report

A per-PR report shows:

- the PR, item and session involved;
- the measure periods before and after merge;
- session cost, the PR's period and the fix items citing that PR.

The period containing the merge is excluded from the before-and-after comparison.
The report states a missing field, or that there is no daily data series.
The before-and-after numbers help investigate a change, but on their own they do not prove the PR caused it.

## What do the measures tell you?

The measures below are examples for reading a report, not the full list.
Each measure's definition, input data and limits are in `docs/spec/audit/instruments.md`.

| Question | Measure and how to read it | Limits to keep in view |
|---|---|---|
| What does a session cost? | `session-cost-usd-per-week` sums session cost by week and platform. | `agy` cost is an estimate; missing sources or missing pricing can make the value missing. |
| Do Curate runs complete? | `curate-success-share` divides runs whose latest status is `ready`, `reviewed` or `committed` by all runs in the week. | A run still `running` is not yet counted as success; success does not mean every draft has been reviewed. |
| How many Curate drafts are accepted? | `curate-accept-share` computes applied items over applied, declined, vetoed and skipped decisions, per layer. | The measure only reads Curate v3 lines; v1 and v2 runs lack the required data. |
| Is knowledge found and read? | `bank-search-zero-hit-share` is the share of searches with no results; `knowledge-read-count` counts note reads. | Searches with no output are not counted in the share; injected notes leave no Read trace. |
| How do guards behave? | `guard-pass-fail-and-top-5` gives the pass and fail shares and the busiest guards per week. | These are outcomes guards recorded; they do not by themselves prove every rule is followed. |

Check `n`, period, platform and `missing` before comparing two numbers.
A measure can be a **proxy**, meaning a number standing in for what you actually want to know, or hold only partial data.
For example, not seeing a Read does not prove the agent never used a note injected into context.

## What does the dashboard show?

Run `node tools/audit-dashboard.mjs` to build the dashboard in the bank's `work/<project>/docs/audit-measures-dashboard/`.

| Section | Content |
|---|---|
| Tabs | Overview, Curate, Orchestrate, Bank memory, and a glossary tab. |
| Measure cells | Taken from `bank audit report --all --json`. Each cell has the measure, period, value, sample size and, when present, a missing-data marker. |
| Curate detail | Also reads the Curate cache. |
| PR impact panel | Shows when `prImpacts` is passed to the dashboard. |

### How to read the dashboard

- **Trends.** Drawn with at least three periods; one or two periods show as early status.
- **The `*` marker.** Marks the period in progress, so its value can still change.
- **`good = up` or `good = down`.** States the measure's direction of improvement, not a pass against a threshold.

### When the dashboard hits a problem

- **`--offline`.** Skipped cells still appear and a banner names the measures skipped.
- **A PR impact report fails.** The dashboard records the error for that PR and still builds the rest.
- **Verify.** `node tools/audit-dashboard.mjs --verify <file>` checks that measure cells match the report data.

## When does a number become an audit conclusion?

Before reading data for an audit, you approve the following items.

1. The claim to check.
2. The threshold.
3. Data and an independent cross-check source.
4. A baseline, meaning the result kept as the reference for later comparison.
5. The exclusions.

Then the person performing the audit computes the measure, presents the conclusion with evidence, and records the impact of each finding.
You decide to accept, reject or defer; an accepted or deferred finding gets a backlog item.
Without an approved threshold, the report only presents numbers, with no pass or fail conclusion.

### Judge

A **Judge** is a model that labels data samples against a fixed question.
The Judge records a label and evidence per item; the result must note the prompt, model and sample used.
Some Curate and bank-memory measures have been placed out of scope by the owner.

| Topic | Rule |
|---|---|
| Model | One fixed model, not from the Claude family. If the model fails, the run fails for the whole week rather than switching models. |
| Sample | Items the Judge model itself handled are excluded from the sample. |
| Prompt or model change | Starts a new baseline, with no direct comparison to the old baseline. |
| Runs | `bank audit judge` runs the Judge for the most recent finished ISO week. Label files already present are skipped on a rerun. |
| No data, or the Judge fails | The command output states the corresponding status. |

You spot-check part of the Judge's sample as follows.

1. For each block of 20 items, you label items 1 to 5 in that order, before seeing the Judge's labels.
2. A script compares the two label sets.
3. If the two sets do not match, numbers produced by the Judge are not used until rechecked.

## Sources

- `docs/spec/audit/README.md` defines the snapshot, report, audit and dashboard flow.
- `docs/spec/audit/instruments.md` defines measures, data sources, limits and the Judge.
- [Curate](curate.md) explains how the drafts tracked by the Curate measures are created and reviewed.
