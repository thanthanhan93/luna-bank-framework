# Proposal: group framework skills into two folders, one owner per orchestration topic

- Date: 2026-11-07
- Status: accepted by the user 2026-11-07; spec edits pending
- Items: chore-group-framework-skills-into-folders (PR 1), chore-orchestration-skills-one-owner (PR 2)

## Problem

`agent-skills/` holds 15 skills side by side, and two more framework-coupled skills (`implementer-brief`, `delegate-to-subagent`) live in the bank at `skills/global/`.
The orchestration flow spreads one topic over several files: brief content sits in `orchestrate/SKILL.md:44-46` and in bank `implementer-brief`; the model band sits in `pick-model`, `orchestrate:42` and `delegate-to-subagent:10`; "judge by your own test run" sits in `orchestrate:48` and `delegate-to-subagent:29`; reply batching sits in `orchestrate:24` and `delegate-to-subagent:24`.
A new lesson (Syzon carry row B2: a fix brief carries prior attempts; raise the band only for a named capability gap) had no single place to go.
Curate never edits a framework skill (`agent-skills/curate/agents/curate-drafter.md:37`): it writes a new learned skill beside it, and no step folds that skill back, which is how `implementer-brief` came to sit in the bank beside `orchestrate`.

## Options

| Option | What it does | Gain | Cost/risk |
|---|---|---|---|
| Name groups in `docs/map.md` only | No file moves | No code change | Folder stays flat |
| **Two group folders (chosen)** | `orchestration/`, `user-invoked/`; setup links leaf skills | Group visible on disk | Setup edit, paths in 22 files |
| Group orchestration only | One folder, rest flat | Fewer path edits | Half done, redone later |

## Decision

PR 1 (move only, no content change):
- `agent-skills/orchestration/`: `orchestrate`, `auto-mode`, `writing-plans`, `pick-model`, `pr`.
- `agent-skills/user-invoked/`: `handoff`, `log`, `curate`, `overview`, `clean-rules`, `changelog`, `map`, `warm-up`, `define-concept`, `session-analysis`.
- `bank setup` links each leaf skill (a dir holding `SKILL.md`, found by `skillDirs` in `bin/entity/skill.mjs`) into the skills dir, so the skills dir stays flat and skill names and slash commands do not change.
- `bank setup` replaces a dangling link that points into `agent-skills/`; other conflicts still report `conflict`.
- Every path to a moved skill is updated: `setup.mjs` (opencode commands, curate agents dir), `skillsWarnings` framework names (`skill.mjs:78` reads top-level dirs only), tests, `docs/map.md`, README, `docs/spec/memory/` (README, adapters, curator).
- pi `resources_discover` keeps `agent-skills/` as its skill path; checked by a live probe that pi still lists the nested skills.
- `agents/` and `agent-skills/curate/agents/` stay where they are: Claude Code reaches `agents/` only through the plugin cache.

PR 2:
- Move bank `skills/global/implementer-brief` and `skills/global/delegate-to-subagent` into `agent-skills/orchestration/`, keeping their names, and remove the bank copies.
- One owner per topic across the 4 skills: brief content in `implementer-brief` (orchestrate step 3 calls `Skill({ skill: 'implementer-brief' })`); model band in `pick-model`; self-run checks and reply batching in `delegate-to-subagent`; `orchestrate` keeps only what is its own (plan task paste, `Ruling:` lines, `<base>` diff check, red-first test, worktrees, review, PR) and points to the others.
- `clean-rules` gains one line: a learned skill whose moment sits inside a framework skill's flow is reported as a fold candidate, folded by a PR into that framework skill, then its bank copy removed.
- Commit `2a30aff` moved framework-independent skills to the bank; `implementer-brief` and `delegate-to-subagent` return because they brief and use the framework's own agents.

## Answers to open questions

- Split into two PRs: yes; PR 1 is a pure move reviewed for paths and setup, PR 2 changes content.
- `changelog`, `map`, `warm-up` go to `user-invoked/`: they run only when the user asks.
- Other learned skills: none touched in this round (user 2026-11-07 "lượt này ko đụng thêm learn skills nào ngoài 4 skills").

## Dissent

The agent recommended also folding `agent-reported-metrics` into `delegate-to-subagent` and `ready-to-merge-claim` into `pr` in PR 2.
The user declined; risk: both keep sitting beside their framework flow and fire only on their own trigger, until a `clean-rules` run flags them.
