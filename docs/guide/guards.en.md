# How does a guard check behavior?

!!! abstract "10-second summary"
    A **guard** is a checker that runs at session lifecycle events to enforce one behavior by blocking (`block`) or adding guidance (`inject`).
    Each guard decides in order—matching timing, `match-*` filters, and `check.mjs` (if present)—and **fails open** on error so a broken guard never stalls the session.
    Authoritative sources: `docs/spec/memory/guards.md` and `prompts/protocol/guard.md`.

## Main parts

<div class="grid cards" markdown>

-   :material-shield-check-outline:{ .lg } **What a guard is & scope**

    ---

    Each guard serves one behavior, checks related facts, and never grants permission for an action.
    Guards live under `global` or a **project** name (the checkout name shared across worktrees); guards of another project do not run.

-   :material-filter-outline:{ .lg } **Three activation conditions**

    ---

    A guard activates only when all three layers pass: declared timing (`event`), every `match-*` filter, and `check.mjs` (if present).
    A guard may use only `match-*`, only `check.mjs`, or both together.

-   :material-bell-alert-outline:{ .lg } **How it responds (`block` & `inject`)**

    ---

    A guard declares one or more timings but only one **effect**: `block` (deny and give a reason) or `inject` (add context).
    When multiple guards activate together, messages merge with guard IDs and `block` always takes precedence.

-   :material-folder-cog-outline:{ .lg } **Guard folder layout**

    ---

    Each guard is a `guards/<scope>/<id>/` directory in the framework repo holding `GUARD.md` (required), `check.mjs` (optional), and `fixtures/` (optional).
    Create and edit guards in the repo under `guards/`, run `bank setup` to copy them into the bank, then run `bank check`; never edit the bank copy. `bank guard list|show` are read-only.

</div>

## How does a guard decide and fire?

```mermaid
flowchart TD
    A["CLI emits an event"]:::cli --> B["Select global and project guards"]:::dispatch
    B --> C{"1. Matches declared event timing?"}:::decision
    C -->|"No"| D["Guard not activated"]:::skip
    C -->|"Yes"| E{"2. Matches all match-* conditions?"}:::decision
    E -->|"No"| D
    E -->|"Yes"| F["3. Run check.mjs if present"]:::check
    F --> G{"Does the guard decide to activate?"}:::decision
    G -->|"No"| D
    G -->|"Yes"| H["4. Apply effect: block or inject"]:::fire
```

When an event arrives, the dispatcher evaluates each guard under `global` and the current project in this exact four-step order.

1. **Timing.** A guard is only considered at the timing it declares, for example `before-tool`.
2. **`match-*` conditions.** These conditions filter the event by tool (`match-tool`), path (`match-path`), command (`match-command`), or content (`match-content`).
   If a guard has several `match-*` conditions, all must match (AND); a list inside one key matches any item.
   If one condition does not match, `check.mjs` does not run and the guard does not activate.
3. **`check.mjs`.** If the guard has this file, its result decides whether the guard activates.
4. **Effect.** When activated, the guard blocks the action or adds context per its declared effect.

A **witness** (`source:`) is the basis for creating a guard: a user's command, or a `Lessons:` or `Failures:` line quoting the user.
The witness explains why the guard exists and does not affect when the guard activates.

`bank check` validates declarations and fixtures, requiring at least one `fire` fixture and one `pass` fixture per guard.
`bank check` only reports errors for you to fix and does not fix guards itself; authoring details live in `prompts/protocol/guard.md`.

??? info "Details of files inside `guards/<scope>/<id>/`"
    | Part | Role |
    |---|---|
    | `GUARD.md` | Declaration: the behavior to keep (`behaviour`), timing (`event`), `effect`, `match-*` conditions, `fact`, `source` (witness), and the message sent on activation. |
    | `check.mjs` (optional) | Checks in code. Reads the event and the guard's own state to decide whether to activate. Runs in its own process, stdout and stderr dropped, limited to 75% of `guard_dispatch_ms` (3s of the default 4s); `detail` may carry a fact value (a count, a path) and is cut at 200 characters. A guard that counts or remembers keeps files in `ctx.state.dir`. |
    | `fixtures/` (optional) | Sample JSON events to verify that the guard activates (`fire`) or skips (`pass`) as expected. |

## Worked example: lifecycle of a blocking guard

=== "1. Declare `GUARD.md`"

    In the framework repo, create `guards/global/no-force-push/GUARD.md` with frontmatter declaring timing, effect, and `match-*` filters, and the body holding the message sent to the agent: <!-- example-path -->

    ```markdown
    ---
    id: no-force-push
    behaviour: Never force push to main
    fact: git_command
    source: user 2026-10-01 "never force push"
    created: 2026-10-01
    event: before-tool
    effect: block
    match-tool: Bash
    match-command: git\s+push\s+.*(--force|-f)
    ---
    Blocked: force push is not allowed.
    ```

=== "2. Add `check.mjs` (optional)"

    When logic goes beyond regex matching or needs state in `ctx.state.dir`, add `check.mjs` beside `GUARD.md` (using `node:` builtins only):

    ```js
    export default (event, ctx) => {
      const cmd = event?.tool_input?.command || '';
      return { fire: /\bmain\b/.test(cmd), detail: 'targets main branch' };
    };
    ```

=== "3. Add `fire` & `pass` fixtures"

    Create at least one `fire` sample and one `pass` sample under `fixtures/` so `bank check` verifies the guard:

    ```json
    {
      "expect": "fire",
      "event": { "tool_name": "Bash", "tool_input": { "command": "git push --force origin main" } }
    }
    ```

=== "4. Copy into the bank and validate with `bank check`"

    Run `bank setup` to copy the guard from the repo into the bank, then `bank check` to validate frontmatter, the `(event, effect)` pair, and run fixtures in a temporary state directory:

    ```sh
    node bin/bank.mjs setup
    node bin/bank.mjs check
    ```

=== "5. Fire on a live event"

    When the agent invokes `Bash` with a matching command, the hook sends the event to `bank guard run`; the dispatcher runs the guard, receives `block`, and returns the reason with `detail` from `check.mjs` to deny the tool call:

    ```text
    no-force-push: Blocked: force push is not allowed.
    targets main branch
    ```

## When does a guard run and what do you see?

A **hook** receives events from the CLI and calls guards at the supported points.
Only the `guard run <moment>` hook reads and runs guards; `git-guard`, `agent-isolation` and the other hooks are framework code and do not appear in `bank guard list` (see [Hooks](hooks.md)).
A guard declares one or more timing points but only one effect, meaning its response when activated.

| Timing | Effects it can declare | Result |
|---|---|---|
| `prompt-submit` | `block` or `inject` | Blocks the prompt or adds context for the agent. |
| `before-tool` | `block` | Blocks the tool call and gives a reason. |
| `after-tool` | `inject` | Adds context after the tool. |
| `pre-compact` | `block` | Blocks compaction, meaning compressing the conversation. |
| `subagent-start` | `inject` | Adds context when a subagent starts. |

`block` gives the reason to the agent or the user as far as the CLI allows; `inject` adds a message to the agent's context and does not by itself block an action.
If several guards activate together, messages are merged into one response carrying guard IDs and the reply is never `allow`.
If both `block` and `inject` are present, the block decision takes precedence; every message is still merged into the response, with the `block` guard's message first.

Response forwarding differs across CLIs (see also [hooks and the session lifecycle](hooks.md)):

- **Claude Code** registers all five timings above.
- **opencode** does not run `pre-compact` guards, and the `prompt-submit` block reason may not be shown to the user.
- **agy** does not run `pre-compact` or `subagent-start` guards; an `after-tool` guard still runs after a successful tool and can record a signal, but the guard's context is not given to the agent.

!!! warning "Live-check auto-compact and subagent identity before relying on them"
    Blocking when Claude Code auto-compacts and subagent identity need a live check before you rely on them.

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

!!! danger "When it does not fail open"
    Not every system error is guaranteed to fail open.
    Missing or broken default configuration can make the CLI exit nonzero.

## Where do you see guards and traces?

- Use `bank guard list` to see each guard's behavior, effect, signal count and most recent activation date.
- Use `bank guard show <id>` to see one guard's declaration, message, witness, fixtures and signals (add `--scope <scope>` if IDs collide across scopes).
- The `bank ui` interface also has a **Guards** page.

!!! tip "Local signals, heartbeat, and retention"
    The dispatcher records local signals about runs, activations and errors per project and session.
    If any guard is declared, the first event forwarded to the dispatcher in a session also records a heartbeat, even when no guard targets that event.
    `bank check` can warn when a session qualifies as missing a heartbeat, but the warning cannot tell a missing plugin apart from no event reaching the dispatcher.
    A signal count is not an absolute count because the storage may not be writable or signals arriving after the processing deadline are dropped; signals older than `windows.signal_days` days are deleted when a new session creates its signal file.

## Glossary

Guard
:   A checker that runs at a hook event to protect one behavior by blocking (`block`) or injecting guidance (`inject`).

Effect
:   The single response mode declared by a guard (`block` or `inject`).

Witness
:   The basis for creating a guard recorded in `source:` (a user command or a quote in `Lessons:` / `Failures:`), explaining why it exists without affecting runtime activation.

Fail open
:   Skipping a broken guard so actions are not blocked by mistake while other valid guards on the same event still run.

Heartbeat
:   A signal recorded on the first event forwarded to the dispatcher in a session whenever any guard is declared.

## Sources

- Guard behavior specification: `docs/spec/memory/guards.md`.
- Guard authoring and management: `prompts/protocol/guard.md`.
