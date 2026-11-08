# Subagent bank context policy

Decision: `~/bank/work/luna-bank-framework/docs/2026-11-08-subagent-bank-context-policy-report.md` `## Decision` (winner, rejected approaches, reverse conditions).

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
An opencode child session gets only the rules inject (no glossary, protocol, works, index, skills), keeping the subagent-start guard; the main session keeps all six parts; docs/spec/memory/adapters.md states the worker policy for Claude Code and opencode; a 2-turn live smoke shows it; decision: work/luna-bank-framework/docs/2026-11-08-subagent-bank-context-policy-report.md `## Decision`

## Rulings
- (a) The test stub in `adapters/opencode/bank.test.mjs` now logs all calls; `p.calls()` keeps returning guard calls only, `p.allCalls()` returns everything.
- (b) The worker branch applies the `NO_BANK_PREFIX` filter, so the no-bank notice never enters the prompt.
- (c) A failed session lookup fails open to the full set (child false), uncached and retried.
- (d) The live smoke checks a sentinel rule text, not a system-prompt dump, since `hook.context` dumps carry only `sessionID`.
