---
name: pick-model
description: "Choosing the model for a subagent call. Use before every Agent or subagent spawn to map the task to a band (S, M, L, XL) and read its Claude Code alias, opencode ref and 9router group."
---
Set `model` on every Agent call. Find the task row, then read the model for your harness.

| Band | Tasks | Claude Code (alias) | opencode (ref) | 9router group |
|---|---|---|---|---|
| S | search, read, summarise, logs (`Explore`); implement and test a well-defined task (`implementer`) | haiku | `glm-5p3-flash`, `claude-haiku-5-5`, `gpt-5.6-luna` | `role-fast` |
| M | complex or uncertain implement (`implementer`); proposal and plan (`writing-plans`); review (`reviewer`) of code and docs | sonnet | same pool as S | `role-standard` |
| L | design trade-offs; approach selection (`thinker`); plan review (`reviewer`); read-only bug diagnosis (`researcher`) | opus | `glm-5p3`, `gpt-5.6-terra` | `role-strong` |
| XL | design trade-offs nobody else can settle; only on explicit user request | opus | `claude-opus-5-5`, `gpt-5.6-sol` | `role-specialist` |

Effort: on Claude Code, pass `effort: medium` on the Agent call for plan or proposal writing (`writing-plans`) and its revise call, and for every review call (`reviewer`: plan, code, doc); omit `effort` on every other call. On opencode, give the same calls the `#medium` variant on a 9router ref (`9router/<group>#medium`; the four `role-*` groups accept `low|medium|high`); a ref with no `medium` variant (`jet-executor/glm-5p3*`: `low|high|max`) gets none. 9router itself has no effort field.

Harness: subagent tool taking `providerID/modelID` refs = opencode; Agent `model` field taking bare aliases = Claude Code.
opencode column: refs are `jet-planner/<model>` or `jet-executor/<model>`; prefix is budget-bound, not role-bound (`gpt-5.6-terra`, `claude-opus-5-5`, `gpt-5.6-sol` exist only under `jet-planner`, the rest under both). Default S/M = `glm-5p3-flash`, default L = `glm-5p3`. Verified 2026-10-27 (opencode models lookup).
Lumen-backed refs (jet-planner, jet-executor, jet-playground, `Lumen/*`) need an active Jira work context; prefer them for CDS-ticketed work (user policy). `gpt-5.6-luna`/`gpt-5.6-terra` also exist as `jet-helix/openai/*`: not Lumen-backed, do not use.
9router column: the combo to request when calling 9router directly, ordered `role-fast` < `role-standard` < `role-strong` < `role-specialist`; `role-lead` is not assigned to a band. A Claude Code run through the `claude-9r` wrapper (`~/.zshrc`) maps only `haiku` -> `role-fast`, `sonnet` -> `role-strong`, `opus` -> `role-specialist`, so M runs on `role-strong` and L on `role-specialist` there; `role-standard` and `role-lead` are reachable only through `/model`. A plain `claude` goes straight to Anthropic. Router-only ids (`ag/`, `xai/`, `mmg/`, `cc/`, `Lumen/`) are not in opencode's 9router provider: add them to `opencode.json` first.
9router combos, in fallback order (read from `~/.9router/db/data.sqlite` table `combos` on 2026-11-06): `role-fast` = `cc/claude-haiku-5-5`, `cx/gpt-6-luna[1m]`, `ag/gemini-3.8-flash-medium`; `role-standard` = `ag/gemini-4-argon-low`, `cx/gpt-6.1-terra`, `ag/gemini-3.8-flash-medium`; `role-strong` = `ag/claude-sonnet-5-5`, `ag/gemini-3.8-flash-high`, `cc/claude-sonnet-5-5`, `cx/gpt-6.1-terra`, `ag/gemini-4-argon-medium`; `role-specialist` = `cc/claude-opus-5-5`, `cx/gpt-6-sol[1m]`; `role-lead` = `cx/gpt-6.1-terra`, `cc/claude-sonnet-5-5`.
Agent names differ: Claude Code `Explore`/`general-purpose` = opencode `explore`/`general`; `reviewer`, `thinker`, `implementer`, `researcher` exist in both. opencode pins `explore` to `glm-5p3-flash`: set `model` explicitly to override.
Raise the band for a fix or retry call only when the failure names a capability gap (e.g. the call needed a cross-file design the lower band missed); a second red alone is not one.
A model not listed here is unclassified: pick a band when you first use it.
