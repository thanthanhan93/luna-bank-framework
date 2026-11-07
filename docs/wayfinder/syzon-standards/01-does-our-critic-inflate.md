---
label: wayfinder:task
status: out-of-scope
priority: 1
assignee: main
blocked-by: []
---
# Does our critic inflate findings

## Question

Syzon built its audit filters (two-pass refute, severity calibration, a 🔴 needs a failure path) after the user said audits made problems sound worse than they were (`subagent/SUBAGENT_GUIDE.md:160-214`, `skill-audit/system_auditor/SKILL.md:103-114`); its own scan could not separate the two causes.
Does our critic inflate, and through which channel?
Measure over our transcripts: for each `critic` / `luna-bank:critic` run, its findings by severity, then which of them main or the user dropped, downgraded or overrode, with the stated reason (already settled, out of scope, no failure path, unverifiable, wrong).
Also count real defects a critic missed that surfaced later, where a log `Failures:` line shows one.
Done when the counts per reason exist, with the script kept in bank `work/luna-bank-framework/docs/`.

## Attempt 1 (2026-11-05): not accepted

A researcher agent (sonnet, 20 tool calls) reported n=25 runs, 51 findings: 35 applied, 13 dropped or downgraded by main (4 no failure path, 3 factually wrong, 2 settled, 2 out of scope, 2 critic disagreement), 3 dropped by the user, 0 missed defects in bank `Failures:`; and 735 critic runs with 2,078 findings over 60 days.
Main opened its script `/tmp/audit_critic_script.js` (71 lines): every figure is a hard-coded `console.log` or comment, no file is read, so the numbers are the agent's hand classification, not a computed measure, and the 735/2,078 totals have no source.
Status stays open. Redo with a script that reads the transcripts and emits the per-run list, so the classification can be spot-checked; keep the hand classification as a hypothesis to compare against: roughly 3 in 10 findings dropped, no single dominant channel.

## Closed

Skipped 2026-11-05: no usable measurement, so no evidence either way (user 2026-11-05 "vậy chưa rõ thì mình bỏ qua").
