## Parity

One row per bank command a hook or adapter calls; cells are machine-parsed.

| Command | Claude Code | opencode | agy |
|---|---|---|---|
| `agent-isolation` | done: PreToolUse (Agent) | n/a: Claude Agent tool isolation field has no counterpart | n/a: Claude Agent tool isolation field has no counterpart in agy invoke_subagent |
| `backlog sync` | done: SessionStart | done: context hook | done: SessionStart |
| `context glossary` | done: SessionStart | done: context hook | done: SessionStart |
| `context index` | n/a: manual CLI command only (removed from SessionStart) | n/a: manual CLI command only (removed from context hook) | n/a: manual CLI command only (removed from SessionStart) |
| `context protocol` | done: SessionStart (--part 1, --part 2) | done: context hook | done: SessionStart |
| `context role` | n/a: hooks read role map directly | done: context hook | done: SessionStart |
| `context rules` | done: SessionStart | done: context hook (--global) | done: SessionStart (--global) |
| `context skills` | done: SessionStart | done: context hook | done: SessionStart |
| `context subagent` | done: SubagentStart | done: context hook (child or dispatched) | done: SessionStart (invoke_subagent child); Orca worker gets rules + skills via SessionStart |
| `context-check` | done: UserPromptSubmit, Stop, PreCompact, PostToolUse (top-level lead only, `agent_id` calls skipped) | done: session.step.ended / turn end, execute.after (top-level lead only; workers and subagents skipped), session.compaction.ended | done: PreInvocation (invocation 0, top-level only; child skipped), PreInvocation (invocation > 0, top-level lead only; child skipped), Stop (block -> continue; continuationActive -> stop_hook_active) |
| `audit snapshot` | done: SessionStart | done: context hook, main session only | done: SessionStart |
| `curate-bg` | done: SessionStart | done: context hook | done: SessionStart |
| `git-guard` | done: PreToolUse (Bash) | done: execute.before | done: PreToolUse (run_command) |
| `guard run` | done: SessionStart (subagent-start, Orca worker roles), UserPromptSubmit, PreToolUse, PostToolUse, PreCompact, SubagentStart | done: prompt, execute.before, execute.after, context (pre-compact unrouted) | done: PreInvocation (invocation 0), PreToolUse, PostToolUse (no inject channel); no PreCompact or SubagentStart |
| `guard signal` | n/a: Claude Code invokes hooks/hooks.json directly without a JS adapter | done: adapter error reporting | done: adapter error reporting |
| `ledger-hook` | done: PreToolUse (Bash), PostToolUse (Agent, Bash), PostToolUseFailure (Bash), SubagentStart, SubagentStop | done: execute.before (shell), execute.after (subagent, shell; failed shell as PostToolUseFailure), session.inbox.enqueued (subagent) | done: PreToolUse (run_command), PostToolUse (invoke_subagent, run_command; error as PostToolUseFailure), Stop (child) |
| `log-stub` | done: SessionEnd, PreCompact | done: turn end, compaction, location.shutdown | done: Stop |
| `log-sweep` | done: SessionStart | done: setup | done: SessionStart |
| `skills-sync` | done: SessionStart | done: context hook | done: SessionStart |
| `sync` | done: SessionEnd | done: location.shutdown | done: Stop (approximates SessionEnd) |
| `tool-event` | done: PostToolUse, PreToolUse (--scan-transcript) | done: execute.after | done: PostToolUse |
