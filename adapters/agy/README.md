# agy adapter

`bank setup` writes one named entry, `luna-bank`, into `~/.gemini/config/hooks.json` and leaves every other named hook (such as `orca-status`) unchanged.
`bank uninstall` removes only that entry.
The entry owner is `bin/entity/agy-hooks.mjs`.
`BANK_FRAMEWORK` selects the framework checkout and `MEMORY_BANK` selects the bank.
`BANK_DUMP_EVENTS=<dir>` records each raw agy payload; `fixtures/` holds payloads recorded from agy `cli-1.5.16`.

## Events

| agy event | Bank commands | Reply |
|---|---|---|
| `SessionStart` | `context` glossary, protocol, rules `--global`, skills (`rules --global` and `skills` only for Orca workers via `context role`; `context subagent --cli agy` only for `invoke_subagent` children); `skills-sync`, `log-sweep`, `backlog sync`, `audit snapshot`, `curate-bg` (`log-sweep`, `backlog sync` only for workers; skipped for `invoke_subagent` children) | `injectSteps` system messages |
| `PreToolUse` | `git-guard` (on `run_command`) and `guard run before-tool`, in parallel | `{"decision":"deny"}` on a block, else no output |
| `PreInvocation` (invocation 0) | `context-check`, `guard run prompt-submit` | `terminate` with an `errorMessage` on a block, else injected context |
| `PostToolUse` (with `error`) | `tool-event`; `ledger-hook` as `PostToolUseFailure` on `run_command` (records failed `orca orchestration worker-start`) | `{}` |
| `PostToolUse` (no `error`) | `guard run after-tool`; `ledger-hook` (on `invoke_subagent` and `run_command`), in parallel | `{}` |
| `Stop` | `context-check`, `log-stub`, `sync --bg` (`invoke_subagent` children run `ledger-hook` only, forwarding the child transcript's `send_message` / last assistant text) | none |

Tool names map to canonical names: `run_command` to Bash, `read_file` to Read, `write_file` to Write, `edit_file` to Edit, `invoke_subagent` to Agent.
Argument keys map to snake case, with `CommandLine` to `command`, `Path` to `file_path`, `Replacement` to `new_string` and `Target` to `old_string`.

A PreToolUse hook that prints any JSON without an `allow` or `ask` decision denies the call: probed 2026-11-25, `{}` and `{"decision":""}` both blocked `run_command`.
The adapter therefore prints nothing when no guard denies.

Hook payloads carry no parent marker, so on `PreToolUse`, `PostToolUse` and `PreInvocation` the adapter looks the conversation up in `conversation_summaries.db`.
The agy folder is `BANK_AGY_DIR` when set; otherwise the part of `transcriptPath` before `/brain/<conversationId>/` (Orca keeps it under `orca/agy-sessions/<id>`); otherwise `~/.gemini/antigravity-cli`.
When the row names a parent, guards receive `agent_id` (the child conversation id) and `agent_type` (its `agent_name`, such as `self` or `research`); a main session sends neither.

## Gaps

- **In-session subagents:** `invoke_subagent` children fire their own `SessionStart` and `Stop` with no parent marker; the adapter detects them when `lastUserInput` is empty and the transcript has no `USER_INPUT` record, injects `context subagent --cli agy` at `SessionStart` (skipping pid recording and background side effects), and runs `ledger-hook` only at `Stop` (forwarding the child transcript's `send_message` / last assistant text as `last_assistant_message`).
- **Resume:** `SessionStart` does not fire on `--resume`.
- **PreInvocation:** it fires before every model call; only invocation 0 runs prompt guards, so a guard sees the first prompt of a run only.
- **SessionEnd:** `Stop` (`fullyIdle: true`) fires at the end of every interactive turn while `agy` is still alive and does not fire on a headless `denied_actions` abort; curate and `log-sweep` gate agy session end on `agy-sessions/<pid>.json` liveness (`process.ppid`), not `Stop`.
- **No event:** agy has no `PreCompact` and no `SubagentStart`, so `pre-compact` and `subagent-start` guards do not run.
- **No inject channel:** after-tool guard context and `PreToolUse` additional context are dropped; the guards still run and record signals.
- **Agent isolation:** `agent-isolation` reads the Claude Agent tool's isolation field, which `invoke_subagent` lacks.
