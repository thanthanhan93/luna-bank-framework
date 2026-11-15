# Audit standard

Purpose: one charter and one process that every audit in this project fills before it runs.
Scope: an audit verifies a stated claim against a bar with evidence, and ends in recorded changes.
Evaluation, diagnosis and design review are different activities; see Routing.

## Charter - fill before measuring

- **Claim**: one falsifiable sentence, the thing being judged.
- **Bar**: thresholds that decide pass or fail, frozen before any data is read, approved by the owner.
- **Data**: named paths of telemetry the audit will read.
- **Ground truth**: at least one source independent of the claim's author.
- **Baseline**: a prior measurement on the same instrument, or a comparison arm.
- **Out of scope**: what this audit will not judge, so it does not balloon.

## Process

1. Charter approved by the owner; the bar is the owner's call, never the auditor's.
2. Measurement by a repeatable script, never ad-hoc greps.
3. Evidence read by someone independent of the audited work (isolated readers; the coordinating context holds only their reports).
4. One verdict per claim: justified, partial, or not; every verdict cites evidence.
5. Findings ranked by impact; each carries a number and its proof.
6. Changes recorded in a durable place: rule, guard, backlog item, or protocol edit.
7. New baseline written where the old one lives.

## Output contract

Four outputs, all required: verdicts per claim, findings ranked by impact, recorded changes, new baseline.
An audit that produces only prose is a report; one without recorded changes is an invoice.

## Routing - when it is not an audit

| Situation | Activity | Input | Output |
|---|---|---|---|
| A bar can be named and a claim stated | Audit | claim, bar, data, ground truth, baseline | verdict |
| No bar exists yet; need a number first | Eval | self-set bar plus measurement cases | measured rate |
| "Why does it keep failing" | Diagnosis | repeated symptom | root cause |
| "How should it work" | Design review | a design plus alternatives | decision or ADR |

## Charter template

```
Claim: <falsifiable sentence>
Bar: <thresholds, frozen>
Data: <paths>
Ground truth: <independent sources>
Baseline: <prior number or comparison arm>
Out of scope: <list>
Verdicts: <one per claim, each citing evidence>
Changes: <rule | guard | backlog | protocol, with paths>
New baseline: <number, stored where the old one lives>
```
