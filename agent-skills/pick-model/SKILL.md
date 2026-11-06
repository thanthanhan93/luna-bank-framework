---
name: pick-model
description: "Choosing the model for a subagent call. Use before every Agent or subagent spawn to map the task to a band (S, M, L, XL) and read its Claude Code alias, opencode ref and 9router group."
---
Set `model` on every Agent call. Find the task row, then read the model for your harness.

| Band | Tasks | Claude Code (alias) | opencode (ref) | 9router group |
|---|---|---|---|---|
| S | search, read, summarise, logs (`Explore`); implement and test a well-defined task (`implementer`) | haiku | `glm-5p3-flash`, `claude-haiku-5-5`, `gpt-5.6-luna` | tier-3 |
| M | complex or uncertain implement (`implementer`); proposal and plan (`writing-plans`); review (`reviewer`) of code and docs | sonnet | same pool as S | tier-2 |
| L | design trade-offs; approach selection (`thinker`); plan review (`reviewer`); read-only bug diagnosis (`researcher`) | opus | `glm-5p3`, `gpt-5.6-terra` | tier-1 |
| XL | design trade-offs nobody else can settle; only on explicit user request | opus | `claude-opus-5-5`, `gpt-5.6-sol` | tier-1 |

Harness: subagent tool taking `providerID/modelID` refs = opencode; Agent `model` field taking bare aliases = Claude Code.
Non-default model (alternates, 9router limits, Lumen, agent-name mapping): read `references/models.md`.
opencode column: refs are `jet-planner/<model>` or `jet-executor/<model>`; prefix is budget-bound, not role-bound (`gpt-5.6-terra`, `claude-opus-5-5`, `gpt-5.6-sol` exist only under `jet-planner`, the rest under both). Default S/M = `glm-5p3-flash`, default L = `glm-5p3`. These refs are Lumen-backed: need an active Lumen work context (`gpt-5.6-luna`/`gpt-5.6-terra` also exist as `jet-helix/openai/*` - not Lumen-backed, do not use).
9router column: the group a Claude Code run through the `claude-9r` wrapper reaches (haiku, sonnet, opus); a plain `claude` goes straight to Anthropic.
