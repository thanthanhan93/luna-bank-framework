# Thinker scores per goal

- Date: 2026-11-08. Two `luna-bank:thinker` agents (sonnet, opus), same brief: the user's goal verbatim, the rubric, 22 candidate ideas; no recommendation given.
- Goals, 0-3 each: Q quality, A attention, L learning compounds, C cost (3 = lower), K knowable.
- Scores are each thinker's judgement from the files it read; nothing is measured.
- Option ids match `## Redesign` in `docs/proposals/2026-11-08-pstack-gap-import.md` (R1 = idea 1, ...).

| # | Option | sonnet Q/A/L/C/K | sonnet | opus Q/A/L/C/K | opus |
|-|-|-|-|-|-|
| R1 | Router + playbooks | 1/2/1/1/1 | 6 | 2/1/1/1/2 | 7 |
| R2 | Independent verifier, patch-id | 3/2/1/1/2 | 9 | 3/2/1/1/2 | 9 |
| R3 | PR lifecycle, Node watch-pr | 1/2/0/1/1 | 5 | 1/2/0/1/2 | 6 |
| R4 | Unattended-run contract | 2/3/1/1/3 | 10 | 2/3/1/1/3 | 10 |
| R5 | Lessons become checks | 2/2/3/2/2 | 11 | 2/2/3/2/3 | 12 |
| R6 | Per-repo verification skill | 2/1/2/1/2 | 8 | 2/1/2/1/1 | 7 |
| R7 | Arena for option choice | 2/1/0/0/1 | 4 | 2/2/0/0/2 | 6 |
| R8 | Three-valued verdict, gap not pass | 3/2/2/3/2 | 12 | 2/1/1/1/2 | 7 |
| R9 | Interrogate | 2/1/0/1/1 | 5 | 3/2/1/1/2 | 9 |
| R10 | Blinded eval gate | 2/1/3/1/3 | 10 | 2/1/2/0/3 | 8 |
| R11 | Never block on the human | 0/3/0/2/1 | 6 | 0/3/0/2/1 | 6 |
| R12 | State-machine property test | 1/0/1/2/2 | 6 | 1/0/1/1/2 | 5 |
| R13 | Prose constraint to enforcement or delete | 1/1/2/2/1 | 7 | 1/1/2/2/2 | 8 |
| R14 | Numbered style lint | 1/0/1/2/1 | 5 | 1/1/1/1/2 | 6 |
| R15 | Reflect in-session | 1/1/2/0/1 | 5 | 1/1/2/0/1 | 5 |
| R16 | Verify inherited claims on pickup | 2/1/1/2/1 | 7 | 2/2/1/1/1 | 7 |
| R17 | Principles index | 1/1/2/2/1 | 7 | 1/0/2/1/1 | 5 |
| R18 | Fail-closed external writes | 1/1/0/2/1 | 5 | 1/1/0/0/1 | 3 |
| R19 | Help router | 0/1/0/2/0 | 3 | 0/1/0/1/0 | 2 |
| R20 | Hillclimb a Luna metric | 2/2/2/2/3 | 11 | 2/1/2/1/3 | 9 |
| R21 | Build the lever | 1/2/2/2/2 | 9 | 1/1/2/2/2 | 8 |
| R22 | Crash-and-rerun test | 2/1/1/2/2 | 8 | 2/1/1/1/3 | 8 |

Top picks: sonnet ranks R8, R5, R20, R4, R10, R2, R21, R6 and combines them into one "evidence spine" around the three-valued verdict.
opus ranks R5, R4, R2, R9, R20, R10, R7, R1 and combines them into three tracks: lessons become checks, verified ship, measured loops.
Thinker counts that main re-checked and corrected: curate-roles cases are 13 (`eval/curate-roles/cases.mjs`), not 15 (one figure in the first draft of the proposal).
