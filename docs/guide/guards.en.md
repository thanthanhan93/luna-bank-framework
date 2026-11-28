# How does a guard check behavior?

A **guard** is a checker that runs at an event while the agent works.
Each guard serves one behavior and checks the data related to that behavior.
When its conditions match, a guard can block an action or inject guidance into the agent's context.
A guard does not grant permission for an action.

```mermaid
flowchart TD
    A["CLI emits an event"] --> B["Select global and project guards"]
    B --> C{"Do conditions match?"}
    C -->|"No"| D["Guard not activated"]
    C -->|"Yes"| E["Run check if present"]
    E --> F{"Does the guard decide to activate?"}
    F -->|"No"| D
    F -->|"Yes"| G["Block or add context"]
```

The **bank** is the shared store of knowledge and work.
Guards in the bank live under the `global` scope or a project name.
A **project** is the checkout's name, shared across that project's worktrees.
Guards of another project do not run for the current event.

## When does a guard run and what do you see?

A **hook** receives events from the CLI and calls guards at the supported points.
A guard declares one or more timing points but only one effect, meaning its response when activated.

| Timing | Effects it can declare | Result |
|---|---|---|
| `prompt-submit` | `block` or `inject` | Blocks the prompt or adds context for the agent. |
| `before-tool` | `block` | Blocks the tool call and gives a reason. |
| `after-tool` | `inject` | Adds context after the tool. |
| `pre-compact` | `block` | Blocks compaction, meaning compressing the conversation. |
| `subagent-start` | `inject` | Adds context when a subagent starts. |

`block` gives the reason to the agent or the user as far as the CLI allows.
`inject` adds a message to the agent's context and does not by itself block an action.
If several guards activate together, the messages are merged into one response carrying guard IDs.
If both `block` and `inject` are present, the block decision takes precedence.
Every message is still merged into the response, with the `block` guard's message first.

Response forwarding differs across CLIs.
Claude Code registers all five timings above.
opencode does not run `pre-compact` guards, and the `prompt-submit` block reason may not be shown to the user.
agy does not run `pre-compact` or `subagent-start` guards.
On agy, an `after-tool` guard still runs after a successful tool and can record a signal, but the guard's context is not given to the agent.
Blocking when Claude Code auto-compacts and subagent identity need a live check before you rely on them.
See also [hooks and the session lifecycle](hooks.md).

## What does a guard decide from?

Each guard is a `guards/<scope>/<id>/` directory in the bank with these parts.

| Part | Role |
|---|---|
| `GUARD.md` | Declaration: the behavior to keep, timing, effect, `match-*` conditions, evidence sources and the message sent on activation. |
| `check.mjs` (optional) | Checks in code. Reads the event and the guard's own state to decide whether to activate. Runs in its own process, stdout and stderr dropped, limited to 75% of `guard_dispatch_ms` (3s of the default 4s); `detail` is cut at 200 characters and never carries a fact value. A guard that counts or remembers keeps files in `ctx.state.dir`. |
| `fixtures/` (optional) | Sample events to check the guard fires or skips as expected. |

When an event arrives, the guard decides in this order.

1. **Timing.** A guard is only considered at the timing it declares, for example `before-tool`.
2. **`match-*` conditions.** These conditions filter the event by tool, path, command or content.
   If a guard has several `match-*` conditions, all must match.
   If one condition does not match, `check.mjs` does not run and the guard does not activate.
3. **`check.mjs`.** If the guard has this file, its result decides whether the guard activates.
4. **Effect.** When activated, the guard blocks the action or adds context, per its declared effect.

A guard can use only `match-*`, only `check.mjs`, or both.

A **witness** is the basis for creating a guard: a user's command, or a `Lessons:` or `Failures:` line quoting the user.
The witness explains why the guard exists and does not affect when the guard activates.

`bank check` checks declarations and fixtures.
Each guard needs at least one `fire` fixture and one `pass` fixture.
`bank check` only reports errors for you to fix; it does not fix guards itself.
How to write a guard is described in `prompts/protocol/guard.md`.

## What happens when a check fails?

A guard **fails open** when it cannot reach a decision: the broken guard does not block an action.
The other guards on the same event still run and can still block.

### When one guard fails

The dispatcher records an error signal and skips that guard.

| Cause | What additionally happens |
|---|---|
| Declaration file unreadable. | Only that guard is skipped. |
| Effect not in the valid list. | Only that guard is skipped. |
| Invalid timing and effect pair. | Only that guard is skipped. This error produces no user message. |
| Invalid match expression. | Only that guard is skipped. |
| `check.mjs` errors or exits without a valid result. | Only that guard is skipped. |
| `check.mjs` times out. | The check is stopped; its own state may be left half-written. |
| State directory cannot be created. | The dispatcher records a diagnosis and still runs the check with an empty state path. |

### When the whole dispatch has a problem

| Situation | What happens |
|---|---|
| Event JSON missing or invalid, or unsupported timing or CLI. | `bank guard run` exits `0` silently and records nothing. |
| Overall processing time runs out. | Decisions already made are returned; undecided guards do not block. |
| Adapter cannot forward the response. | The action may proceed even though a guard decided. |
| Parent Orca worker, on opencode. | Guards can opt out of receiving an event on a worker with `top_level_worker` set to `true`, so guards may not fire on workers. |

### Is the user notified?

The first error in a session may produce a message to the user, except an invalid timing-and-effect pair.
Whether the message is shown depends on the CLI's adapter.

- **Response not written out.** The message is not counted as delivered, so it may show again next time.
- **Response lost after being written out.** The action proceeds and the message does not repeat.

### When it does not fail open

Not every system error is guaranteed to fail open.
Missing or broken default configuration can make the CLI exit nonzero.

## Where do you see guards and traces?

Use `bank guard list` to see each guard's behavior, effect, signal count and most recent activation date.
Use `bank guard show <id>` to see one guard's declaration, message, witness, fixtures and signals.
If IDs collide across scopes, add `--scope <scope>` to pick the guard to view.
The `bank ui` interface also has a Guards page.

The dispatcher records local signals about runs, activations and errors per project and session.
If any guard is declared, the first event forwarded to the dispatcher in a session also records a heartbeat, even when no guard targets that event.
`bank check` can warn when a session qualifies as missing a heartbeat, but the warning cannot tell a missing plugin apart from no event reaching the dispatcher.
A signal count is not an absolute count: the storage may not be writable, or signals arriving after the processing deadline are dropped.
Signals older than `windows.signal_days` days are deleted when a new session creates its signal file.

The sources that specify guard behavior are the guard spec `docs/spec/memory/guards.md` and `prompts/protocol/guard.md`.
