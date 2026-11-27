# Audit topic moves to `standing-audit-practice` (2026-11-14)

Decision record for one choice of the owner.
Source: user 2026-11-14 "đồng ý chuyển chủ đề audi qua đó để define lại định nghĩa".
All paths are in `work/luna-bank-framework/` in the bank unless stated.

## Today

Two places describe how the system is measured and audited.
- **Backlog item `standing-audit-practice`** with `docs/2026-11-14-audit-standard-spec.md` (how one audit runs) and `docs/2026-11-14-audit-inputs-spec.md` (what is recorded, per domain).
- **The Control part of `docs/2026-11-14-system-improvement-proposal.md`:** changes C1 (weekly scorecard), C3 (dated follow-ups), C4 (finding-to-decision register) and C5 (audit policy with a coverage table).

They overlap, and they disagree on where baselines live.
The comparison is in `docs/2026-11-14-system-proposal-spec-check-report.md` section 6: of 14 ideas of the practice, the proposal covers 5, covers 3 in part and lacks 6.

## Choice

The audit topic has one owner: backlog item `standing-audit-practice`.
That item redefines the audit framework; the proposal points to it and no longer holds it.

| Option | What it does | Gain | Cost or risk |
|---|---|---|---|
| A. The practice item owns it (chosen) | C1, C3, C4, C5 move there | One definition, one decision | Proposal depends on that item |
| B. The proposal owns it | Practice specs fold into the proposal | Proposal stands alone | A one-time doc holds a standing practice |
| C. Both stay, cross-cited | Today's state | No edit | Same decision asked twice |

The choice matches the recommendation; no dissent to record.

## What follows from it

- **Moves to the practice item:** which parts are audited and how often, what starts an audit or a weekly measurement, dated follow-ups, the register from finding to decision. These are C1, C3, C4 and C5.
- **Stays in the proposal, as instruments:** C2 (effect check per behaviour PR), C6 (guard outcome), C7 (eval history), O2 (run record), K6 (curate history). Each names the audit input it feeds.
- **The proposal's version three has three parts,** as `docs/goals.md` in the repo: bank-memory, curate, orchestrate. Control is not a part.
- **Where baselines live:** the Measure, Baseline and Bar cells of `docs/project-index.md` in the repo, as the project standard says (`prompts/skills/utility/project-standard/SKILL.md` § Measure, baseline, bar). The scorecard, if kept, fills those cells.

## Not decided here

The owner asked for the definition to be redefined; its content is open.
- **The definition of an audit and of the framework:** the standard separates audit, eval, diagnosis and design review; whether the framework covers all four or audits only.
- **The measures:** the practice item says the five framework measures are not settled.
- **The policy:** the list of parts and components, a cadence for each, and the trigger.
- **Domains to parts:** the inputs spec has four domains; the goals have three parts.
- **Retention:** which records must outlive 30 days, and by what means.

## Next step

The practice item gets a first Todo for the redefinition.
The two audit specs are not edited before the owner reviews the redefinition.

ADR: not needed: the decision is easy to reverse, it only sets which doc owns a topic.
