---
label: wayfinder:research
status: resolved
priority: 2
assignee: main
blocked-by: []
---
# Our incidents matching Syzon's

## Question

Two Syzon candidates rest on incidents, not measurements.
Do we have the same incidents?
(a) Files or work lost to a whole-tree git command (`git checkout .`, `git checkout -- .`, `git restore .`, bare `git stash` / `stash pop`, `git reset --hard`, `git clean`) in any session, main or subagent (Syzon `rules/Command_Safety_Rules.md:80-121`).
(b) A bug that needed three or more fix attempts, or a fix that targeted a wrong hypothesis repeatedly, before the root cause was found (Syzon `rules/Core_Instincts.md:26`, `subagent/rederive-max.md`).
Sources: bank logs `Failures:` and `Lessons:` across projects, transcripts under `~/.claude/projects/`.
Done when each part lists every incident found with its source, or states none found with the search run.

## Resolution

Researcher agent 2026-11-05 (sonnet, 13 tool calls); main re-read the two bank log citations.

(a) Whole-tree git commands: no work lost in 3,842 transcripts and the bank logs.
16 command hits: `git reset --hard` was denied by the sandbox or a hook (sessions `c07d8d6d`, `ad0c1b24`); one `git stash pop` conflicted and was resolved (`ba95321b`, subagent `a1d60837`); `git checkout .` / `restore .` reverted a test fixture on purpose (`cfd0ec45`).
The agent said global CLAUDE.md bans bare `git stash`: wrong, the ban is the harness worktree note, not a file of ours (`grep -n stash ~/.claude/CLAUDE.md` → no match).
Verdict for "Whole-tree git commands": no matching incident; by the map's evidence bar it is an unmeasured hypothesis.

(b) Repeated fixes on a wrong hypothesis: three incidents, all subagents looping, none a bug that survived three deployed fixes.
- Regex fix agent: 197 calls, ~17M tokens, brief gave the wrong root cause (`bank log/2026-10-24-0747-memory-layers-eval-pr.md:21`); lesson at `:34` "verify the root cause yourself before briefing a fix".
- B2 test fix agent: ~30 min, 40+ reads of one file, never ran tests (`bank log/2026-10-24-1020-curate-split-merge.md:19`); lesson at `:26`.
- yenpham store agent `ad0c1b24`: 169 calls, 9 failed vitest runs, same two files re-read (transcript, not re-checked by main).
These match the tool-call cap guard (round 1) and the brief lesson more than a fresh-context re-derive: the loop was inside one agent, not across fixes the user saw fail.
Verdict for "Fresh-context re-derive": no incident of Syzon's shape (a fix shipped, user says still broken, repeat); the looping incidents are already routed to `feat-tool-call-cap-guard`.
