# agy adapter

`bank setup` installs the `luna-bank` entry in `~/.gemini/config/hooks.json`, preserving other named hooks.
`BANK_FRAMEWORK` selects the framework checkout and `MEMORY_BANK` selects the bank.
`BANK_DUMP_EVENTS` records raw agy hook payloads for adapter fixtures.

SessionStart runs the main context commands and startup maintenance.
PreToolUse runs the git guard and declared before-tool guards independently and translates deny replies.
PreInvocation routes prompt-submit checks, and Stop runs context-check, log-stub and background sync.
PostToolUse runs the after-tool guard, but its injected output has no supported delivery channel.

## Gaps

- SessionStart does not fire on resume.
- In-session subagents fire their own SessionStart without a parent marker; they currently receive main context.
- Orca exposes terminal identity but no role marker to agy hooks.
  Role-dependent injection and suppression of worker logs depend on `bank:work/luna-bank-framework/backlog/worker-sessions-get-subagent-context.md`.
- PreInvocation fires on every model invocation, not only user prompts.
- Stop approximates SessionEnd but can fire on a pause and is not guaranteed on abort.
- agy has no PreCompact or SubagentStart event.
- PostToolUse cannot inject after-tool guard context; PreToolUse additional context has no supported channel.
- `log-stub` has no agy transcript source, so Stop cannot write an agy session stub.
- `agent-isolation` is not mapped to `invoke_subagent`; its Claude Agent input contract differs.
