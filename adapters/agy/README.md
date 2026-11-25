# agy adapter

`bank setup` writes one named entry, `luna-bank`, into `~/.gemini/config/hooks.json` and leaves every other named hook (such as `orca-status`) unchanged.
`bank uninstall` removes only that entry.
The entry owner is `bin/entity/agy-hooks.mjs`.
`BANK_FRAMEWORK` selects the framework checkout and `MEMORY_BANK` selects the bank.
`BANK_DUMP_EVENTS=<dir>` records each raw agy payload; `fixtures/` holds payloads recorded from agy `cli-1.5.16`.

## Events

| agy event | Bank commands | Reply |
|---|---|---|
| `SessionStart` | `context` glossary, protocol, index, rules `--global`, works, skills; `skills-sync`, `log-sweep`, `backlog sync`, `audit snapshot`, `curate-bg` | `injectSteps` system messages |
| `PreToolUse` | `git-guard` (on `run_command`) and `guard run before-tool`, in parallel | `{"decision":"deny"}` on a block, else no output |
| `PreInvocation` (invocation 0) | `context-check`, `guard run prompt-submit` | `terminate` with an `errorMessage` on a block, else injected context |
| `PostToolUse` (no `error`) | `guard run after-tool` | `{}` |
| `Stop` | `context-check`, `sync --bg` | none |

Tool names map to canonical names: `run_command` to Bash, `read_file` to Read, `write_file` to Write, `edit_file` to Edit, `invoke_subagent` to Agent.
Argument keys map to snake case, with `CommandLine` to `command`, `Path` to `file_path`, `Replacement` to `new_string` and `Target` to `old_string`.

A PreToolUse hook that prints any JSON without an `allow` or `ask` decision denies the call: probed 2026-11-25, `{}` and `{"decision":""}` both blocked `run_command`.
The adapter therefore prints nothing when no guard denies.

## Gaps

- **Orca launch:** under an Orca launch (`ORCA_AGENT_LAUNCH` set) each `context` call waits up to `timeouts.role_map_wait_ms` (5000 ms) for the role map, while this adapter kills a call at `timeouts.adapter_ms` (5000 ms), so SessionStart injects nothing (probe in `docs/reports/2026-11-25-agy-adapter-audit-report.md`). Owner: `bank:work/luna-bank-framework/backlog/close-agy-adapter-gaps.md`.
- **Role-dependent context:** Orca gives agy hooks a terminal handle but no role marker, so every session receives the main set.
  Worker context and suppression of worker logs are owned by `bank:work/luna-bank-framework/backlog/close-agy-adapter-gaps.md`.
- **In-session subagents:** they fire their own SessionStart with no parent marker and receive the main set.
- **Resume:** SessionStart does not fire on `--resume`.
- **PreInvocation:** it fires before every model call; only invocation 0 runs prompt guards, so a guard sees the first prompt of a run only.
- **SessionEnd:** Stop approximates it; Stop can fire on a pause for a subagent and does not fire on a headless `denied_actions` abort.
- **No event:** agy has no PreCompact and no SubagentStart, so `pre-compact` and `subagent-start` guards and `context subagent` do not run.
- **No inject channel:** after-tool guard context and PreToolUse additional context are dropped; the guards still run and record signals.
- **Stubs:** `log-stub` has no agy transcript source in `bin/source/`, so agy sessions write no stub.
- **Agent isolation:** `agent-isolation` reads the Claude Agent tool's isolation field, which `invoke_subagent` lacks.
