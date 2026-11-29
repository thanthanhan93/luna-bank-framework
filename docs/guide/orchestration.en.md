# Orchestration and Orca

Orchestration is how work is split across agents and results are brought back to a coordinating session.
Orca starts workers, passes messages and tracks tasks.
You hand goals to the coordinating session, receive results, and decide the things that need your authority, such as approving a PR merge.

## A work cycle at a glance

```mermaid
flowchart TD
    owner["You hand over a goal"] --> dispatcher["Dispatcher session<br/>Splits the work and tracks it"]
    dispatcher --> worker["Worker performs the task"]
    worker --> result{"Result"}
    result -->|"Needs a decision"| question["Ask the dispatcher session"]
    question --> dispatcher
    result -->|"Change needs review"| review["Independent reviewer checks"]
    review -->|"Needs fixes"| worker
    review -->|"Passes"| report["Report results and evidence"]
    result -->|"Research or lookup"| report
    report --> owner
```

This is the common flow.
Not every task edits code, has a PR, or needs a separate lead.
Orca returns results to the dispatcher session; that session still has to read the results and check the evidence before reporting to you.

## When does work go through Orca?

| Situation | What happens |
|---|---|
| You ask to use Orca or a specific agent. | The dispatcher session hands the work to Orca workers and receives results back. |
| You want changes split in parallel across agents, worktrees or branches. | The dispatcher session hands work through Orca, one worker per part. |
| Search, reading or research in the current workspace, and you did not ask for Orca or a specific agent. | The work can run as subagents in the session. |
| You only want to hand off to another chat and do not need results back. | That is a workspace handoff, not a round of waiting for workers to report. |

So within one piece of work you can see both subagents in the session and Orca workers taking part.

## Who does what?

| Role | What you can expect |
|---|---|
| You | Hand over goals, answer decisions as needed, and approve each PR before merge. |
| Dispatcher session | Splits work, hands out tasks, tracks results, and asks you when it cannot decide within the granted authority. |
| Lead | When a backlog item has a lead, the lead coordinates the item's work, reviews results and opens the PR; the lead does not merge. The lead only edits the backlog item, the session log, merges each child worktree branch into the item branch and removes the child worktree, and merges the default branch into the item branch; for an item too small, or when `worker-start` fails, the lead asks the dispatcher session instead of coding itself. |
| Brainstormer | Asks you until the goal has a finish line that can be checked true or false, writes the backlog item and hands it to the dispatcher session when you ask. Creates no worktree, edits no repo file, starts no worker. |
| Worker | Performs the assigned task and reports results or errors. A worker can be an implementer, reviewer, researcher or another role. |
| Reviewer | Compares the change against the goal and reports what needs fixing. The reviewer of an implementer's change must be independent of the writer. |

One agent can also orchestrate other workers.
For example, your session hands an item to a lead, and the lead then hands implementation and review to workers.
A backlog item tracks the work; a worktree is a separate checkout holding the changes on the item's branch.

## What do you see while it runs?

You do not receive every internal message between agents.
The dispatcher session reports to you at these milestones.

| Milestone | What you see |
|---|---|
| Handoff | The dispatcher session says how the work was split into tasks and which roles they went to. |
| Decision needed | A question or blocker reaches you only when it falls outside the goals and authority granted. |
| Review | The implementer's change is checked by an independent reviewer before completion is reported or a PR opens. |
| Result | A report with results, evidence and remaining blockers. For a PR, the report has the PR path, verdict, head SHA and session log. |
| Merge | You approve each PR individually before merge. |

A **run** is one round of orchestration.
Within a run, each **task** is a piece of work to do; a **dispatch** is one handoff of a task to a worker.
A task can be handed out again, so task and dispatch are not always one-to-one.

### A worker asks or reports results

```mermaid
sequenceDiagram
    participant W as Worker
    participant D as Dispatcher session
    participant U as You
    W->>D: Ask, end turn
    alt Within the goal and granted authority
        D->>W: Reply, Orca wakes the worker
    else Needs your decision
        D->>U: Forward the question
        U->>D: Decision
        D->>W: Reply
    end
    W->>D: worker_done with result or error
    D->>D: Read the report, continue or fix
```

- **A worker asks.** The worker sends its question to the dispatcher session and ends its current turn. Orca wakes the worker when an answer exists.
- **The dispatcher session replies** if the answer stays within the goals and authority granted. If your decision is needed, the session asks you.
- **A worker finishes.** The worker sends `worker_done` with a result or an error. A failure report does not count as success.
- **After a report.** The dispatcher session reads the report and may ask for more work or a fix.

### Changes get reviewed

1. A reviewer independent of the writer checks the implementer's change.
2. If the review asks for fixes, the work goes back to fixing and is checked again.
3. After two failing reviews, the playbook moves implementation to an escalation model.
4. When there is a PR, the dispatcher session checks the lead's report. A lead missing the session log path is rejected and must record the log and report again.

### What does the dispatcher session do behind the scenes?

This section helps you understand why results have the shape above.
You do not need to do anything here.

- **Parallel runs.** Independent tasks run at the same time. Dependent tasks wait for their predecessor, and Orca reports tasks as ready.
- **Separate worktrees.** When several workers edit the same files, each worker gets its own worktree to avoid overwriting each other.
- **Create the run first.** `run-create` must succeed before the first `worker-start`, because a run that failed to create but still started workers produces duplicate workers.
- **Choosing effort.** The dispatcher session picks effort per unit, records a `DEFAULT:` comment on the backlog item, and summarizes those comments once in the final report.
- **Automatic role registration.** `bank ledger-hook` writes the terminal role from the `Read .../prompts/agents/<role>.md` line in the spec right after `worker-start`. That role decides which context the worker receives and how audits attribute the session.
- **Warnings with `agy`.** The default preset assigns many roles to `agy`, so a worker under Orca may receive either the full context set or nothing.
- **Knowing who runs what.** To say which agent or model runs a unit, the dispatcher session reads `worker.startOptions.launch.effective`, not memory.
- **Follow-up work on a Claude dispatch.** The dispatcher session does not use `orca orchestration send`, because that command reopens the Claude session and does not accept model flags.

## How a dispatch joins to a session

Each Orca worker launch follows a four-link join chain so the new session gets the right role, the right context, and accurate audit attribution.

```mermaid
flowchart LR
    spec["worker-start spec<br/>with prompts/agents/&lt;role&gt;.md"] --> guard{"Guard orca-worker-role"}
    guard -->|"Missing role"| block["Blocked before launch"]
    guard -->|"Valid"| ledger["Action ledger<br/>dispatch row"]
    ledger --> handle["Terminal handle<br/>ORCA_TERMINAL_HANDLE"]
    handle --> rolemap["Role-map<br/>.cache/role-map/&lt;handle&gt;.json"]
    rolemap --> start{"SessionStart lookup"}
    start -->|"Hit"| mark["Mark session_id and role<br/>.cache/role-map-worker-sessions"]
    start -->|"Miss after 5 s"| failopen["Log miss, fail open to main"]
```

### Who writes each link?

- **Dispatch row in the action ledger and terminal handle.** On `PostToolUse` of `orca orchestration worker-start`, `bank ledger-hook` reads the `Read .../prompts/agents/<role>.md` line from the spec, resolves `ORCA_TERMINAL_HANDLE` from the command output (or calls `orca orchestration worker-show` if the output omits it), and appends a `dispatch` row to `work/<project>/ledger/<YYYY-MM>.jsonl`.
- **Role-map entry (`.cache/role-map/<handle>.json`).** In the same hook call, `bank ledger-hook` writes `.cache/role-map/<handle>.json` for that terminal handle. Agents no longer run `bank role-register` from a prompt; that command stays only for manual use.
- **`session_id` marking (`.cache/role-map-worker-sessions`).** When the worker session starts, `SessionStart` reads `ORCA_TERMINAL_HANDLE`, looks up `.cache/role-map/<handle>.json`, and records `<session_id>` with `<role>` in `.cache/role-map-worker-sessions` for every registered role including `lead`. From there, `lead` keeps the full main context and still writes logs, while worker roles (`implementer`, `reviewer`, `researcher`, `thinker`, `dumbee`) switch to subagent context and skip stubs and logs.

### Where can the chain break?

- **Role-less spec.** The `orca-worker-role` guard (`PreToolUse` on `Bash`) blocks `orca orchestration worker-start` before launch if the spec lacks a valid `prompts/agents/<role>.md` line (unless the command passes `--task` or `--retry-of` with no spec).
- **Role-map miss at `SessionStart`.** If `.cache/role-map/<handle>.json` does not exist when the worker starts (such as a manual launch or a delayed hook write), `SessionStart` polls for up to 5 s (`BANK_ROLE_MAP_WAIT_MS` when `ORCA_AGENT_LAUNCH` is set). After 5 s with no entry, it logs the miss to `.cache/role-map-misses.jsonl`, fails open to `main` context, and writes no `session_id` entry to `.cache/role-map-worker-sessions`.
- **Current limit on `agy`.** The `agy` adapter already splits Orca worker context via `context role` at `SessionStart` (delivering `rules` and `skills`), extends the adapter timeout by `role_map_wait_ms` when `ORCA_AGENT_LAUNCH` is set, and injects the subagent group (`context subagent --cli agy`) into `invoke_subagent` children at `SessionStart`, though without a `SubagentStart` event the `subagent-start` guard does not run. Its `PostToolUse` payload also omits `tool_response`, so `worker-start` and `pr:open` calls originated from `agy` cannot parse `dispatchId` or PR numbers for the ledger or role-map (`docs/spec/memory/adapters.md`).

## A backlog item through its whole life

Each item has one lead and its own worktree; each merge needs your approval for that PR alone.
The table below lists the steps in time order, under the default `cheap` preset.

| # | Who | What happens | Item status |
|---|---|---|---|
| 1 | Brainstormer | Clarifies the goal and writes an item with an `Intent` (a finish line that can be checked true or false). | `ready` |
| 2 | Brainstormer | Hands the item to the dispatcher session when you ask. You can also hand it over directly. | `ready` |
| 3 | Dispatcher session | Reads the item, creates a worktree from `origin/main`, records the item-to-branch link (`claim`). | `ready` |
| 4 | Dispatcher session | Creates the run, starts the lead, registers the lead's role. | `running` |
| 5 | Lead | Splits the item into units, writes a brief and hands each unit to an implementer. | `running` |
| 6 | Implementer, then reviewer | The implementer writes the test and code; an independent reviewer checks the commit range. | `running` |
| 7 | Lead | Merges `origin/main` into the branch, opens the PR, writes the session log, sends `worker_done`. | `running`, then `review` |
| 8 | Dispatcher session | Reads `worker_done`, sets `review`, reconciles lanes against open PRs. | `review` |
| 9 | Dispatcher session | Reports merge-ready PRs to you; an item waiting on you is set to `blocked` with a reason. | `blocked` |
| 10 | You | Approve and merge each PR; `backlog sync` closes the item. | `done` |

```mermaid
stateDiagram-v2
    [*] --> ready: brainstormer writes the item
    ready --> running: dispatcher claims, hands to lead
    running --> review: PR opened
    running --> blocked: waiting on your decision
    review --> blocked: waiting on your approval
    review --> done: PR merged, backlog sync
    done --> [*]
```

Three things to keep in mind when reading the table:

- Before the PR opens, the item stays `running` while the reviewer asks for fixes and the implementer redoes them.
- No prompt defines a backward move from `review` to `running`, or from `blocked` to its earlier status. The code in `bin/feature/backlog.mjs` does not block one (lines 205-252 read, rest of the file not read).
- Only the dispatcher session runs `backlog status`. Other sessions write `backlog comment`.

??? note "Step 3: creating the worktree and `claim` are two separate things"
    The dispatcher session first runs `git worktree add .worktrees/<id> -b <id> origin/main`, then `bank backlog claim <id> --branch <id> --checkout <git-common-dir>` from the main checkout.
    `claim` only writes a link file (`<id>.claim`) holding the branch name, the absolute path of the git common dir and a timestamp; it neither creates nor switches a checkout.
    `git-common-dir` is the shared `.git` directory: the main checkout and every worktree point to it, so it identifies the repo.
    The dispatcher session must pass `--branch` and `--checkout` because the main checkout refuses a `claim` without flags. Running it again changes nothing, and an item already claimed by someone else prints `taken by`.
    `bank backlog list` uses this link to flag `[drift: ...]` when `status:` disagrees with the PR or the worktree.
    Do not use Orca `new-top-level` to make the workspace: it checks out at the repo root and leaves an empty folder behind.
    The order claim-before-`worker-start` is inferred from where the playbook places `--worktree`; no line states it directly.

??? note "Step 4: starting the lead"
    `orca orchestration run-create` must succeed before the first `worker-start`.
    The lead's spec starts with `Read <worker-md> before anything else.`, then `/lead <id>`; `<worker-md>` must be an absolute path that exists, and `prompts/commands/lead/SKILL.md` owns the lead workflow.
    After `worker-start`, `bank ledger-hook` registers the terminal's role as `lead` from the `/lead <id>` line or a `prompts/commands/lead/SKILL.md` reference in the spec (when no `prompts/agents/<role>.md` line is present); `bank role-register --role lead --item <id>` stays as the manual command for when the hook did not run.
    The lead runs claude's `role-lead` model with no `--effort`. Each item has exactly one lead.

??? note "Step 6: the review loop and escalation"
    The reviewer is always someone other than the writer, and receives the commit range as resolved SHAs (`<base-sha>..<head-sha>`, never branch names).
    A unit that fails review twice reruns its implementer on the `escalation` row of the model table (`agy`, `gemini-4-argon`).
    The reviewer returns `VERDICT: APPROVE`, `CHANGES` or `REJECT`: `CHANGES` means fix within the chosen approach, `REJECT` means the approach cannot meet the goal.

??? note "Steps 7 and 8: `worker_done` and reconciling"
    The lead's `worker_done` body holds the PR URL, verdict, pinned head SHA and session log path.
    A missing log path makes the dispatcher session reject the report and send the lead back to write the log.
    On each `worker_done` that opens or updates a PR, the dispatcher session sets `review` in that same turn, and only after the PR exists.
    On each check it compares `bank backlog list` with `gh-axi pr list`: a `running` item whose PR is open becomes `review`; a `ready` item that has a link and an active owner becomes `running`.

??? note "Steps 9 and 10: waiting on you, and merge"
    When a batch settles, the dispatcher session sends you one report with the merge-ready PRs and every default it chose (`DEFAULT:` comments on the item).
    If `origin/main` moves before merge, the branch is updated with `git fetch` and a merge of `origin/main` in an Orca worker; never a rebase.
    One approval covers one PR only.
    To close an item by hand with `backlog done`, run `git fetch` and confirm `origin/main` contains the commit.

## How does the system decide?

This part helps you follow an agent when it says "running on `agy`", "escalating" or "switching account".
Each section answers a question you may meet.

### Which CLI runs this?

Stop at the first step that matches:

1. You named a CLI or model: use that CLI. An id of the form `provider/model` runs on `opencode`.
2. A multi-CLI run (dispatcher session, lead, or you asked for several CLIs): take the role's column in the preset. An `agy` cell for a task that writes the bank moves to `opencode`.
3. Otherwise: the CLI of the current session.

| Preset | lead | implementer | reviewer | thinker | researcher |
|---|---|---|---|---|---|
| `cheap` (default) | claude | agy | agy | agy | agy |
| `cross-family` | claude | opencode | agy | claude | agy |
| `claude-only` | claude | claude | claude | claude | claude |

A preset is soft guidance for the Orca playbook; no code enforces it.

### Subagent or Orca worker?

| Case | Runs as |
|---|---|
| Target CLI is the session's CLI | Subagent in the session |
| Target CLI is another CLI | Orca worker, even where a playbook says "subagent"; never a bare CLI such as `opencode run` from a shell |
| An item's lead | Its own Orca session, one lead per item |
| `no-comments`, `/thermos` | Always in the session |

The lead must be an Orca worker because the `no-nested-subagent` rule stops a subagent from spawning more subagents.

### Where do model and effort come from?

The model table lives in one place, `prompts/pstack/models.md`; other files point to it.
A cell holds only the model name. **The dispatcher session picks effort per unit**, starting from `medium`.
A model you name wins over the table; effort never goes above the top of the target CLI's ladder.

| Role | claude | opencode | agy |
|---|---|---|---|
| Implementer: feature, refactoring | sonnet | `jet-executor/glm-5p3-flash` | `gemini-4-hydrogen` |
| Implementer: bug-fix, perf-issue | opus | `jet-executor/glm-5p3` | `gemini-4-neon` |
| Reviewer | opus | `jet-executor/glm-5p3` | `gemini-4-neon` |
| Escalation (two failed reviews) | - | - | `gemini-4-argon` |

=== "claude"

    Flags: `--agent claude --model <model> --effort <level>`.
    Effort ladder: low, medium, high, xhigh, max.

=== "opencode"

    Flags: `--agent opencode --model <provider/model>`, no `--effort`, no default `#variant`.
    Effort ladder: low, high, max (through `#variant`).

=== "agy"

    Flags: `--agent antigravity --model <base>-<level>`; the effort lives in the name suffix.
    Effort ladder: low, medium, high, xhigh. `agy models` lists the full ids.

### What happens when `agy` runs out of quota?

The dispatcher session switches account itself, without asking you:

1. Run `orca account list --json` and read `session.usedPercent` (5 hours) and `weekly.usedPercent`.
2. Pick the account with the lowest 5-hour usage, weekly usage below 90, and that is not the account that hit the limit.
3. Run `orca account select --agent antigravity --account <id>`, then list again to confirm the account is active.
4. Rerun the same unit on `agy`, same model and worktree. A running worker keeps the old account.
5. Record one item comment `DEFAULT: switched agy account ...`; you confirm it in the final report.

### How does it know which model ran?

The dispatcher session reads `worker.startOptions.launch.effective` (`agent`, `model`, `effort`) from `worker-show --dispatch <id> --full --json`, not from memory.
`worker-list` omits `model` for `agy` dispatches.

## If work is interrupted

| Situation | What you can expect |
|---|---|
| A worker needs your decision | The dispatcher session forwards the question or blocker to you, then continues by the answer. |
| A worker reports an error | The dispatcher session reads the error and decides the next step within the granted scope, or reports to you when needed. |
| A worker stops without reporting done | Orca may send an escalation. The dispatcher session checks the status before guiding further, retrying or reporting to you. |
| Timeout or `unverifiable` status | There is not enough evidence to conclude the worker exited. The dispatcher session does not reclaim or rerun on silence alone. |
| A worker cannot start | The dispatcher session reads the failing stage and guides recovery before retrying. After three failed starts in the same retry chain, the retry is blocked automatically. |
| `agy` out of quota or an account-switch error | Per the project playbook, the dispatcher picks an eligible account, confirms it is active, and restarts the same unit on the same worktree. A running worker keeps its old account. |
| A review fails | The reviewer states the problems; the implementation is fixed and reviewed again. After two failures, the playbook moves to an escalation model. |
| You want a follow-up (merge main, rerun checks) on an existing worktree | Start a new `agy` worker. Do not use `send` on a Claude dispatch: it reopens the Claude session and accepts no model flag. |
| `run-create` fails | Stop. Do not `worker-start` while the run is not created, because that duplicates workers. |
| A lead is stuck or failed | Replace it with a fresh Orca worker on the same worktree. Track the owner by `dispatchId`, `taskId` and worktree path. |
| A lead reports the item too small, or `worker-start` fails | The lead asks the dispatcher session with `ask` and stops; it never codes the unit. |
| An empty folder is left at the repo root after dispatch | Caused by `new-top-level`. Delete it by hand and create the worktree first next time. |
| `origin/main` moves before merge | Merge `origin/main` into the branch in an Orca worker, never a rebase. |

## Where are results kept?

- A **backlog item** holds the status, Todo entries and comments of long-running work. When a worker starts, the dispatcher moves the item to `running`; after the PR opens, to `review`.
- **Worktrees and branches** hold the item's changes while work goes on.
- The **session log** holds context and results for continuing or handing over.
- The **PR** is where changes are viewed and reviewed before you decide on merge.

When waiting for your approval or choice, the dispatcher moves the item to `blocked` and records what is being waited on.
After merge, `backlog sync` closes the item per the protocol.
See also [Backlog and Kanban](backlog.md) for the lanes and how items are tracked.

## Tracking progress

- `orca orchestration worker-list` lists workers and their status.
- `bank backlog show <id>` shows an item, its Todo entries and recorded progress.
- `bank backlog list` shows items by lane.
- A PR report states the PR path, verdict, head SHA and session log.

Orca wakes the dispatcher session when a notification arrives; the session does not need to run a waiting loop.
The Orca commands here use the `orca` executable; the orchestration skill specifies how to pick the right executable for the environment.

## Sources

- Conditions for using Orca, communication, workers and safety: the binary's guide via `orca skills get orchestration`.
- Dependent tasks: `orca skills get orchestration --reference references/coordinator-loop.md`.
- Worktrees, review, quota and reporting: `prompts/pstack/orca.md`.
- Presets and CLI routing: `prompts/protocol/dispatch.md`; models: `prompts/pstack/models.md`.
- Role-map join chain, per-role context and role-less spec guard: `docs/spec/memory/role-context.md`, `guards/global/orca-worker-role/GUARD.md`.
- Backlog status and merge authority: `prompts/pstack/bank.md`, `prompts/protocol/kanban.md`.
- Roles: `prompts/commands/lead/SKILL.md`, `prompts/agents/implementer.md`, `prompts/agents/reviewer.md`, `prompts/agents/researcher.md`.
- Brainstormer and dispatcher: `prompts/commands/brainstormer/SKILL.md`, `prompts/commands/dispatcher/SKILL.md`.
- CLI choice, presets and models: `prompts/protocol/dispatch.md`, `prompts/pstack/models.md`.
- Item link: `prompts/protocol/backlog.md`; verified behavior: `docs/spec/orchestrate/README.md`.
