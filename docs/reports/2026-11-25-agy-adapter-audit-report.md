# agy adapter audit

## Question

Is agy adapted onto the bank as fully as opencode, and do the bank's guards line up with agy's hooks?

## Answer

The adapter exists and covers the same bank commands as opencode, except role context, `log-stub`, `PreCompact` and `SubagentStart`.
Under an Orca launch it injects nothing at all: a measured defect, not in the earlier gap list.

## Method

- Read `adapters/agy/bank.mjs`, `adapters/agy/README.md`, `bin/entity/agy-hooks.mjs`, the Parity table in `docs/spec/memory/adapters.md`.
- Read agy's hook doc, `~/.gemini/antigravity-cli/builtin/skills/agy-customizations/docs/hooks.md` (agy 1.5.17).
- Ran `node --test --test-reporter=dot adapters/agy/`: pass.
- Ran live `agy` probes with `BANK_DUMP_EVENTS` and `BANK_FRAMEWORK` set to this worktree.
- Not run: the full suite, a live probe of a worker role, a live probe of guards firing inside agy.

## Parity with opencode

| Part | agy | Source |
|---|---|---|
| main context (glossary, protocol, rules `--global`, works, skills) | done, outside Orca | probe P12 in `docs/spec/memory/role-context.md` |
| `skills-sync`, `log-sweep`, `backlog sync`, `audit snapshot`, `curate-bg` | wired on `SessionStart` | `adapters/agy/bank.mjs` `HANDLERS.SessionStart` |
| `git-guard`, `guard run before-tool` | wired on `PreToolUse` | `HANDLERS.PreToolUse` |
| `guard run prompt-submit`, `context-check` | wired on `PreInvocation`, invocation 0 only | `HANDLERS.PreInvocation` |
| `guard run after-tool` | wired on `PostToolUse`; context dropped | `HANDLERS.PostToolUse` |
| `sync`, `context-check` | wired on `Stop` | `HANDLERS.Stop` |
| role context (`context role`, `context subagent`) | gap | `docs/spec/memory/adapters.md` Parity |
| `log-stub` | gap: no agy source in `bin/source/` (holds `claude.mjs`, `opencode.mjs`) | `ls bin/source` |

## Finding 1: Orca launch injects nothing (measured)

Both runs used the same prompt, asking the model to list bank headings in its context.

| Run | Result |
|---|---|
| `ORCA_TERMINAL_HANDLE` unset (`env -u`) | The model listed the glossary, protocol and rules headings (P12). |
| `ORCA_TERMINAL_HANDLE` set | The model answered "None." (P13) |

Cause, from the logs and the config:

- Under an Orca launch each `bank context <part>` call waits up to `timeouts.role_map_wait_ms` for a role-map entry, then prints `role-map: miss ... failing open to main` and proceeds (`bin/entity/role-map.mjs`, `resolveHandleRole`).
- `config/defaults.json` sets `timeouts.role_map_wait_ms` and `timeouts.adapter_ms` both to 5000.
- The adapter kills each call at `adapter_ms` (`adapters/agy/bank.mjs`, `run`), so all `context` calls fail and `injectSteps` is empty.
- agy's own log records the failures: `~/.gemini/antigravity-cli/cli.log`, `command_hook_executor.go:100`.
- Replaying a recorded `SessionStart` payload through the adapter: `BANK_ADAPTER_TIMEOUT_MS=5000` gave 0 steps, `15000` gave 3.

Impact: the `cheap` preset routes worker roles to agy through Orca (`pstack/models.md`), so those workers get no bank context today.
Not probed: whether guard calls under Orca hit the same wait.

## Finding 2: agy hook features the adapter does not use

From the agy hook doc (`hooks.md`, sections "Supported Event Types" and the contracts).

| agy feature | Adapter today | Guard alignment |
|---|---|---|
| `PostInvocation` event (after tool calls finish; can inject and `force_continue`) | not registered | candidate for the `pre-compact`-style and end-of-turn guards |
| `Stop` decision `continue` (blocks stop, injects `reason`) | prints nothing | gives a guard a way to act before the agent stops |
| `PreToolUse` decisions `ask`, `force_ask`, `overwrite`, `permissionOverrides` | only `deny` or silence | lets a guard ask instead of block |
| `PreInvocation` `injectSteps` on every invocation | only invocation 0 | after-tool guard context can ride the next `PreInvocation` |
| `transcriptPath` in every payload (confirmed in the dumped payloads) | unused | the source for an agy `log-stub` |
| no `PreCompact`, no `SubagentStart` event | n/a | stays a gap |

The doc says `PostToolUse` expects `{}` and has no inject output, which matches the README's "no inject channel" gap.
Whether each candidate works needs a live probe; none was run.

## Doc contradictions fixed in this PR

| Location | Was | Now |
|---|---|---|
| `docs/spec/memory/role-context.md` Observed (line 25 before) | "no bank adapter" | adapter installed; probes P12 and P13 |
| same, Owners row and Target | owner `onboard-agy-onto-the-bank` and `worker-sessions-get-subagent-context`, both done | points at `close-agy-adapter-gaps` |
| same, "agy — all roles" table | all `none` | split by outside and inside an Orca launch |
| `docs/spec/memory/adapters.md`, `adapters/agy/README.md` | gap owner was the done item `worker-sessions-get-subagent-context` | owner `close-agy-adapter-gaps`; Orca gap added to the README |

## Follow-up

`bank:work/luna-bank-framework/backlog/close-agy-adapter-gaps.md` holds six todos: role marker, the Orca timeout, `log-stub`, event coverage through `PostInvocation` and `Stop`, richer `PreToolUse` decisions, doc parity.
