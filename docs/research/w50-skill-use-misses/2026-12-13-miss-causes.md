# W50 cue-skill misses: causes

LBF-295 part 2: find the cause of W50 cue-skill misses before calling them fixed or new.
Source: researcher report (opus, dispatch ctx_287ae24568de), re-derived by the totals below.
Tags: **observed** = read from data or code; **inferred** = reasoned from observed facts.

## Answer

- 209 of 227 W50 misses are real load misses: the agent ran a real cue command, the skill-nudge fired (1-11 times per agent), and the agent carried on without loading the skill (observed).
- 14 misses are a counting artifact: `weeklyUse` applies the current regex to commands run before that regex existed, so no nudge could fire (observed); 4 have no nudge on record and stay unexplained.
- No false-positive matches and no invisible loads were found (observed); 152 of the 227 misses are Orca lead sessions.

Part 1 of the item (A182 re-run on a fresh week) is not done.
pending: the W50 row is written only after the week ends.

## Per skill

Totals re-read from `weeklyUse` for W50 (fields `sessions`, `misses`) and reproduced by `per-miss-split.mjs` (run on 2026-12-13 with `now` 2026-12-14T12:00Z; the script's `weeklyUseCheck` prints both and they agree).
Misses = nudged-and-ignored + regex-timing artifact + no-nudge-unexplained.

| Skill | Sessions with match | Misses | Nudged and ignored | Regex-timing artifact | No nudge, unexplained |
|---|---|---|---|---|---|
| git-workflow-hygiene | 97 | 80 | 68 | 12 | 0 |
| check-readers-after-merge | 146 | 93 | 90 | 0 | 3 |
| probe-environment-safely | 27 | 24 | 23 | 0 | 1 |
| tick-backlog-todos-by-rereading | 46 | 30 | 28 | 2 | 0 |
| Total | 316 | 227 | 209 | 14 | 4 |

- The three split columns are printed by `per-miss-split.mjs` (the `split` table); its session and miss counts equal `weeklyUse` for all four skills (observed).
- Cause rule per miss: nudged = the agent's transcript (opencode: its tool-part output) holds at least one skill-nudge naming the skill; else regex-timing artifact = no command of that agent matched the `match-command` in force at its time (bank `git log` of the SKILL.md); else no nudge, unexplained (observed).
- Live drift: W50 is a closed week but the session files keep changing.
  git read 96 / 79 in the researcher's first run and 97 / 80 in the run above.
  check-readers-after-merge read 145 / 93 in the researcher's run and 146 / 93 in the run above; the extra session is a load, so its misses did not move.
  Total is 316 sessions in the run above (315 in the researcher's run); the misses are 227 in both.

## Agent kind

Misses / sessions with a match, for git, merge, env, tick.

| Agent kind | git | merge | env | tick |
|---|---|---|---|---|
| Orca lead | 42/44 | 77/118 | 14/14 | 19/27 |
| Interactive main | 18/19 | 2/2 | 4/5 | 4/6 |
| opencode | 12/26 | 12/24 | 2/4 | 6/11 |
| Orca implementer | 6/6 | 1/1 | 1/1 | 1/2 |
| Lead run directly (`/lead`) | 1/1 | 0/0 | 1/1 | 0/0 |
| Orca researcher | 0/0 | 0/0 | 1/1 | 0/0 |
| Claude subagent | 1/1 | 1/1 | 1/1 | 0/0 |
| Total | 80/97 | 93/146 | 24/27 | 30/46 |

- The three Claude subagent misses are all `luna-bank:implementer` (observed).
- Kind comes from the session's first user message: a dispatched-worker brief that names `implementer.md` or `researcher.md` is that kind, any other dispatched-worker brief is an Orca lead, a `/lead` command is a direct lead, everything else is an interactive main session (observed).
- The researcher's first run put 7 git, 2 merge, 0 env sessions under Orca implementer and 41/43, 76/116, 15/15 under Orca lead; two sessions differ under the rule above (b59806f7, 42201515), the other cells are equal (observed).

- Every Claude miss has `entrypoint=cli`: 0 headless misses (observed).

## Nudge behaviour

- `guards/global/skill-nudge/check.mjs:147-171` fires on every Bash command whose cue regex matches while the skill is not loaded; it has no once-per-session dedupe (observed).
- State is keyed by session id plus agent id (`check.mjs:92-96`), so a subagent is nudged separately from its parent (observed).
- The nudge reaches the model as `hook_additional_context` (session 29d121cb transcript, lines 415-419) (observed).
- Nudges per nudged Claude missing agent: 1 for 96, 2 for 46, 3 for 19, 4 for 9, 5 or more for 12; the most is 11 (observed).
- In 182 of 182 nudged Claude misses the next assistant turn neither mentions the nudge nor loads the skill (observed).
- The opencode DB holds the nudge text for 27 of its 32 misses, 1 to 9 times per agent (observed).
- The nudge works sometimes: all 41 W50 check-readers loads by a main session came after that session's first merge command (observed); loads after the first cue command: git 1, env 1, tick 3; loads before it: tick 8, git 2 (observed); that the nudge caused them is inferred.

## Ruled out

**False positives.**
- `commandText` strips quoted strings and heredocs (observed).
- Merge: 78 matches are real `git merge origin/main` in command position; 15 sit beyond the first 300 characters and were not checked (observed).
- git-workflow-hygiene: 38 item-worktree adds, 37 temporary detached/mktemp/tmp adds, 1 remove, 4 unchecked (observed); the temporary adds are real invocations but low relevance to the skill's item-worktree rules (inferred).
- env: all 22 visible matches are `env | grep` probes, 0 bare dumps (observed).

**Invisible loads.**
- A distinctive sentence of each SKILL.md body appears in 0 of 195 Claude miss main transcripts (observed).
- `loadedSkills` (`bin/feature/audit/skill-use.mjs:13-18`) counts Skill, Read and Bash loads.
  The guard's `loadedInEvent` (`guards/global/skill-nudge/check.mjs:69`) also accepts a Skill `input.id` (line 73) and a Read `input.path` (line 77), which `loadedSkills` does not read (observed).
  That does not change the Claude result, because Claude Skill calls carry `skill` and Claude Read calls carry `file_path`; opencode calls are mapped to those same keys by `toolUses` in `bin/source/opencode.mjs` (inferred).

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

The split by cause, the agent-kind table, the nudge counts and the reaction figures come from the committed per-miss script.
It reads transcripts, the opencode DB and the bank `git log` read-only and writes nothing.
Defaults are the W50 values: bank `/Users/than.an/bank`, `now` 2026-12-14T12:00Z, week 2026-W50.

```sh
cd /Users/than.an/workspace/luna-bank-framework
node docs/research/w50-skill-use-misses/per-miss-split.mjs \
  --bank /Users/than.an/bank \
  --now 2026-12-14T12:00Z \
  --week 2026-W50 \
  --json
```

Without `--json` it prints only the aggregate tables (`split`, `agentKind`, `nudgeCounts`, `claudeNudgedMissesIgnored`, `opencodeMissesWithNudge`, `loadsByMain`, `weeklyUseCheck`); with it, the per-miss JSON array follows.
