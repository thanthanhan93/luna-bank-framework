# Pilot: old vs new plan skills on the skills-layer proposal

User order 2026-11-07: "tôi muốn 1 pilot test level 1 level 2 và reviewer plan 1 vs 2 giữa version cũ và mới. Bạn tự tạo test case", then "Quan trọng là chất lượng plan nữa nhá".

## Setup

- Test case: proposal `docs/proposals/2026-10-30-skills-layer.md` at commit `7df951c` (120 lines; the real flat plan had 20 tasks).
- Source worktree: `.worktrees/pilot-src-1107` (detached at `7df951c`).
- Old skill: `.worktrees/pilot-old-skill-1107` (detached at main `60299b0`).
- New skill: `.worktrees/plan-review-smoke-1107` (PR 307 head `092faa9`).
- Planners sonnet medium; level-1 reviewer opus medium; level-2 reviewer sonnet medium.
- Briefs: `/tmp/pilot/l1-{old,new}.txt` and `/tmp/pilot/r1-{old,new}.txt`; the two arms differ only in the skill path and output path.
- Ground truth for the quality judge: PR 192 (merge `95f583c`, 54 files) and its review-fix commit `2ed288f` (isUrlSource placement, skills index overflow line, scoped collision check, stale refs).

## Results so far

Level-1 planner:

| | Old | New |
|-|-|-|
| Time | 4m04 | 2m57 |
| Tool calls | 19 | 10 |
| Slices / tasks | 7 / 31 | 7 / 29 |
| Returned questions | 2 | 2 |
| Slice-0 probes | 4 | 4 |

- Plans: `2026-11-07-pilot-skills-layer-l1-old/2026-11-07-pilot-skills-layer-l1-old-plan.md`, `2026-11-07-pilot-skills-layer-l1-new/2026-11-07-pilot-skills-layer-l1-new-plan.md`.
- Both returned proposal `:104` (project-skill index placement).
- Old also returned `setup` skeleton for an existing bank; new also returned pi `skillPaths` add vs replace and how pi learns the bank path.

Level-1 reviewer, old arm (opus medium, 5 calls, 3m09): CHANGES, 7 blocking.
- False line: returned Q2 cites `bin/setup.mjs:36-43`, skeleton is `:28-34`, and the question belongs to slice 1.
- False line: returned Q1 is slice-3-only work; proposal `:104` hands it to the implementer brief on purpose.
- Stable: code line numbers in P3, P4, slice 5, Returned.
- Design choice: P4 is not a probe (code already shows pi knows only `ROOT`).
- Cut: slices 5 and 6 total 7 tasks and meet neither cut condition.
- Checkable: slice 6 line about `$MEMORY_BANK/skills/global/` cannot be checked on the branch head.
- Blocked by: slice 6 "must pass the lint" edge has no seam row.

Level-1 reviewer, new arm (opus medium, 8 calls, 3m17): CHANGES, 5 blocking, one of them false.
- False finding: "estimates sum to 24, header says 29"; the plan's seven `Estimate:` lines are 4, 4, 5, 3, 5, 5, 3 = 29 (checked by grep): the reviewer dropped one 5.
- Blocked by: slices 5 and 6 read probe P1 (frontmatter keys may move to the body, proposal `:37`) with no edge to slice 0.
- Shared file: slices 3 and 4 both edit `adapters/opencode/bank.js` and `adapters/pi/bank.ts`, no edge.
- Seam: slice 6 consumes slice 5's skill lint with no seam row.
- Stable: doc line numbers (`docs/map.md:68`, protocol "line 11", README "line 18").
- Non-blocking: P4 undercounts merged rules; half of Q2 already answered by proposal `:23-27`; `listSkills` `fm` can be null; map-test rule overstates what the test pins.
- Q1 judged correctly returned (old-arm reviewer judged the same question slice-3-only work: the two reviewers disagree).

Level-1 comparison so far:
- Both arms keep line numbers in level 1 (Stable fails in both), so the "no code line numbers" rule did not take on either; the new arm cites doc lines, the old arm code lines too.
- Old arm: a cut meeting neither cut condition, a probe that is not a probe, an uncheckable line, a false file citation.
- New arm: missing edges (probe P1, shared adapter files), which is what the "Each slice ends with the suite green" and probe rules aim at but did not prevent.
- Both: a lint edge with no seam row.

Level-2 planners launched (user "Chạy tiếp các phần khác"): old arm slice 1 "Skills core" (all Rules) to `2026-11-07-pilot-skills-layer-l2-old-plan.md`; new arm slice 2 "Skill listing and `bank skills-sync`" (Rules filtered by `slices:`) to `2026-11-07-pilot-skills-layer-l2-new/2026-11-07-pilot-skills-layer-l2-new-plan.md`. The two slices differ in content (the arms cut differently), so compare per-plan quality, not line counts.
- Old-arm level-2 planner done: 10 calls, 63 s, 4 tasks; level-2 reviewer (sonnet medium, old `[high]` standard: "wrong thing, break a test or leave the slice's job unmet") launched.
- Old-arm level-2 reviewer (6 calls, 31 s): CHANGES, 1 high (Task 1 static import of `./skills.mjs` vs Task 2 dynamic import after setting `MEMORY_BANK`: `BANK` fixed at first import, `bin/paths.mjs:15`, so tmp-bank tests read the real bank), 2 med (Task 3 fixtures and `bank` undefined; `listSkills` description can be a non-string from `parse`), 2 low (Q2 not stated in the slice plan; irrelevant Global Constraints from all Rules passed through). Under the new standard the high is a slip the suite shows red (tests fail), not a silent one.
- New-arm level-2 planner done: 16 calls, 2m02, 6 tasks against a level-1 Estimate of 5 (it split `claudeSkillsDir` and the hook entry, flagged in its self-review for level 1); level-2 reviewer launched. Left: that reviewer, then the blind judge (Next step 3).
- New-arm level-2 reviewer (10 calls, 1m39, new standard): APPROVE, 0 high; 1 med (`bin/bank-cli.test.mjs:98-101` pins 14 commands and the usage string, Task 5 adds one: suite red, implementer fixes), 3 low (Task 3 never mkdirs the skills dir; `isOurs` realpaths `BANK/skills` but Task 4 compares raw readlink; parallel-run test can pass without a race).
- Blind judge (opus medium) launched on copies `/tmp/pilot/judge/{A,B}-level{1,2}.md`: A = new arm, B = old arm (key kept here only; file names and self-references stripped).
- Blind judge (11 calls, 1m44): A (new) better, narrowly. Deciding: A builds test pins (`docs/map.md` via `bin/map.test.mjs:50`, `sync-commit.test.mjs` SessionStart pin) into each slice while B (old) leaves map entries to slice 6, red from slice 2 to 6; A returns the pi bank-path design question (ground truth needed a `bankPath()` mirror across the process boundary) where B made it a grep probe. B closer to real shape at level 2 (`skillsDir(env, home)` vs real `skillsHome(env, home)`; output lines `created|ok|removed|conflict`), B had a protocol size rule the real build needed; A handles dangling links in one owner. Neither pre-empts any `2ed288f` review finding. Lean: A restates seam text in Consumes/Produces and carries em-dash/standards rules; B has task lists in level-1 Estimates and code line numbers that disagree with its own level 2.

## Verdict

New skill (PR 307) is cheaper (level 1: 2m57/10 calls vs 4m04/19; level-2 review APPROVE vs CHANGES under each arm's own standard) and narrowly better on direction, with no loss on executability. Single run per arm: a trend, not a measurement. Open gaps seen in both arms: line numbers still in level 1; missing edges for shared files and probe readers.
- New-arm level-2 planner (earlier note): its reviewer gets the new standard (step 5 of the PR 307 `planning.md`).

## Next

1. New-arm level-1 reviewer result.
2. Per arm: level-2 planner for the first slice with code (old: slice 1 "Skills core"; new: slice 2 "Skill listing and `bank skills-sync`"), old arm briefed with all Rules, new arm with the Rules whose `slices:` name it; then a level-2 reviewer per arm with its own `[high]` standard.
3. Blind quality judge (opus medium): plans labelled A and B, with the real diff `7df951c..95f583c` and `2ed288f`; three axes: right direction (level 1), executable by a sonnet or haiku implementer (level 2), lean.
4. Remove worktrees `pilot-src-1107` and `pilot-old-skill-1107` when the pilot ends.
