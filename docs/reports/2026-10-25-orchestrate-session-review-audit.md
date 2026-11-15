# Orchestrate session review 2026-10-25

Source session: `~/.claude/projects/-Users-than-an-workspace-luna-bank-framework/2744e058-c7fd-4299-b0ea-1a5980df422e.jsonl` (Claude Code, main = Opus, `/orchestrate` with 3 backlog items).
Skill: `agent-skills/orchestrate/SKILL.md` (symlinked as `~/.claude/skills/orchestrate`).

## Run
- Input: 3 items: `check-drop-oc-warn-print-context-and-index-size-per-scope` (C), `drop-paths-rules-and-all-related-code-check-rejects-paths` (A), `protocol-own-hook-print-protocol-from-its-own-sessionstart-c` (B).
- All three touch `bin/context.mjs`, `bin/bank.mjs`, `bin/check.mjs`, `adapters/opencode/bank.js`, `docs/map.md`, spec docs.
- Main put all three on one branch/worktree `check-size-info-1025` (C's existing worktree held a stopped agent's uncommitted edits), sequential C, A, B; one PR (user confirmed "1PR vì đã làm trên 1 worktree").
- Commits: b1a3f70 (C), 3f8e959 + 2bf5cdb (A), 78a246e + 7e22ec1 (B), a705c12 (review docs fixes).
- About 27 Agent calls: haiku for docs/simple edits and Explore, sonnet for A2/A3a/B1/B3 code and the two code-review axes.
- Calls inside one worktree ran in parallel batches of up to 4 when their file lists were disjoint.
- Verify: tests + `bank check` + `eval --dry` after each batch, not after each call.
- Review: `code-review` skill (Standards + Spec, sonnet), no blocking finding; docs findings fixed in a705c12; code findings (plainRules alias, duplicated OUT_MAX/OUT_WARN block in check.mjs, dead `dd.md` fixture) pending.
- Eval live sonnet x3: 85/90, mean 94.4% sd 1.9%; curate-1 0/3 ("y/n after stage: false"), flaky temporal-2, layer-1 (`eval/results/2026-10-25-1024-sonnet-x3.json`).
  Baseline `eval/README.md:23` 88/90, 97.8%; curate-1 is newer than that baseline, so whether 0/3 is a regression needs a control run on origin/main.

## Wasted calls (about 5 of 27)
- A1 ran twice: haiku returned "Should I continue with the task as briefed?" instead of executing. Adding "Execute fully now; do not ask for confirmation." to every later brief stopped it.
- Curate-skill call blocked: its brief stated "`bank check` errors on `paths:`" as done while the A4 call that adds it had not run. The agent was right to stop; main ordered the calls wrong.
- docs/overview took 4 calls: the step-2 Explore did not grep `docs/overview/`; main then briefed the HTML pages without their `docs/overview/specs/*.json` sources, so JSON needed extra calls.
- D1/D2 docs agents reported "code still has paths" as stale: they read files mid-edit by parallel agents in the same worktree.

## Deviations from the skill or rules
1. Skill step 2 assumes one backlog item; 3 items sharing files were merged into one branch. No rule covers multi-item input.
2. Skill step 2 "state the split in ≤5 lines before launching": skipped (main error, not a skill gap).
3. Skill step 3 "calls within a task run sequentially": main ran disjoint-file calls in parallel in one worktree. Faster; caused the D1/D2 false stale reports.
4. Skill step 4 "verify after every implement call, before the next": verified per batch; commit 3f8e959 was made with 2 known failing tests (fixed in the next commit).
5. Rule `subagent-task-size` "≤2 non-test files": docs calls edited 4-5 files.
6. CLAUDE.md "main delegates reading": main read about 60 lines of `bin/check.mjs` / `bin/context.mjs` and the leftover diff itself.
7. Protocol says write the session log right after a bank-state change (claims, rule edit `rules/da-etl-catalogue-discovery/domain-readme-brevity.md`); skill step 8 says log at the end. Log not written until the end.

## Brief template issues
- The pre-edit block ("Before editing, list ...") was ignored by 4 haiku agents, which reported "edited before writing the list". For docs-only calls it adds nothing.
- Briefs must not state as done a fact that a later call creates.
- A brief for an archify HTML page must include its `docs/overview/specs/*.json` source.
