# Context switch per session group (main, subagent) - research report

Goal (user, 2026-11-08): "Tôi muốn có features enable disable các loại context sau đó chúng ta sẽ smoke tests. Đồng ý work ko cần vào sub session, subagent còn rules vs skill đều có thể vào, bạn thấy sao" then "/auto-mode cho các thinker chốt phương án và thực hiện".
Item: subagent-bank-context-policy (PR 344, branch subagent-ctx-policy-1108, open). Builds on docs/reports/2026-11-08-subagent-bank-context-policy-report.md `## Decision`.

## Current state (main session, read 2026-11-08)

- `bank context off|on [names]` and `status`: bank-wide file `context-off` in the bank cache (`bin/entity/context-switch.mjs:7-24`); SWITCHABLE = rules, index, skills, works; glossary and protocol always on; checked for every caller at `bin/feature/context.mjs:161`.
- No subagent group: PR 344 hard-codes "opencode child gets `context rules --global` only" (`adapters/opencode/bank.js` context hook); Claude Code subagents get nothing through inject (only the SubagentStart guard, `hooks/hooks.json:90-99`, timeout 5).
- Claude Code subagents already get global rules via the `~/.claude/rules/bank` symlink (`knowledge/global/claude-code-rule-symlinks-subagents.md`); so the subagent inject on Claude Code should carry project rules (`context rules`, ~4.6 KB), not `--global` (~16 KB).
- pi children: the Rules & skills session (1903ec33) is fixing them on its own branch with the PR 344 policy; it must read the same subagent group once it exists.

## Research 1: SubagentStart inject channel (probe)

ANSWER: Yes. A `SubagentStart` hook returning `hookSpecificOutput.additionalContext` reaches the subagent. Each hook's string is capped at 10,000 chars, so a bank context of several KB fits. Two hooks' values both arrive. Plain stdout did not reach the subagent in my probe.

FINDINGS
- Schema: `SubagentStart` returns `additionalContext`, added "to the subagent's context at the start of its conversation, before its first prompt"; cannot block (https://code.claude.com/docs/en/hooks) - observed
- Multiple hooks for one event run in parallel and "Claude receives all of the values" - observed
- Live probe: one SubagentStart entry with two hooks, each ~8.1 KB JSON; the subagent saw both sentinels and both last words (`claude -p --model haiku --setting-sources project`, Claude Code 2.1.318) - observed
- Cap: `additionalContext` is capped at 10,000 chars per string; over the cap the output goes to a file and a 2,000-char preview replaces it; a 12,012-byte probe lost its last word - observed
- Plain stdout from a SubagentStart hook did not reach the subagent: use JSON - observed
- Timeout: docs default 600 s; repo entry sets 5 - observed
- Re-run after compaction injects only when the subagent lacks the earlier copy - docs
- Input carries `agent_id` and `agent_type`; the matcher filters on `agent_type` - docs

UNVERIFIED: order of two hooks' contexts; combination with user-level hooks.

Design consequence: the subagent group's enabled parts must fit 10,000 chars on Claude Code (rules ~4.6 KB + skills ~1 KB fits; adding glossary 5.6 KB or protocol 7.9 KB would overflow: cap or warn).

## Decision

Winner: a second state file `context-off-subagent` beside `context-off` (same format: lists the parts that are off; missing file = all on), plus one command `bank context subagent --cli claude|opencode|pi` that owns the subagent policy.
- Subagent group parts: rules and skills, both on by default; works, glossary, protocol and index never go to subagents and have no subagent switch.
- CLI: `bank context off|on [--subagent] [names]`; `status` prints a `main:` and a `subagent:` line; `--subagent works` is rejected with "works never goes to subagents".
- `--cli claude`: project rules (no `--global`, global rules arrive by symlink) plus skills, wrapped in `hookSpecificOutput.additionalContext` JSON; wired as a second SubagentStart hook in `hooks/hooks.json` beside the guard.
- `--cli opencode|pi`: plain text, rules with `--global` plus skills; the opencode child makes this one call instead of the hard-coded rules list.
- Over 10,000 chars: drop skills first, then cap rules, one stderr warning; today about 5.6 KB.

Pick: both thinkers (sonnet, opus) agreed on the group parts, defaults, CLI and the single joined command; they differed on state shape (sonnet: `subagent:` prefixed lines in one file; opus: a second file). Both meet the goal equally, so the smaller change wins: the second file reuses the existing parser and leaves the main-group format untouched.

Rejected:
- `subagent:` prefixed lines in `context-off`: same behaviour, but changes the parser of existing state for no gain.
- Per-part `--subagent` flag on each `context <part>` call: every adapter and hooks.json repeats the part list; adding a part means editing three adapters.
- Config file with per-group defaults (JSON): new format and migration beyond the goal.
- Skills off by default for subagents: the user said rules and skills may both go in.
- Per-session state: not asked; state is bank-wide.

Reverse when: a later group default adds glossary or protocol and the total passes 10k (then per-part hooks, each with its own cap); SubagentStart turns out not to fire for built-in agent types (then add a matcher or fallback); project rules turn out to reach Claude subagents another way (then Claude default becomes skills only).
