# Spec Undecided questions: suggested answers

Source: two independent thinkers (Opus = A, Sonnet = B), 2026-11-14, briefed with docs/goals.md and the Undecided text of each spec; drafter's recommendation not taken as default.
Owner has not answered yet.
Question text: the "Undecided" subsection of each spec's Open.

| # | Spec, question | A (Opus) | B (Sonnet) | Agree? |
|---|---|---|---|---|
| 1 | curate Q1 repeat failure | (b) split or skip unit, plus one retry at draft (E1); breaker infra-only | halve batch budget after timeout; breaker only after 2 failures at minimum size; no unit was oversize, timeouts at ~307 s vs 600 s config | no; needs probe of the ~307 s cap |
| 2 | curate Q2 batches per cycle | (b) capped at 4 batches | (a) one batch until Q1 fixed | no; depends on Q1 |
| 3 | curate Q3 declined source | (a) archive | (a) archive | yes |
| 4 | bank 1 INDEX over 119 | (b) project full, global collapsed | (b) | yes |
| 5 | bank 2 session ceiling | (b) whole load, warn | (b), re-baseline threshold first | yes; same decision as #14 |
| 6 | bank 3 over-budget procedure | (a) clean-rules, add "turn into check" | (a) same | yes |
| 7 | bank 4 agent offers curate | (a) never asks | (a) | yes |
| 8 | bank 5 global min projects | (a) no minimum | (a), keep "unsure goes to project" | yes |
| 9 | guards U1 dispatcher absence | (b) heartbeat per session | (b) | yes |
| 10 | guards U2 signal volume | (c) fold old files and prune by age | (a) keep | no; measured 53 files, 8.8 MB in 2 days (cmd find/du, 2026-11-14) |
| 11 | guards U3 mutation testing | (a) no until GD4 | (a) | yes |
| 12 | guards U4 check timeout | (a) code right, fix protocol/guard.md:37 | (a) | yes |
| 13 | adapters U1 opencode end | (c) location.shutdown after probe | (c) after probe | yes; probe first |
| 14 | adapters U2 inject ceiling | (b) | (b) | yes; merge with #5 |
| 15 | adapters U3 stub format | (a) README | (a) | yes |
| 16 | orchestrate U1 found plan review | reviewer for flat found plans with no review record | keep today | no; needs data on found-plan origin |
| 17 | orchestrate U3 missing report | adopt line in delegate-to-subagent "Using the report" | adopt | yes |
| 18 | orchestrate U4 patch-id | adopt, in orchestrate step 6 | adopt, in step 6 | yes (both differ from proposal's bank-skill placement) |
| 19 | orchestrate U5 cadence | 3, smoke to test 5 | 3 | yes |
| 20 | orchestrate U6 tiers | accept proposal | accept | yes |
