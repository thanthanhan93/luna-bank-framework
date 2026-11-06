---
label: wayfinder:grilling
status: out-of-scope
priority: 4
assignee:
blocked-by: [01]
---
# Critic changes

## Question

Which, if any, of four Syzon audit standards change `agents/critic.md`, judged against the inflation channels measured in "Does our critic inflate findings"?
- False-green shapes: eight silent-failure shapes (empty catch, default on error, `?.` skipping a fallible call, unread return code...) and verdict code must tell error from pass (`skill-audit/code_reviewer/SKILL.md:75-100`).
- Severity calibration: 🔴 needs a demonstrated failure path; "could not determine" is an unknown, not a finding; out-of-scope findings listed unscored (`skill-audit/system_auditor/SKILL.md:103-114`).
- Refute pass: default survives, a drop names one admissible reason with file:line, never-refutable classes, refuted list reported (`subagent/SUBAGENT_GUIDE.md:165-214`).
- Backward completeness: every MUST in the governing source maps to a spec line, code or a logged deferral (`skill-audit/system_auditor/SKILL.md:90`).

## Closed

Skipped 2026-11-05: no usable measurement, so no evidence either way (user 2026-11-05 "vậy chưa rõ thì mình bỏ qua").
