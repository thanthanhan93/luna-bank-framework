# Practices spec: eval, diagnosis, design review

Status: approved by the owner (2026-11-15).
Audits are defined in `docs/spec/audit/README.md`; this file defines the three other activities and how each one starts, runs and ends.

## Purpose

Each activity answers one kind of question and ends in one recorded output, so no question is answered twice in two places.

| Activity | Question it answers | Output |
|---|---|---|
| Eval | What number does this behaviour reach? | A measured rate with its date |
| Diagnosis | Why does this keep failing? | A root cause and a fix item |
| Design review | How should this work? | A recorded decision or an ADR |

## Eval

- **Starts when:** a success line needs a number and has none, or a PR changes how agents behave (protocol, skill, rule, hook text).
- **Input:** the cases the change touches, and a control arm (`--no-bank`, or the old text).
- **Runs:** `eval/run.mjs` on the touched cases only; the harness and case format are owned by `docs/spec/memory/eval.md`.
- **Accepts:** the eval is complete when every touched case has a recorded result in both arms.
- **Output:** the rate per case and per arm, with model, date and head, written to the history file named in the audit spec.
- **Decides:** the owner; an eval reports a number and never sets its own bar.
- **On failure:** a case that errors is reported as not run, never as failed or passed.
- **Open:** the harness covers bank-memory only; curate and orchestrate have no eval cases.

## Diagnosis

- **Starts when:** the same symptom is seen twice, or an audit question fails its bar.
- **Input:** each occurrence of the symptom, by `path:line`, transcript or run id.
- **Runs:** in a backlog item of `kind: fix`, opened before the first fix attempt.
  1. Reproduce the symptom, or cite the record that shows it.
  2. Trace it back to the first place the system went wrong.
  3. Write the cause into the item as `Cause: <path:line or PR n>` and `catchable: yes` or `no` (whether the process should have caught it).
  4. Fix it there; a guard counts as the fix only when the state it handles is legitimate.
- **Output:** the fix PR, and the `Cause:` line kept in `backlog/done/`.
- **Decides:** the agent finds the cause; the owner approves the fix.
- **On failure:** with no root cause found, the item stays open, lists each hypothesis it ruled out, and is not closed by a workaround.

## Design review

- **Starts when:** the question is "how should this work", or an audit or diagnosis finding needs a design change.
- **Input:** the goal line the design serves, the current behaviour (spec and `path:line`), and at least two options.
- **Runs:**
  1. Open the options with the `redesign` skill.
  2. The owner chooses.
  3. Record the choice with the `settle-decision` skill; it decides whether an ADR is needed.
  4. Spec edits follow the recorded decision, never precede it.
- **Output:** a proposal with the choice marked, and an ADR when the decision outlives the change.
- **Decides:** the owner.
- **On failure:** a choice the owner has not made stays open in the proposal; no code or spec changes on an open choice.

## How the activities connect

- **Audit to eval:** an audit question with no number yet starts an eval.
- **Audit to diagnosis:** an audit question that fails its bar starts a diagnosis.
- **Diagnosis to design review:** a cause the current design cannot fix starts a design review.
- **Back to audit:** eval numbers and `Cause:` lines are audit data (Faster, Valuable and No bugs from the process in the audit set).

## Rejected

- **Defining the activities inside the audit spec:** each activity has its own trigger and output; in one file the audit charter would have to describe all four.
- **A new diagnosis skill:** a fix item with a required `Cause:` line does the job and also feeds the audit set.
