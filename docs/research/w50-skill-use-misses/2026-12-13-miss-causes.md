# W50 cue-skill misses: causes

LBF-295 part 2: find the cause of W50 cue-skill misses before calling them fixed or new.
Source: researcher report (opus, dispatch ctx_287ae24568de), re-derived by the totals below.
Tags: **observed** = read from data or code; **inferred** = reasoned from observed facts.

## Answer

- 209 of 227 W50 misses are real load misses: the agent ran a real cue command, the skill-nudge fired (1-12 times per agent), and the agent carried on without loading the skill (observed).
- 14 misses are a counting artifact: `weeklyUse` applies the current regex to commands run before that regex existed, so no nudge could fire (observed); 4 have no nudge on record and stay unexplained.
- No false-positive matches and no invisible loads were found (observed); 151 of the 227 misses are Orca lead sessions.

Part 1 of the item (A182 re-run on a fresh week) is not done.
pending: the W50 row is written only after the week ends.

## Per skill

Totals re-read from `weeklyUse` for W50 (fields `sessions`, `misses`).
Misses = nudged-and-ignored + regex-timing artifact + no-nudge-unexplained.

| Skill | Sessions with match | Misses | Nudged and ignored | Regex-timing artifact | No nudge, unexplained |
|---|---|---|---|---|---|
| git-workflow-hygiene | 97 | 80 | 68 | 12 | 0 |
| check-readers-after-merge | 145 | 93 | 90 | 0 | 3 |
| probe-environment-safely | 27 | 24 | 23 | 0 | 1 |
| tick-backlog-todos-by-rereading | 46 | 30 | 28 | 2 | 0 |
| Total | 315 | 227 | 209 | 14 | 4 |

- The three split columns are observed in the researcher's per-miss script (`/tmp/w50-scratch/hits.json`), which matched the `weeklyUse` totals exactly.
- Reproduced git now reads 97 sessions / 80 misses; the researcher's first run read 96 / 79, and one live session moved it (observed).

## Agent kind

Misses / sessions with a match, for git, merge, env, tick.

| Agent kind | git | merge | env | tick |
|---|---|---|---|---|
| Orca lead | 41/43 | 76/116 | 15/15 | 19/27 |
| Interactive main | 18/19 | 2/2 | 4/5 | 4/6 |
| opencode | 12/26 | 12/24 | 2/4 | 6/11 |
| Orca implementer | 7/7 | 2/2 | 0/0 | 1/2 |
| Claude subagent | 3 misses in all, every one `luna-bank:implementer` | | | |

- Every Claude miss has `entrypoint=cli`: 0 headless misses (observed).

## Nudge behaviour

- `guards/global/skill-nudge/check.mjs:147-171` fires on every Bash command whose cue regex matches while the skill is not loaded; it has no once-per-session dedupe (observed).
- State is keyed by session id plus agent id (`check.mjs:92-96`), so a subagent is nudged separately from its parent (observed).
- The nudge reaches the model as `hook_additional_context` (session 29d121cb transcript, lines 415-419) (observed).
- Nudges per missing agent: 1 for 97, 2 for 45, 3 for 19, 4 for 9, 5 or more for 12 (observed).
- In 181 of 181 nudged Claude misses the next assistant turn neither mentions the nudge nor loads the skill (observed).
- The opencode DB holds the nudge text for 27 of its 32 misses (observed).
- The nudge works sometimes: all 40 W50 check-readers loads by a main session came after that session's first merge command (observed); loads after the first cue command: git 1, env 1, tick 3; loads before it: tick 8, git 2 (observed); that the nudge caused them is inferred.

## Ruled out

**False positives.**
- `commandText` strips quoted strings and heredocs (observed).
- Merge: 78 matches are real `git merge origin/main` in command position; 15 sit beyond the first 300 characters and were not checked (observed).
- git-workflow-hygiene: 38 item-worktree adds, 37 temporary detached/mktemp/tmp adds, 1 remove, 4 unchecked (observed); the temporary adds are real invocations but low relevance to the skill's item-worktree rules (inferred).
- env: all 22 visible matches are `env | grep` probes, 0 bare dumps (observed).

**Invisible loads.**
- A distinctive sentence of each SKILL.md body appears in 0 of 195 Claude miss main transcripts (observed).
- `loadedSkills` counts the same Skill, Read and Bash forms as the guard's `loadedInEvent` (observed).

**Headless sessions.**
- Sessions under `/tmp` are dropped by `underTmp` at `bin/feature/audit/skill-use.mjs:55`, and every counted Claude miss has `entrypoint=cli` (observed).

**New skills created after the sessions.**
- No skill was created after the sessions it counts; all were created on or before 2026-12-07 (observed).

**Regex change mid-week (the source of the 14 artifacts).**
- Regexes changed mid-week (`cd ~/bank && git log -G'^match-command'`): git-workflow 'add|merge|bank setup' became 'remove' only on 12-08, then 'add|remove' on 12-12; env and tick narrowed on 12-12 (observed).
- For 12 git misses (8 Claude, 4 opencode) and 2 tick misses the regex in force at the time matched nothing (observed).

## What the agents did without loading

- env: 11 of 22 print only names or counts; 11 print values of a grep-filtered set, most with the prefix filter the skill forbids (inferred, heuristic).
- tick: 23 of 28 tick one line per call or loop with a re-read; 5 tick several lines without a re-read (inferred, heuristic).

## UNVERIFIED

- Why 4 Orca-lead misses (0ec92c42, 11038f24, 24987f62 env, 7044e12f) have no nudge record although the regex matched.
- Why leads ignore the nudge: they continue with no reasoning about it, and the transcripts show no cause.
- The 15 merge commands beyond the first 300 characters and the 4 unchecked git commands.

## Reproduce

```sh
cd /Users/than.an/workspace/luna-bank-framework
node -e "
import('./bin/feature/audit/skill-use.mjs').then(m => {
  const rows = m.weeklyUse({
    bank: '/Users/than.an/bank',
    now: Date.parse('2026-12-14T12:00Z'),
  });
  for (const r of rows) {
    if (r.week === '2026-W50') console.log(r.skill, r.sessions, r.misses);
  }
});
"
```

The split by cause needs the per-miss script that reimplements `sessionHits`; its output is `/tmp/w50-scratch/hits.json` (scratch, not committed).
