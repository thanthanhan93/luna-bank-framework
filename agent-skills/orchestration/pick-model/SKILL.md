---
name: pick-model
description: "Choosing the model and effort for a subagent call. Use before every Agent or subagent spawn to map the task to a band (S, M, L, XL) and an effort, then read the model for the current mode (personal or work)."
---
Set `model` and effort on every Agent call. Steps:
1. Read the mode: the user's statement (`personal` or `work`) wins; else on Claude Code, `ANTHROPIC_BASE_URL` = `http://127.0.0.1:20128` (9router) means `personal`; any other case: ask once before the first spawn.
2. Find the task row: it gives the band and the effort.
3. Read the band's model in the mode's table.
4. Apply the effort for your harness.

Harness: subagent tool taking `providerID/modelID` refs = opencode; Agent `model` field taking bare aliases = Claude Code.

## Tasks

| Task                                                                    | Band | Effort |
| ----------------------------------------------------------------------- | ---- | ------ |
| search, read, summarise, logs (`Explore`)                               | S    | low    |
| audit or count over sessions, logs or data (`researcher`, `Explore`)    | M    | medium |
| implement and test a well-defined task (`implementer`)                  | S    | medium |
| complex or uncertain implement (`implementer`)                          | M    | medium |
| proposal or plan writing and its revise call (`writing-plans`)          | M    | medium |
| review of code and docs (`reviewer`)                                    | M    | medium |
| final review round before merge (`reviewer`)                            | L    | medium |
| plan review (`reviewer`)                                                | L    | medium |
| design trade-offs, approach selection (`thinker`)                       | L    | high   |
| read-only bug diagnosis, bounded (`researcher`)                         | L    | medium |
| bug diagnosis that must reproduce or instrument (`researcher`)          | L    | medium |
| design trade-offs nobody else can settle; only on explicit user request | XL   | high   |

- Pick the row by the task, not the agent type: a `researcher` reading logs is not a bug diagnosis.
- `pstack:poteto-agent`, `general-purpose`, ``pstack:comment-sicko` map by what they do (implement, research, review);
- Effort follows the task, not the band: never raise it for volume-heavy work (many reads, browser driving), where tokens go to context, not reasoning.
- Source per row: plan, proposal, revise and review rows are the user's order; the two diagnosis rows are `syzon-system/extracted/rules/Model_Selection_Policy.md:65-66` (opus at medium: A/B in `docs/wayfinder/syzon-standards/03-bug-diagnosis-on-opus.md`); every other row is our own choice, unmeasured.
- Raise the band or effort for a fix or retry call only when the failure names a capability gap (e.g. the call needed a cross-file design the lower band missed); a second red alone is not one.
- A task or model not listed here is unclassified: pick a band and effort when you first use it.

## Personal mode: every model goes through 9router

| Band | Claude Code `model` (runs on) | opencode `--model` |
|---|---|---|
| S | `haiku` (`role-fast`) | `9router/role-fast` |
| M | `sonnet` (`role-strong`) | `9router/role-standard` |
| L | `opus` (`role-specialist`) | `9router/role-strong` |
| XL | `opus` (`role-specialist`) | `9router/role-specialist` |

- Groups, weakest to strongest: `role-fast` < `role-standard` < `role-strong` < `role-specialist`. `role-lead` coordinates sessions at `role-standard` level: it is the main session's model, never a subagent band.
- On Claude Code, `role-standard` and `role-lead` are reachable only through `/model`: no alias maps to them.
- Combo members: table `combos` in `~/.9router/db/data.sqlite`.
- Effort, Claude Code: the Agent call's `effort`.
- Effort, opencode: append `#<effort>` to the ref (`9router/role-strong#medium`); a group accepts `low|medium|high`, so `xhigh` becomes `#high`.
- Router-only ids (`ag/`, `xai/`, `mmg/`, `cc/`, `Lumen/`) are not in opencode's 9router provider: add them to `opencode.json` first.

## Work mode: Lumen only

| Band | Claude Code `model` | opencode `--model` |
|---|---|---|
| S | `haiku` | `glm-5p3-flash`, `claude-haiku-5-5` or `gpt-5.6-luna` |
| M | `sonnet` | same pool as S |
| L | `opus` | `glm-5p3`, `gpt-5.6-terra` |
| XL | `opus` | `claude-opus-5-5`, `gpt-5.6-sol` |

- Prefix every opencode model with `jet-planner/` or `jet-executor/`; the prefix is budget-bound, not role-bound (`gpt-5.6-terra`, `claude-opus-5-5`, `gpt-5.6-sol` exist only under `jet-planner`, the rest under both). Defaults: S and M `glm-5p3-flash`, L `glm-5p3`. Verified 2026-10-27 (opencode models lookup).
- Lumen refs (`jet-planner`, `jet-executor`, `jet-playground`, `Lumen/*`) need an active Jira work context. `gpt-5.6-luna` and `gpt-5.6-terra` also exist as `jet-helix/openai/*`: not Lumen-backed, do not use.
- Effort, Claude Code: the Agent call's `effort`.
- Effort, opencode: append `#<effort>` only when the ref lists it; `glm-5p3*` under both prefixes list `low|high|max`, so `medium` gets none; `jet-planner/claude-*` are untested: give none.

## Agent names
Claude Code `Explore`/`general-purpose` = opencode `explore`/`general`; `reviewer`, `thinker`, `implementer`, `researcher` exist in both. opencode pins `explore` to `glm-5p3-flash`: set `model` explicitly to override.
