---
label: wayfinder:grilling
priority: 3
blocked-by: []
---
# Handle stacked staged target conflicts

## Question

When separate ready runs carry different logs but propose the same note, rule or skill target, what should the later apply do after an earlier apply has changed that target?
Choose the unit of conflict and what remains eligible to stamp, without silently discarding a processed log's only bank outcome.
Preserve the existing user approval boundary for rule and skill drafts.

## Resolution (closed 2026-11-13)

Runs no longer stack, and a conflict drops one outcome while its source files stay uncurated.
- One ready run: background curate starts a run only when no run of any project waits for review; the next run starts after the previous one is reviewed and committed, so it drafts on the bank that run left.
- Unit of conflict: one outcome (note, rule or skill target). Apply drops an outcome whose bank target differs from the run's `startCommit` (content, or present vs absent), as `changedSince()` does today (`bin/feature/curate/apply.mjs:19-25`).
- Archive condition: a log or stub moves to `log/archive/` only when every outcome it sourced was applied, declined or skipped by the run; a file that sourced a dropped outcome stays in `log/` and a later run reprocesses the whole file against the current target.
- Approval: rule and skill drafts still need the user's yes at review; apply still copies the reviewed staged file and never merges.
- Removed by this: `READY_CAP` (`bin/entity/run-state.mjs:13`) and multi-run review in the curate skill (`agent-skills/user-invoked/curate/SKILL.md:39,64-66`); the `keepSrc` exception that stamps a file whose other outcome applied (`bin/feature/curate/apply.mjs:51-55,80-82`), which loses the dropped outcome's claim for good.

Why both parts: one ready run removes conflicts between curate runs; a session or the user can still edit a note, rule or skill while the run waits, so the target check and the stay-in-`log/` rule remain.
Evidence (34 `apply.json` receipts under bank `.cache/curate/`, 2026-11-13): 10 of 186 applied targets were written by more than one run; the receipts keep no drop reason, so actual conflicts are not counted.
Cost accepted: an unreviewed run pauses background curate for as long as it waits; a reprocessed file re-extracts claims already applied, which the writer and drafter skip as held.
Source: user 2026-11-13 "đồng ý" (one ready run plus files stay on a dropped outcome).
Rejected: keep today's behaviour (the `keepSrc` path loses claims); one ready run alone (no rule for edits made while it waits); later apply overwrites (loses the earlier edit); merge at apply by an agent (an extra paid role, and the user no longer approves the exact text written).
Outside this ticket: a second identical apply reading its own write as `target-changed` stays with backlog `retry-staged-apply-target-changed`.
