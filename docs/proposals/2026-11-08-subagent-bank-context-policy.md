# Subagent bank context policy

Decision: `~/bank/docs/luna-bank-framework/reports/2026-11-08-subagent-bank-context-policy-report.md` `## Decision` (winner, rejected approaches, reverse conditions).

## Problem
An opencode child session gets all six bank inject parts (`adapters/opencode/bank.js:63-79`, no `s.child` test), including protocol owner duties and the claimed item.
A Claude Code subagent gets global rules only, through the `~/.claude/rules/bank` symlink and the SubagentStart guard.
The item Intent wants the same policy on both CLIs.

## Change
1. **Adapter** (`adapters/opencode/bank.js`, `context` hook, lines 63-76).
   Compute `const worker = s.child` from the session lookup (`session()` at line 56 already caches `child`).
   When `worker`, run only `bank context rules --global` and inject that text; skip glossary, protocol, works, index, skills and `skills-sync`.
   The main session is unchanged.
   The subagent-start guard push (line 85) is unchanged.
   The per-session cache `sys` is kept.
   `backlog sync --bg` stays as is for children (out of scope per the Decision).
2. **Test** (`adapters/opencode/bank.test.mjs`).
   Use the `withMode` harness (line 377) and `ctxCall` (near line 594), which already model a child by the `ses_child_` prefix in the fake `session.get` (line 372).
   Child case: the first `ctxCall` on `ses_child_a` records a `context rules --global` call and no `context glossary|protocol|works|index|skills` call.
   Main case: `REC_SID` still records all six calls.
   Assert on the recorded `p.calls()` args, the same way the subagent-start tests do.
3. **Docs.**
   - `docs/spec/memory/adapters.md:74`, after the child `agent_id` sentence: add that a child session gets `context rules --global` only, and that Claude Code subagents get global rules through the symlink and the SubagentStart guard (`adapters.md:45` area lists the hook).
   - `docs/map.md:32`, the `SubagentStart` bullet: add one clause that opencode children get the rules inject only.
4. **Live smoke** (2 turns).
   Spawn a subagent from an opencode session in a scratch dir, with `BANK_DUMP_EVENTS=<dir>` (`bank.js:18`) set on the server.
   Confirm on turn 1 and turn 2 of the child that the system prompt holds the rules text and no "Memory bank protocol"; observe through the dumped `hook.context` files, or ask the child to quote its system prompt.
   The main session in the same run still shows the protocol.

## Switch
The worker flag is `s.child` today.
The child item `orca-dispatch-session-marker` sets the same flag for Orca top-level sessions through a launch marker.
The code reads one boolean (`worker`), so that item adds one input to its computation; it is not built here.

## Finish line
An opencode child session gets only the rules inject (no glossary, protocol, works, index, skills), keeping the subagent-start guard; the main session keeps all six parts; docs/spec/memory/adapters.md states the worker policy for Claude Code and opencode; a 2-turn live smoke shows it; decision: ~/bank/docs/luna-bank-framework/reports/2026-11-08-subagent-bank-context-policy-report.md `## Decision`

## Subagent group switch (extension, same PR)

Decision: `~/bank/docs/luna-bank-framework/reports/2026-11-08-context-switch-subagent-report.md` `## Decision`.
1. **State** (`bin/entity/context-switch.mjs`): a group argument (`main` default, `subagent`); the subagent group lives in `context-off-subagent` beside `context-off`, same format; subagent parts are rules and skills, both on by default.
2. **CLI** (`bin/feature/context.mjs` `switchMain`): `bank context off|on [--subagent] [names]`; `status` prints the main line unchanged plus a subagent line; `--subagent works` errors with "works never goes to subagents".
3. **Command** `bank context subagent --cli claude|opencode|pi`: joins the subagent parts that are on (rules, then skills).
   `claude` sends project rules (global rules arrive by symlink) as SubagentStart JSON `hookSpecificOutput.additionalContext`, kept under 10,000 chars (drop skills, then cap rules, warn on stderr); `opencode` and `pi` send plain text with `rules --global`.
   Empty output prints nothing.
4. **Wiring**: `hooks/hooks.json` SubagentStart gets a second hook running the command; the opencode child makes one `context subagent --cli opencode` call instead of the hard-coded rules list.
5. **Smoke**: both CLIs, 2 turns of one subagent: `context off --subagent rules` hides a sentinel rule, `on` brings it back; the main session still sees it.

The finish line above grows to: the subagent group is switchable per part on Claude Code and opencode, shown by that smoke.

## Rulings
- (a) The test stub in `adapters/opencode/bank.test.mjs` now logs all calls; `p.calls()` keeps returning guard calls only, `p.allCalls()` returns everything.
- (b) The worker branch applies the `NO_BANK_PREFIX` filter, so the no-bank notice never enters the prompt.
- (c) A failed session lookup fails open to the full set (child false), uncached and retried.
- (d) The live smoke checks a sentinel rule text, not a system-prompt dump, since `hook.context` dumps carry only `sessionID`.
