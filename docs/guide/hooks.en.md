# Hooks and the session lifecycle

A **hook** is a command that runs automatically when the CLI emits an event, such as opening a session or calling a tool.
Hooks bring context from the **bank**, the store of knowledge and work, into the AI session.
Hooks also run **guards**, meaning checks that can remind or block an action, and leave traces for [curate](curate.md) to process later.

The diagram below uses Claude Code as the example.
The other branches of opencode and agy are in the [CLI comparison section](#what-differs-between-clis).

```mermaid
flowchart TD
    A["Open session<br/>Load context and launch background work"] --> B["Do work<br/>Send requests, call tools, spawn subagents"]
    B --> C{"Compact the conversation?"}
    C -->|"Yes"| D["Write stub and prepare post-compaction context"]
    D --> B
    C -->|"Not yet"| B
    B --> E["Close session<br/>Write stub, sync bank"]
```

You may see context injected into the agent, prompts to write the log, warnings about large context, or the reason an action was blocked.
Not every background job produces a notification in the session.

## What does the agent receive at session start?

**Context** is information injected into the session for the agent to use while working.
Session-start content depends on the CLI, the session kind, the context switches and the data already in the bank.

```mermaid
flowchart TD
    A["Claude Code SessionStart"] --> B{"Session open kind"}
    B -->|"startup, clear, compact"| C["glossary + protocol"]
    B -->|"resume, fork"| D["Do not reload the group above"]
    C --> E["rules + skills"]
    D --> E
    E --> F["Agent receives the enabled parts<br/>that have data"]
    A --> G["Background: skills-sync, log-sweep,<br/>backlog sync, audit, curate-bg"]
```

The diagram shows the registered command groups; it does not claim an ordering of completion between hooks.
With `resume` or `fork`, the `glossary` and `protocol` commands are not called again; on opencode, the adapter loads `glossary`, `protocol`, `rules` and `skills` (only the agy adapter still includes `index` at `SessionStart`).

The parts have the following meaning.

- **`glossary`** explains the terminology used in the bank.
- **`protocol`** instructs the agent on using the bank and recording work.
- **`rules`** holds the rules that apply to the project.
- **`index`** is the table of contents of the project's and global knowledge notes, not the full note content.
- **`skills`** is the project's learned skill catalog, with descriptions and paths for the agent to read when needed.

On Claude Code, global rules are loaded through `~/.claude/rules/bank`, not through the default `context rules` command.
On opencode and agy, the adapter calls `context rules --global` to bring global rules into context.
Besides the context groups, `skills-sync` updates skill links, `log-sweep` looks for old sessions needing a stub, `backlog sync` reconciles the backlog, while `audit snapshot` and `curate-bg` check whether background runs are due.
Commands being called does not mean every background job actually runs or completes.

### What do subagents and workers receive?

A **subagent** is a child agent created by the current session.
On Claude Code, `SubagentStart` sends project rules and the project skill catalog according to the subagent's own switches, then runs the `subagent-start` guard.
Claude Code global rules arrive through the CLI's rules link.
On opencode, the child session receives the subagent group including global rules, project rules and project skills, plus the `subagent-start` guard once.
On agy, an `invoke_subagent` child is detected at `SessionStart` and receives the subagent group (global rules, project rules and project skills) without background jobs or the `subagent-start` guard.

Orca can open a **worker** in a separate session to execute work.
When the role map identifies a worker, the worker receives the rules and skills groups instead of the main session's context set, and skips jobs such as stub writing and background curate.
The `lead` role receives the main session's context and background jobs.
If no role map is found, the system may fall back to `main` mode, so the session can receive more context than expected.
Check which role is being identified with `node bin/bank.mjs context role`.

### Turning context on, off, and checking it

`node bin/bank.mjs context status` shows which groups are on or off.
Use `node bin/bank.mjs context off <name>` or `node bin/bank.mjs context on <name>` to change the main session's groups.
Add `--subagent` to change a subagent's own switches.
Without a name, the command flips every switchable group in the selected scope.

The main session can toggle `rules`, `index` and `skills`.
Subagents can toggle `rules` and `skills`.
`glossary` and `protocol` have no switches here.
Changes take effect at the next session start, `/clear` or `/compact`, or the next subagent creation.
The switches do not turn off Claude Code global rules, or global, framework and system skills in the CLI's skills directory.

## How are context limits handled?

Two kinds of limits, measured in different units:

- **Context output limit:** counted in characters or lines, applied when the bank builds each part of the session-start context.
- **Session size warning:** counted in tokens of the running conversation, unrelated to the total characters of the session-start parts.

The numbers below are defaults in `config/defaults.json`; change them via the environment variables documented there.

### When building session-start context

```mermaid
flowchart TD
    A["Build session-start context"] --> B{"Which part is too large?"}
    B -->|"rules"| C["Keep rules whole<br/>list the paths of the remaining rules"]
    B -->|"skills"| E["Drop the last entries<br/>note the number of unlisted entries"]
    B -->|"Claude Code subagent"| F["If the total hits the threshold<br/>drop skills, keep rules"]
```

| Part | Default threshold | At the threshold |
|---|---|---|
| `rules` | `20,000` characters | Never cuts in the middle of a rule; rules that do not fit are listed by path so the agent can read on. |
| `rules --global` | Does not use the `rules` threshold | Not applicable. |
| `skills` | Warning at `16,000` characters (`80%` of `20,000` in `context.slice_max_chars`); no entry-count cap | Drops the last entries, with a line reporting how many were dropped. |
| `index` | None | Not applicable; see the note below the table. |
| Claude Code subagent | `20,000` characters for project rules and project learned skills together | Drops skills, sends rules only, reports on stderr. |

The `rules` threshold is not an absolute guarantee: the path list of remaining rules still takes room.
The subagent threshold counts only what the bank injects: project rules and project learned skills.
Claude Code global rules and skills in the CLI's skills directory are loaded by Claude Code itself and do not pass through this threshold.

`index` is no longer injected automatically at session start (except in the agy adapter) and has no collapse logic or line cap.
`bank context index` returns all rows, and `bank check` excludes `index` from bounds checks.
When the agent needs to browse the note index, it uses `bank search --index` (see `prompts/protocol/protocol.md`).

`bank check` warns when the total session-start context is large and checks the size of individual parts, but this warning does not itself stop the context from being loaded.
See results with `node bin/bank.mjs check`.

### When the session runs long

By default `context-check` warns at `185,000` tokens and asks the agent to write the log, then suggests the user run `/handoff` and `/clear`.
This is the bank's configurable warning threshold, not the model's context limit.
Claude Code reads the input and cache input of the latest model call in the transcript; if the transcript lacks it or is unreadable, that check does not warn.
On Claude Code, `UserPromptSubmit` checks when a prompt is submitted, `PreCompact` also runs `context-check`, and `Stop` is conditional and uses a flag to avoid repeated warnings at `Stop`.
On opencode, the adapter takes tokens from the nearest step, checks when a turn completes, and holds the prompt for the next context call.

By default after every `10` counted user turns, if the project has no real log written since the counting began, the agent receives a log-writing prompt once a decision is settled or work completes.
A stub does not count as a real log in this check.
Identified Orca workers skip `context-check`.

### When the conversation is compacted

**Compaction** is the CLI summarizing conversation history to free context.
Before compaction on Claude Code, the hook calls `log-stub`, clears the old context warning flag, records the compaction marker, and asks the summary to drop pre-compaction token warnings.
The `pre-compact` guard is also called and can block according to its configuration.
After compaction, the `compact` matcher registers a reload of the session-start context groups.
The adapter spec notes that host behavior when Claude Code compacts on its own still needs a current live probe before relying on it.

## What can a Guard do?

A **Guard** is a check that runs at a moment in the session.
A guard can put guidance into context or block an action with a reason.
A message does not mean the action was blocked.
Moments include prompt submit, before tool, after tool, subagent creation and before compaction, depending on CLI support.
How guards decide and their failure branches are on the [Guards](guards.md) page.

The built-in guards in the framework are:

| Moment | Guard | What you see |
|---|---|---|
| Before the `Bash` tool | `git-guard` | Blocks branch changes at the main checkout. Blocks pushing a branch whose PR has merged without an open PR. |
| Before the `Bash` tool | `git-guard` on worktree creation | If the branch has no backlog item attached, only a reminder, no block. |
| Before the `Agent` tool (Claude Code) | `agent-isolation` | Strips the `isolation` field in identified cases to avoid nested worktrees. |
| After a successful tool | the `after-tool` guards | Can put next-step guidance into context. |

Commands to inspect guards:

- `node bin/bank.mjs guard list` lists guards and their activity signals.
- `node bin/bank.mjs guard show <id>` shows one guard.

When a guard or the adapter fails or times out, that check usually does not block the action.
Another guard can still block.
This does not guarantee every system error lets the action through: a missing or broken `config/defaults.json` makes the CLI exit 1, even with hooks (`docs/spec/memory/README.md`, section `Code versus intent`).
Hooks do not replace the user's authority with an `allow` decision.

## What does the bank store when the session closes?

A **stub** is a structured record built from the transcript.
Stubs make sessions findable again and provide signals for [curate](curate.md).
A stub is not a log written by the agent.

| A stub has | A stub does not have |
|---|---|
| User words with secrets filtered out. | The assistant's answers. |
| File paths, tools and rejected commands. | |
| Error signals. | |

```mermaid
flowchart TD
    A["Session ends"] --> B["log-stub writes the stub"]
    B --> C["log-stub stamps the real log<br/>closed, session, cwd"]
    C --> D["sync --bg syncs the bank in the background"]
    X["Session stopped abruptly"] -.-> S["Next open: log-sweep<br/>backs up qualifying sessions"]
```

On Claude Code, `SessionEnd` runs in the following order.

1. `log-stub` writes the stub. The stub may already have been updated earlier at compaction.
2. `log-stub` stamps the real log. For session logs written via `Write` or `Edit`, it adds `closed:`, `session:` and `cwd:`. Logs found through Bash or by heading do not get `closed:`.
3. `sync --bg` syncs the bank in the background.

Read more about the [memory bank](memory-bank.md).

### When the session stops abruptly

If the process stops before the end event, `log-sweep` on the next open may back up qualifying sessions.
By default the sweep considers sessions from the last `7` days, at most `20` sessions per run.
Sessions still alive or already closed are not processed again.

### When is there no stub?

- The bank is missing or the project cannot be determined.
- The session has no valid user text.
- The cwd is inside a temporary directory while the bank is not.
- The session is an identified worker.

## What differs between CLIs?

| Topic | Claude Code | opencode | agy |
|---|---|---|---|
| Session start | `SessionStart`; `resume` and `fork` only call the dynamic group | Context is gathered and cached per session; session lookup errors fall back to a fallback directory and retry; that call skips backlog sync, curate and audit | `SessionStart` loads context; does not run with `--resume` |
| Subagents | `SubagentStart` loads context and guard | Child receives reduced context and guard at first context | No `SubagentStart`; child is detected at `SessionStart` by empty `lastUserInput` and transcript, receives the subagent group (global rules, project rules, project skills) with no `subagent-start` guard or background jobs, and runs `ledger-hook` only at `Stop` |
| Prompt and tools | Guards at prompt, before and after tool | Guards at prompt, before and after tool; a prompt block error may not show a clear reason; empty or missing prompts run no guard; the before-tool block verdict is cached and deny is set via `permission.evaluate` | Prompt guard only at `PreInvocation` number 0; no inject channel before or after tool |
| Compaction | Writes stub, clears warnings, runs guard before compaction | Clears context cache and warnings, writes stub; does not run the `pre-compact` guard | No `PreCompact` |
| Session end | `SessionEnd` writes the stub then syncs | Writes the stub at turn end and compacts; at shutdown writes the ending stub then syncs | `Stop` calls `log-stub` and sync; `Stop` is not equivalent to process exit |

Under Orca's open command, agy may fail to receive bank context because waiting on the role map exceeds the adapter's timeout.
The `cheap` preset by default assigns implementer, reviewer, thinker and researcher to agy, so a dispatched worker may receive the main session's full context set or nothing (`docs/spec/memory/role-context.md`, section Code versus intent).

For agy, `Stop` can occur at the end of every interaction turn while the process is still alive, and does not occur on the headless `denied_actions` branch.
The adapter uses the process's alive state to help determine the session has ended, rather than treating every `Stop` as session end.
The adapter currently has a branch that reads the agy transcript and calls `log-stub` at `Stop`; the concrete outcome still depends on the transcript and the stub-writing conditions.
Details of agy's events and limits are in `adapters/agy/README.md`.

## When context is missing or results are absent

- **The bank is missing.** The context hook commands usually inject no bank content and the session continues; `context rules` reports `NO_BANK` on stderr.
- **A switch is off.** `context status` shows which part is off; turn it back on and wait for the corresponding load.
- **Outside a Git project.** Project rules and skills have no project to load; `index` can still bring the global part.
- **A file is unreadable.** The file is skipped, possibly with a stderr message; other files are still processed.
- **A context sub command errors.** The line `bank: context <sub> failed: <msg>` is injected into context in place of that part's content.
- **No role map found.** The session may fall back to `main`; use `context role` to check the current role.
- **Background jobs fail or do not run.** The session continues; check curate or sync messages and run `bank check` for related warnings.

## Sources and scope

`docs/spec/memory/README.md` owns the definitions of the context parts, log, stub and sync.
`docs/spec/memory/adapters.md` describes the events, failure branches and parity across CLIs.
`docs/spec/memory/role-context.md` describes context by role.
Claude Code event configuration lives at `hooks/hooks.json`, and defaults live at `config/defaults.json`.
Actual behavior depends on CLI version, configuration and bank data; this page does not claim every branch has been live-probed.
