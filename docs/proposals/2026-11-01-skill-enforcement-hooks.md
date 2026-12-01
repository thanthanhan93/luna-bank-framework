# Proposal: hooks that make bank skills load when auto-trigger fails

- **Status:** draft 2026-11-01; findings only, no decision taken. Hook design is deferred by the user ("phần hook tính sau").
- **Date:** 2026-11-01
- **Backlog:** `bank-skills-rarely-auto-trigger-eval-haiku-vs-sonnet-rewrite` (worktree `skill-desc-eval-1101`)
- **Scope:** skills only; a hook is a mechanism that forces a skill to act, not a replacement for the skill.

## Problem

A bank skill helps only if the agent loads it before the action it governs.
The `Skill` tool is a tool call the model chooses, so a skill the model never chooses has no effect.
Two skills with a recorded purpose never loaded in any eval run.

## Evidence

Eval: 12 scenarios (7 positive, 1 control, 3 negative) run with `claude -p`, an empty config, no hooks, `--max-turns 6`.
Script: `~/bank/docs/luna-bank-framework/reports/2026-11-01-skill-trigger-eval-report.mjs.txt`.

| Skill | haiku | sonnet |
|---|---|---|
| `agent-supervision` | silent | 4/4 |
| `compressing-prompt-files` | silent | 4/4 |
| `implementer-brief` | fired | 4/4 |
| `review-by-probing` | silent | 1/2, 2/2, 4/4 over three runs |
| `design-from-purpose` | silent | 1/2, 1/2, 0/4 over three runs |
| `editing-agent-files` | silent | 0/8 |
| `guard-test-first` | silent | 0/8 |

- **Model effect:** haiku fired the wanted skill in 2 of 18 positive runs, sonnet in 11 of 18.
- **Description effect:** `editing-agent-files` and `guard-test-first` stayed at 0/8 across three description styles (original, situation-style "Asked to ...", imperative "Load BEFORE ..."). Wording is not the lever for these two.
- **False positives:** 0 of 12 negative runs on sonnet, 0 of 6 on haiku.
- **Noise:** the control skill `pr` fired 1/2 then 0/2, so a 1/2 result is not a finding.
- **What the model did instead:** on `editing-agent-files` it ran `Read` then `Edit`; on `guard-test-first` it wrote the test and ran it on the already fixed code, skipping the red-first check the skill requires.
- **Not measured:** whether loading the skill changes the model's behaviour. The eval counts skill calls only.

## What kind of skill does not trigger

- **Fires:** the prompt asks how to do something or to draft an artifact, and the skill holds project-specific conventions or an uncommon technique the model lacks (`agent-supervision`, `compressing-prompt-files`, `implementer-brief`, `review-by-probing`).
- **Silent:** the task is familiar and one step ("add a bullet", "write the regression test"), and the skill is a discipline laid over it (a check the model believes it already does).
- **Silent, low harm:** the skill states a widely known principle and the model answers correctly without it (`design-from-purpose`).
- **Status:** a hypothesis drawn from seven skills, not tested on other skills.
- **Not the cause:** "editing files forces the agent to plan" is refuted; `design-from-purpose` edits no file and stays silent, `review-by-probing` loads before any file is read.
- **Not duplicated elsewhere:** `review-by-probing` and `design-from-purpose` have no counterpart in the bank rules, `rules/CODING_STANDARDS.md`, `rules/DESIGN_STANDARDS.md` or `CLAUDE.md` (keyword grep).

## Which skills a hook can reach

| Skill | Observable signal | Hook fit |
|---|---|---|
| `implementer-brief` | `PreToolUse` on `Agent`, `subagent_type: implementer` | yes, but already 4/4 |
| `agent-supervision` | `PreToolUse` on `Agent` | yes, but already 4/4 |
| `editing-agent-files` | `Edit` or `Write` on `SKILL.md`, `agents/*.md`, `CLAUDE.md`, `protocol/`, glossary | yes, needed |
| `guard-test-first` | `Write` or `Edit` on `*.test.*` | partial: also matches tests for new features |
| `compressing-prompt-files` | `Skill` call of `caveman-compress` | partial: misses manual compression |
| `review-by-probing` | none, the signal is an intent | no |
| `design-from-purpose` | none, the signal is an intent | no |

A hook is a partial fix; skills with no tool-call signal stay description-dependent.

## Mechanisms and their timing

| Mechanism | Runs | Before the first action? | Can the model skip it? |
|---|---|---|---|
| Always-loaded rule (`SessionStart`) | session start | already in context | no, but costs context every turn |
| `UserPromptSubmit` regex on the prompt | before the model acts | yes | matches wording only: misses and false matches |
| `PreToolUse` + `additionalContext` | after the model picks a tool | no: arrives with the tool result | yes, it is a reminder |
| `PreToolUse` + `permissionDecision: deny` | after the model picks a tool | yes, the tool is blocked | no |
| `Stop` check, `exit 2` | after the model finishes | no, it checks the result | no, but rework follows |

- **Observed in this repo:** the `git-guard` reminder on `git worktree add` reached the session with the command output, after the command had run.
- **Reminder limit:** a reminder that names a skill still relies on the model calling `Skill`, the step it skips; injecting the skill body instead removes that dependency.
- **Reminder fatigue:** a reminder that fires every time is learned as noise (Syzon `Template_Nudge.ps1:15`); once per session is the usual bound.
- **Existing building blocks:** `git-guard` (`PreToolUse`), `turnNudge()` and `contextGuard()` (`UserPromptSubmit`, per-session counter and marker files), documented in `docs/map.md`.
- **Constraint from an accepted decision:** `docs/proposals/2026-10-25-drop-paths-rules.md` removed path-scoped rules because the mirror code outweighed the rule. A path-matching hook reuses `PreToolUse` and needs no mirror, but it is still path-triggered.

## What Syzon does

Source: `syzon-system/report/` (paths abbreviated: `K` = `src/hooks-kit/claude-hooks-kit`, `A` = `src/amrik-rules/Amrik_rules_2026-10-31`).

- **Same split as here:** always-loaded rules, auto-registered skills by description, and prose triggers ("before editing code read `Coding_Standards.md`", `A/CLAUDE.md:39,54,89-91`) with no hook behind them (`A/CLAUDE.md:46`).
- **Principle:** a rule that must hold whatever the model does belongs in a hook, because `CLAUDE.md` is only a message (`K/QUY_TAC_TAO_HOOK.md:9`); a prose-only language rule drifted from 7/20 to 24/32 violating files until it became a blocking hook (`:10`).
- **Deny vs nudge:** deny only for irreversible damage, nudge when judgment is needed (`:12,18`). A nudge returns `additionalContext` only; returning `permissionDecision: allow` skips the permission prompt (Claude Code 2.1.145, `:19-23`).
- **Techniques beyond keyword inject, nudge and deny:** a per-turn counter nudging at the 5th and 9th `Read`/`Grep` (`Hook_ReadCountNudge.ps1`); a `Stop` chain whose blocking steps `exit 2` (`stop-chain.ps1:93-109`); `Stop` findings written to a file and replayed on the next `UserPromptSubmit`, once each, because `Stop` output does not reach the model (`Hook_StopReport.ps1:12-16,63`); a snapshot before `Write`/`Edit` as recovery (`Hook_SnapshotBeforeWrite.ps1`); a co-change guard that blocks stopping while a companion file is stale; hook tests plus mutation tests (`Run-Tests.ps1`, `Mutation-Test.ps1`).
- **Not found in Syzon:** a compliance rate for any `additionalContext` nudge, a hook on the `Skill` tool, a path-based trigger, and a measurement of skills skipped as trivial. Its own notes admit the prose triggers are unverified (`project_doctrine_repricing_verification.md:43`).

## Telemetry

- **Syzon practice:** every hook logs every run, including runs that matched nothing (`K/QUY_TAC_TAO_HOOK.md:51`), one tab-separated row of time, `session_id` and caller fields to `%TEMP%\claude_hook_<name>.log`, trimmed at 2 MB (`K/hooks/lib/Lib_HookIO.ps1:53-87`). `InstructionsLoaded` logs `file_path`, `load_reason` and size (`Hook_Telemetry.ps1:26-43`).
- **Gap in Syzon:** no log of which skill loaded, and no check of expected against actual loads.
- **Need here:** record which skills load (a `PostToolUse` hook matching `Skill`), which instruction files load, and each hook run with its match result, so "hook did not run" differs from "nothing matched".
- **Silent failures Syzon met:** a missing `"shell"` field means hooks never run and nothing reports it; relative hook paths die when the working directory drifts (fix: `$CLAUDE_PROJECT_DIR`); `SubagentStop` did not fire on 14 of 14 cap kills. The check is a real `claude -p ... --setting-sources project` run, then reading the log.

## Findings that change nothing yet

- **Matching:** keyword matching on the prompt sees only characters. Wording that omits the keyword ("fix that file", "cover the crash") is missed; wording that contains it without the intent ("explain SKILL.md") matches falsely. Path matching on a tool call is more exact but arrives after the model chose the tool.
- **Unmeasured:** whether a load changes behaviour, whether sonnet obeys a reminder, and the false-match rate of a `*.test.*` path hook.

## Open questions (no decision taken)

- Whether a reminder, an injected skill body, a deny-once, or a `Stop` check is the right force for `editing-agent-files` and `guard-test-first`.
- Whether a rule or a hook carries a discipline skill that the model skips (a rule needs a `source:` witness and spends context every turn).
- The experiment that decides these: run `eaf` and `gtf` on sonnet in four arms (nothing, skill text in `CLAUDE.md`, skill text appended to the prompt, a real hook in `cfg/settings.json`) and read the tool calls.

## Rejected

- Rewriting descriptions as the fix for `editing-agent-files` and `guard-test-first`: three styles gave 0/8 each; the original descriptions are restored in the bank.
- Changing `protocol/protocol.md:41` (route of a "known moment"): considered, dropped by the user as unnecessary.
