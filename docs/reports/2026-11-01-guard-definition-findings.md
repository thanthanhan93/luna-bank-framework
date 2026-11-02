# Guard definition: findings

Status: findings, definition draft; not decided.
Date: 2026-11-01.
Backlog: `define-guard-hooks-that-enforce-rule-or-skill-instructions`.

## Goal

Some rules and skill instructions keep failing while their text is in the prompt.
The user wants those enforced by a hook instead of by text, and wants the concept defined first, like rule, skill and knowledge: general, invariant, no ambiguity, no overlap with the other layers, and a precise test for when one is needed.
Guards are never created up front: the user distils one from a rule or skill after observing repeated failure.

## What exists today

`hooks/hooks.json` registers 12 commands on 6 Claude Code events; adapters port them to opencode (`adapters/opencode/bank.js`) and pi (`adapters/pi/bank.ts`).

| Event | Commands |
|---|---|
| `SessionStart` | `context glossary`, `context protocol`, `context index`, `context rules`, `context skills`, `skills-sync` |
| `SessionEnd` | `log-stub`, `sync --bg` |
| `PreCompact` | `log-stub`, `context-guard` |
| `UserPromptSubmit` | `context-guard` |
| `Stop` | `context-guard` |
| `PreToolUse` (Bash) | `git-guard` |

Only `git-guard` enforces an instruction: "Never work on main" from the repo CLAUDE.md, plus no push to a merged PR's branch.
It runs on Claude Code and on pi (`tool_call`); the opencode adapter has no pre-tool hook, so it does not run there.
`context-guard` warns on token count; it enforces no instruction, despite its name.
Adding any guard today means framework code and a PR.

## Hook points per CLI

Full table with sources: bank note `knowledge/global/harness-hook-events.md`.
opencode has two layers: hook points (`ctx.<domain>.hook(name, cb)`, the callback mutates its input) and events (`ctx.event.subscribe()`, observe only).
Claude Code merges both into one event name.

Mechanisms, strongest first:
- **block**: the tool call does not run; the reason goes back to the agent.
- **ask**: the user confirms before the tool runs.
- **rewrite input**: the tool arguments change silently.
- **continue**: the agent may not end its turn and keeps working.
- **inject**: one line enters the agent's context.
- **observe**: read only.

| Moment | Claude Code | opencode 2.1.0 | pi 1.4.0 |
|---|---|---|---|
| session-start | `SessionStart`: inject | none; use `hook context` | `session_start`: observe |
| prompt-submit | `UserPromptSubmit`: block, inject | `hook session.prompt`: rewrite prompt | `input`: transform or handle prompt |
| before-model | none | `hook session.context`: inject system | `before_agent_start`, `context`: inject system |
| before-tool | `PreToolUse`: block, ask, rewrite input | `hook tool.execute.before`: rewrite input (block unverified); `hook permission.evaluate`: block, ask | `tool_call`: block, rewrite input |
| after-tool | `PostToolUse`: inject, replace output | `hook tool.execute.after`: replace output | `tool_result`: replace output |
| turn-end | `Stop`: continue, inject | `event session.execution.succeeded`: observe | `turn_end`, `agent_before_settle`: continue |
| compaction | `PreCompact`: block compaction | `hook session.compaction`: rewrite request | `session_before_compact`: cancel |
| session-end | `SessionEnd`: observe | `event session.deleted`: observe | `session_shutdown`: observe |

Superseded by wayfinder ticket 03 (`research/03-opencode-before-tool-block.md`): opencode 2.1.0 before-tool block is verified live (throw in `execute.before`, or `deny` with `message` in `permission.evaluate`; both reach the model verbatim).

Facts that shape the definition:
- Claude Code `PreToolUse` `additionalContext` reaches the model with the tool result, not before the call ([hooks docs](https://code.claude.com/docs/en/hooks)).
  A pre-tool reminder therefore arrives after the first offending call has run; only block can make the agent read it first.
- opencode cannot keep the agent going at turn end; pi has no native ask.
  Superseded by wayfinder ticket 03 (`research/03-opencode-before-tool-block.md`): pi 1.4.0 has an ask (`ctx.ui.confirm` / `select` / `input` inside the `tool_call` handler), documented but not live-probed.
- Claude Code has 33 events in total; the rest (subagent, task, worktree, config, model switch, MCP elicitation) are outside the bank's needs today.

## Evidence: text alone fails

Skill-trigger eval by a parallel session (bank `work/luna-bank-framework/docs/2026-11-01-skill-trigger-eval-report.mjs.txt`; 12 scenarios, `claude -p`, empty config, no hooks):
- haiku fired the wanted skill in 2 of 18 positive runs; sonnet in 11 of 18; false positives 0 of 12 for both.
- `editing-agent-files` and `guard-test-first` fired 0 of 8 on sonnet across three description styles.
  Transcripts show sonnet treats the task as trivial: it Reads and Edits for the first, and writes a test then runs it on the fixed code for the second, skipping the red-first check.
- Conclusion: description wording is not the cause; nothing in the situation prompts a lookup.

Not every skill has an observable moment (same session's survey of the 7 learned skills in `skills/global/`):

| Skill | Observable signal |
|---|---|
| `implementer-brief`, `agent-supervision` | `Agent` tool call; already fire 4 of 4 on sonnet |
| `editing-agent-files` | Edit/Write on `SKILL.md`, `agents/*.md`, `CLAUDE.md`, `protocol/`, glossary |
| `guard-test-first` | partial: `*.test.*` also matches tests for new features |
| `compressing-prompt-files` | partial: only when `caveman-compress` runs |
| `review-by-probing`, `design-from-purpose` | none: an intent, not a tool call |

Unverified: whether sonnet obeys an injected reminder by loading the skill.

## Candidate instructions

Pattern-only (event payload is enough):
- `merge-needs-approval`: `gh pr merge` asks.
- Protocol "a session never runs git in the bank": git with cwd or `-C` in the bank blocks.
- `worktree-from-origin` and the `.worktrees/` location: `git worktree add` elsewhere or from a non-`origin/` base blocks.
- Protocol "backlog only through commands; never delete or move a log": Write/Edit/`rm`/`mv` under `work/*/backlog/` or `work/*/log/` blocks.

State-dependent (needs a named read of git, files or transcript):
- `editing-agent-files` and repo CLAUDE.md "Read the standards before editing": edit of a prompt or code file before the skill or standards file was read in this session.
- Repo CLAUDE.md "merge `origin/main` before opening a PR": `gh pr create` when `origin/main` is not an ancestor of HEAD.

Judgment instructions (discussion mode, BLUF, pushback, definition style) have no observable moment and stay text.

## Understanding so far

- **Hook vs guard.** A hook is the harness mechanism: on an event, run a command. Every hook the framework installs is a framework hook. A guard is a framework hook that enforces a parent instruction; the others serve the bank's own flow (context, stubs, sync, `context-guard`).
- **Moments open to a guard.** prompt-submit, before-tool, after-tool, turn-end. session-start and before-model are where rules load, so a guard there duplicates a rule; compaction and session-end cannot change the agent's actions.
- **Code, not bank data, for now.** Every candidate is global and few; guard-as-framework-code keeps tests and review. Revisit bank-held guard files when the first project-only guard appears.
- **Path triggers.** `docs/proposals/2026-10-25-drop-paths-rules.md` dropped path-scoped rule loading ("tương lai ko add paths nữa"). A path-matched guard loads no rule; whether that decision covers it is open.

## Definition draft

Superseded by `docs/wayfinder/guard-definition/01-guard-conditions.md` Resolution.

> **Hook.** A harness mechanism: on an event, run a command. A framework hook is one the framework installs.
>
> **Guard.** A framework hook that enforces one instruction at a mid-session moment. All hold:
> 1. **Parent.** It enforces exactly one instruction that exists in text (rule, skill, protocol, CLAUDE.md) and nothing the text does not say. The parent stays: it is the source of truth and covers CLIs that lack the moment.
> 2. **Observable.** Firing is decided by the event payload plus named state reads (git, file system, transcript), with no model judgment.
> 3. **Repeated failure.** The parent instruction was in context and was broken more than once (two or more `source:` witnesses).
> 4. **Effect.** `block` or `ask` at before-tool; `continue` at turn-end; `inject` at prompt-submit or after-tool. Never rewrite input silently. The message quotes the parent.

When a guard is needed, in order:
1. The instruction failed repeatedly while in context; else it stays text.
2. The failure is observable at one of the four moments; else improve the text or the skill description.
3. A CLI lacking the moment or effect is recorded as a gap in `docs/spec/memory/adapters.md`.

## Open questions

1. Exclude silent input rewrite from guards?
2. Allow `continue` at turn-end, and with what cap (it can loop)?
3. Fallback when a CLI lacks the effect (opencode continue, pi ask): degrade to `block` or `inject`, or record a gap and rely on the text?
4. Can protocol and CLAUDE.md be parents (as for `git-guard`), or only rules and skills?
5. Does "no new paths" cover path-matched guards?
6. Does an injected reminder make sonnet load the skill? Measure by adding the hook to the eval config before building on `inject`.
