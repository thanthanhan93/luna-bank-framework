# Hooks and the session lifecycle

!!! abstract "10-second summary"
    A **hook** is a command that runs automatically when the CLI emits an event (`SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PreCompact`, `SessionEnd`).
    Hooks inject **context** from the bank into the session, call **guards** (checks declared in the bank) to remind or block actions, and record **stubs** and traces for [curate](curate.md) to process later.
    Claude Code event configuration lives in `hooks/hooks.json`, and parity across Claude Code, opencode, and agy is specified in `docs/spec/memory/adapters.md`.

## Main parts

During a session, hooks and adapters coordinate across five groups of work:

<div class="grid cards" markdown>

-   :material-login:{ .lg } **Session-start context (`SessionStart`, `SubagentStart`)**

    ---

    Loads `glossary`, `protocol`, `rules`, `skills`, and `index` (agy still calls `index` at `SessionStart`).
    Actual output depends on the session open kind, context switches, and role (`main`, `subagent`, `worker`).

-   :material-cog-sync-outline:{ .lg } **Background jobs (`SessionStart`)**

    ---

    Runs `skills-sync --hook`, `log-sweep --bg`, `backlog sync --bg`, `audit snapshot --due --bg`, and `curate-bg --quiet`.
    Commands being invoked does not guarantee every job runs or completes.

-   :material-shield-check-outline:{ .lg } **Checks at a moment (`git-guard`, `agent-isolation`, `guard run`)**

    ---

    `git-guard` before `Bash` and `agent-isolation` before `Agent` are framework hooks; `guard run <moment>` (`prompt-submit`, `before-tool`, `after-tool`, `subagent-start`, `pre-compact`) runs the guards declared in the bank.

-   :material-gauge:{ .lg } **Session size check (`context-check`)**

    ---

    Warns at `185,000` tokens (asking for a log, `/handoff`, `/clear`) and reminds to write a log every `10` counted user turns without a real log.

-   :material-content-save-outline:{ .lg } **Tracing & Sync (`PreCompact`, `SessionEnd`, `PostToolUse`)**

    ---

    `log-stub` builds the session stub and stamps `closed:` on real logs; `ledger-hook` records after `Agent`/`Bash`; `sync --bg` syncs the bank in the background.

</div>

```mermaid
flowchart LR
    A["Open session<br/>Load context + background jobs"]:::event --> B["Do work<br/>Prompts, tools, subagents + guards"]:::guard
    B --> C{"Compact conversation?"}:::event
    C -->|"Yes"| D["log-stub + context-check<br/>+ reload after compaction"]:::bg
    D --> B
    C -->|"Not yet"| B
    B --> E["Close session<br/>log-stub + sync --bg"]:::bg
```

## What does the agent receive at session start?

**Context** is information injected from the bank for the agent to use while working.
Session-start content depends on the CLI, the session open kind, the context switches, and the data already in the bank.

```mermaid
flowchart TD
    A["SessionStart (Claude Code)"]:::event --> B{"Session open kind?"}:::event
    B -->|"startup, clear, compact"| C["glossary + protocol<br/>+ subagent-start guard"]:::context
    B -->|"resume, fork"| D["Do not reload the group above"]:::block
    C --> E["rules + skills"]:::context
    D --> E
    E --> F["Agent receives enabled parts<br/>that have data"]:::context
    A --> G["Background: skills-sync, log-sweep,<br/>backlog sync, audit, curate-bg"]:::bg
```

The diagram shows registered command groups and does not claim a completion order between hooks.
With `resume` or `fork`, `glossary` and `protocol` are not called again; on opencode, the adapter loads `glossary`, `protocol`, `rules`, and `skills` (only the agy adapter still includes `index` at `SessionStart`).

- **`glossary`**: explains terminology used in the bank.
- **`protocol`**: instructs the agent on using the bank and recording work.
- **`rules`**: rules applying to the project; on Claude Code, global rules load through `~/.claude/rules/bank` (not `context rules`), while opencode and agy call `context rules --global`.
- **`index`**: table of contents of project and global knowledge notes (not full note content).
- **`skills`**: project learned skill catalog with descriptions and paths for the agent to read when needed.

### Subagents, workers, and context switches

A **subagent** is a child agent created by the current session; Orca can also open a **worker** in a separate session.

- **Claude Code `SubagentStart`:** sends project rules and the project skill catalog per the subagent's switches, then runs the `subagent-start` guard (global rules arrive via the CLI's rules link).
- **opencode child:** receives the subagent group (global rules, project rules, project skills) plus the `subagent-start` guard once.
- **agy child:** `invoke_subagent` is detected at `SessionStart` and receives the subagent group (global rules, project rules, project skills) without background jobs or the `subagent-start` guard.
- **Orca worker and `lead`:** when the role map identifies a worker, it receives only rules and skills (skipping `log-stub` and `curate-bg`), while `lead` receives the main session's context and background jobs. If no role map is found, the system may fall back to `main` mode and inject more context than expected; check with `node bin/bank.mjs context role`.

=== "1. Check status (`context status`)"
    Run `node bin/bank.mjs context status` to see which groups are on or off for the main session and subagents.

=== "2. Toggle groups (`context off / on`)"
    Run `node bin/bank.mjs context off <name>` or `context on <name>` (add `--subagent` for child agents; omit `<name>` to flip all switchable groups in the selected scope).
    The main session can toggle `rules`, `index`, and `skills`; subagents can toggle `rules` and `skills`; `glossary` and `protocol` have no switches.

=== "3. When changes take effect"
    Changes take effect at the next session start, `/clear`, `/compact`, or next subagent creation.
    Switches do not turn off Claude Code global rules or global, framework, and system skills in the CLI's skills directory.

## How are context limits and compaction handled?

There are two kinds of limits, using defaults from `config/defaults.json`: **context output limits** (counted in characters when building session-start context) and **session size warnings** (counted in tokens of the running conversation).

```mermaid
flowchart TD
    A["Build session-start context"]:::event --> B{"Which part hits the threshold?"}:::event
    B -->|"rules (20,000 chars)"| C["Keep rules whole<br/>list remaining rule paths"]:::context
    B -->|"skills (warns at 16,000 chars)"| D["Drop last entries<br/>note count of unlisted entries"]:::context
    B -->|"Claude Code subagent (20,000 chars)"| E["Drop skills, keep rules<br/>report on stderr"]:::guard
```

| Part | Default threshold | At the threshold |
|---|---|---|
| `rules` | `20,000` characters | Never cuts mid-rule; remaining rules are listed by path (the path list still takes space). |
| `rules --global` | Does not use the `rules` threshold | Not applicable. |
| `skills` | Warning at `16,000` characters (`80%` of `20,000` in `context.slice_max_chars`); no entry-count cap | Drops the last entries and adds a line reporting how many were dropped. |
| `index` | None | Not auto-loaded at session start (except agy), no collapse logic; agents use `bank search --index` (`prompts/protocol/protocol.md`). |
| Claude Code subagent | `20,000` characters for project rules + project learned skills together | Drops skills, sends rules only, reports on stderr (global rules and CLI skills are loaded by Claude Code itself). |

`bank check` (`node bin/bank.mjs check`) warns when total session-start context is large and checks individual part sizes (excluding `index`), but this warning does not stop context from being loaded.

### Long sessions and compaction

- **Token-based `context-check`:** warns by default at `185,000` tokens (the bank's configurable threshold, not the model's context limit), asking the agent to write the log and suggesting `/handoff` and `/clear`. Claude Code reads input + cache input of the latest model call in the transcript (skipping if missing or unreadable) at `UserPromptSubmit`, `PreCompact`, and conditionally at `Stop` (using a flag to avoid repeat warnings); opencode checks at turn end and holds the prompt for the next call. An item lead has its own threshold (`context.lead_handoff_tokens`, `185,000` by default, env `BANK_CTX_LEAD_HANDOFF_TOKENS`): instead of `/handoff` and `/clear` it is told to finish its current unit and hand off to the dispatcher, it gets the warning once mid-turn at `PostToolUse` (its own calls, not its subagents'), and at `Stop` it is held for one more turn to do so if not yet warned.
- **Turn-based log reminder:** every `10` counted user turns without a real log modified since counting began, the agent receives a prompt to write the log once a decision settles or work finishes (a stub does not count as a real log). Identified Orca workers skip `context-check`.
- **Compaction (`PreCompact`):** on Claude Code, the hook calls `log-stub`, `context-check`, clears the old warning flag, records the compaction marker, asks the summary to drop pre-compaction token warnings, and runs the `pre-compact` guard (which can block). After compaction, the `compact` matcher reloads session-start context; the adapter spec notes host auto-compaction behavior still needs a current live probe before relying on it.

## What does each guard check and what does the agent see on block?

A **guard** is a check that runs at a session moment (`prompt-submit`, `before-tool`, `after-tool`, `subagent-start`, `pre-compact`, depending on CLI support).
A guard can inject guidance into context or block an action with a reason; a reminder does not mean the action was blocked.
Decision rules and failure branches are detailed on the [Guards](guards.md) page.

```mermaid
flowchart LR
    M["Session moment<br/>Prompt, PreToolUse, PostToolUse,<br/>SubagentStart, PreCompact"]:::event --> G["Checking hooks<br/>git-guard, agent-isolation,<br/>guard run (runs the guards)"]:::guard
    G -->|"Remind / guide"| I["Inject into context"]:::context
    G -->|"Rule violation"| B["Block with reason"]:::block
    G -.->|"Guard error / timeout"| F["Usually fails open<br/>(another guard can still block)"]:::bg
```

| Moment | Hook | What you see |
|---|---|---|
| Before `Bash` tool | `git-guard` | Blocks branch switches at the main checkout; blocks pushing a branch whose PR has merged without an open PR. |
| Before `Bash` tool (worktree creation) | `git-guard` | If the branch has no backlog item attached, reminds only without blocking. |
| Before `Agent` tool (Claude Code) | `agent-isolation` | Strips the `isolation` field in identified cases to avoid nested worktrees. |
| After a successful tool | `guard run after-tool` | `after-tool` guards can inject next-step guidance into context. |
| After `Agent|Bash` and at `SubagentStop` | `ledger-hook` | Writes the ledger; never blocks or reminds. |

Inspect guards with `node bin/bank.mjs guard list` (lists guards and activity signals) and `node bin/bank.mjs guard show <id>`.
`git-guard` and `agent-isolation` run at the same event but are framework hooks, so they do not appear in `guard list`.

??? info "What does each hook do, and which are not guards?"
    A **guard** is only a check declared in a bank `GUARD.md`; the `guard run <moment>` hook is the one place that reads and runs them.
    Every other hook is framework code and does not appear in `bank guard list`.

    | Group | Hook | What it does |
    |---|---|---|
    | Load context | `context glossary`, `protocol`, `rules`, `skills`, `subagent` | Put bank content into the session or subagent. |
    | Session warnings | `context-check` | Warn on tokens, nudge to write a log. |
    | Check at tool call | `git-guard`, `agent-isolation` | Block or remind on git operations; rewrite `Agent` input (never blocks). |
    | Record traces | `ledger-hook`, `log-stub`, `log-sweep` | Write ledger and logs; never block or remind. |
    | Background sync | `sync`, `backlog sync`, `skills-sync`, `audit snapshot`, `curate-bg` | Keep bank and cache current. |
    | Owner questions | `question-chat`, `question-close` | Parse chat answers; close questions when the session ends. |
    | Declared guards | `guard run <moment>` | Run the guards in the bank. |

!!! danger "Failure boundaries and user authority"
    When a guard or adapter fails or times out, that check usually does not block the action (though another guard can still block).
    However, a missing or broken `config/defaults.json` causes the CLI to exit `1`, even in hooks (`docs/spec/memory/README.md`, section `Code versus intent`).
    Hooks never replace the user's authority with an `allow` decision.

=== "1. Prompt submit (`UserPromptSubmit`)"
    Runs `context-check` and `guard run prompt-submit --cli claude`.
    If over `185,000` tokens or `10` turns without a log, a reminder is injected; the guard can block the prompt or add guidance.

=== "2. Before tool (`PreToolUse`)"
    For `Bash`, `git-guard` checks branch, push, and worktree operations; for `Agent`, `agent-isolation` strips `isolation` when it would nest worktrees; `guard run before-tool` runs next.
    If blocked, the agent receives the denial reason and the command does not execute.

=== "3. After tool (`PostToolUse`)"
    For `Agent|Bash`, `ledger-hook` updates the ledger; `guard run after-tool` can inject next-step guidance into the agent's context.

## What does the bank store on close, and what differs between CLIs?

A **stub** is a structured record built from the transcript to make sessions findable and provide signals for [curate](curate.md), not an agent-written log.
A stub stores secret-filtered user words, file paths, tools, rejected commands, and error signals; it does not store the assistant's answers.

```mermaid
flowchart TD
    A["Session ends (SessionEnd)"]:::event --> B["1. log-stub writes stub"]:::bg
    B --> C["2. log-stub stamps real log<br/>closed, session, cwd"]:::bg
    C --> D["3. sync --bg syncs bank"]:::bg
    X["Session stops abruptly"]:::block -.-> S["Next open: log-sweep<br/>last 7 days, max 20 sessions"]:::bg
```

On Claude Code, `SessionEnd` runs in order: `log-stub` writes the stub (possibly updated earlier at compaction) -> stamps `closed:`, `session:`, `cwd:` on logs written via `Write`/`Edit` (logs found via Bash or by heading do not get `closed:`) -> `sync --bg` syncs the bank in the background.
Read more about storage layout in [memory bank](memory-bank.md).

- **Abrupt stops:** `log-sweep` on the next session open backs up qualifying sessions from the last `7` days, up to `20` sessions per run (skipping live or already-closed sessions).
- **When no stub is written:** missing bank or undetermined project; session has no valid user text; `cwd` is in a temporary directory while the bank is not; or the session is an identified worker.

### What differs between CLIs? (CLI parity)

All three CLIs share the same bank commands but differ in the host events they expose (details in `docs/spec/memory/adapters.md`, `adapters/agy/README.md`, and `/overview/04-adapter-parity.html`):

| Topic | Claude Code | opencode | agy |
|---|---|---|---|
| Session start | `SessionStart`; `resume` and `fork` only call the dynamic group (`rules`, `skills`) | Gathers and caches context per session; session lookup errors fall back to a fallback directory and retry (skipping backlog sync, curate, audit) | `SessionStart` loads context (including `index`); does not run with `--resume` |
| Subagents | `SubagentStart` loads context and runs guard | Child receives reduced context and guard at first context | No `SubagentStart`; child detected at `SessionStart` via empty `lastUserInput` and transcript, receives subagent group, skips `subagent-start` guard and background jobs, runs `ledger-hook` only at `Stop` |
| Prompt and tools | Guards at prompt, before, and after tool | Guards at prompt, before, and after tool; prompt block error may lack clear reason; empty/missing prompts run no guard; before-tool block verdict is cached and deny is set via `permission.evaluate` | Prompt guard only at `PreInvocation` `0`; no inject channel before or after tool |
| Compaction | Writes stub, clears warnings, runs `pre-compact` guard | Clears context cache and warnings, writes stub; does not run `pre-compact` guard | No `PreCompact` |
| Session end | `SessionEnd` writes stub then syncs | Writes stub at turn end and compaction; at shutdown writes ending stub then syncs | `Stop` calls `log-stub` and sync; `Stop` is not equivalent to process exit |

!!! warning "Notes for Orca and agy"
    Under Orca's open command, agy may fail to receive bank context because waiting on the role map exceeds the adapter's timeout.
    The `cheap` preset by default assigns implementer, reviewer, thinker, and researcher to agy; a role whose CLI differs from the lead's runs as an Orca worker, which may receive the main session's full context set or nothing (`docs/spec/memory/role-context.md`, section `Code versus intent`).
    For agy, `Stop` can fire at the end of every interactive turn while the process is alive and does not fire on the headless `denied_actions` branch; the adapter uses process liveness to determine session end (details in `adapters/agy/README.md`).

### When context is missing or results are absent

??? info "Troubleshooting missing context, hook errors, and spec sources"
    - **Missing bank:** hooks usually inject no bank content and the session continues; `context rules` reports `NO_BANK` on stderr.
    - **Switch is off:** run `context status` to see which part is off, turn it back on, and wait for the next load.
    - **Outside a Git project:** project rules and skills have no project to load; `index` can still bring global entries.
    - **Unreadable file:** the file is skipped (possibly with a stderr message); other files are still processed.
    - **Context sub command errors:** the line `bank: context <sub> failed: <msg>` is injected into context in place of that part's content.
    - **No role map found:** the session may fall back to `main`; use `context role` to check the active role.
    - **Background jobs fail or do not run:** the session continues; check curate/sync messages and run `bank check`.

    **Sources and scope:** `docs/spec/memory/README.md` (definitions of context, log, stub, sync), `docs/spec/memory/adapters.md` (events, failure branches, parity), `docs/spec/memory/role-context.md` (role-based context), `hooks/hooks.json`, `config/defaults.json`. Actual behavior depends on CLI version, configuration, and bank data; this page does not claim every branch has been live-probed.

## Git hooks (`hooks/git/`)

Beyond CLI hooks, `bank setup` installs three git hooks from `hooks/git/` into the checkout's shared git hooks directory:

| Git hook | When it runs | What it does |
|---|---|---|
| `post-checkout` | Creating a new worktree (`$1` is zero SHA) | Copies `graphify-out/` from the main checkout when `meta.json` matches `HEAD`, or runs `graphify update`/`extract` and writes the `graphify-out/meta.json` stamp. |
| `post-commit` | After every `git commit` | Records the commit in the ledger via `bank ledger add --action commit` (fail-open). |
| `post-merge` | After every `git merge` | Records the merge via `bank ledger add --action merge` (fail-open), then runs `graphify extract` + `cluster-only` and updates `graphify-out/meta.json`. |

When the destination is absent or already our symlink, `bank setup` creates a direct symlink. When the destination is a real foreign hook file, setup preserves its existing content and appends a marked chain block (`bank-hook-chain-start` / `bank-hook-chain-end`) invoking the framework hook fail-open; a foreign symlink is reported as `conflict` for you to resolve before rerunning.

## Glossary

Hook
:   A command that runs automatically when the CLI emits a lifecycle event (such as `SessionStart`, `PreToolUse`, `SessionEnd`).

Context
:   Information extracted from the bank (`glossary`, `protocol`, `rules`, `skills`, `index`) injected into the session for the agent to work with.

Guard
:   A check running at session moments that can inject guidance into context or block an action with a reason.

Stub
:   A structured summary card built from the transcript at compaction or session end, used to find sessions and signal curate.

Compaction
:   The CLI process of summarizing conversation history to free context (`PreCompact` runs before it and the `compact` matcher reloads context after it).

Role map
:   A mapping of roles (such as `lead` or `worker`) that lets hooks and adapters pick the right context set and toggle background jobs.
