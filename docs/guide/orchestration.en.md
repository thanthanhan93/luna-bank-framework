# Orchestration and Orca

!!! abstract "10-second summary"
    Orchestration splits work across agents through **Orca**, routes messages via an asynchronous mailbox, and brings results back to a project bot (or coordinator session).
    Each handoff goes through an **exclusive worktree**, a **role-map join chain**, and an **independent review** before opening a PR for your one-by-one merge approval.
    Authoritative sources: `prompts/protocol/dispatch.md`, `prompts/bots/bot.md`, `prompts/commands/lead/SKILL.md`, `docs/spec/memory/role-context.md`, and `docs/spec/orchestrate/README.md`.

## Main parts

<div class="grid cards" markdown>

-   :material-account-tie:{ .lg } **You & Project bot (`prompts/bots/bot.md`)**

    ---

    You discuss goals, settle tickets, and approve each PR individually before merge.
    A project bot (rendered from `prompts/bots/bot.md` and `bank-bot.json` with name, repos, and preset) discusses scope, writes single-repo tickets, starts one lead per ticket in a terminal, and verifies PR, review verdict, and session log before reporting to you.

-   :material-identifier:{ .lg } **Run, Task & Dispatch IDs**

    ---

    A **run** is one round of orchestration; inside it are **tasks** (units of work), and each handoff of a task is a **dispatch** (`dispatchId`).
    A task can be re-dispatched multiple times, so `taskId` and `dispatchId` are not always one-to-one.

-   :material-email-outline:{ .lg } **Orca mail (`check`, `ask`, `send`)**

    ---

    Workers read mail with `check`, ask when stuck with `ask` (ending the turn to await wakeup), and finish once with `worker_done`.
    The coordinator (project bot or coordinator session) does not run a polling loop; Orca wakes it automatically when a notification arrives.

-   :material-source-branch:{ .lg } **Item lead (`/lead`)**

    ---

    Each backlog item has one **lead** running end to end in `.worktrees/<id>`, splitting units and hiring `implementer`, `reviewer`, and `researcher` as **in-session subagents** (no child Orca workers).
    The lead runs through `poteto-mode`, verifies checks itself, opens a PR (never merges), and sends `worker_done` back to the coordinator.

-   :material-folder-multiple-outline:{ .lg } **Worktrees & Backlog items**

    ---

    Each item gets an exclusive branch and worktree `.worktrees/<id>` off `origin/main`, linked to the item via `bank backlog claim`.
    The backlog item holds status (`ready`, `running`, `review`, `blocked`, `done`), Todo entries, and `DEFAULT:` comments.

-   :material-robot-outline:{ .lg } **Workers & Reviewers**

    ---

    Workers (`implementer`, `researcher`, `thinker`) execute assigned tasks and report results or errors.
    The reviewer is always independent of the writer; when a testable `Intent` needs clarifying before launching a lead, the project bot (`prompts/bots/bot.md`) discusses scope with you and writes the ticket (or hires `researcher`, `thinker`, `reviewer` for deep reading).

</div>

Not every piece of work goes through Orca: choosing between an Orca worker, an in-session subagent, or a workspace handoff depends on your request and file scope.

| Situation | Execution mode | Where results go |
|---|---|---|
| You ask to use Orca or a specific agent/CLI | Orca worker | Returned to the bot or coordinator to read and verify evidence |
| Splitting changes in parallel across agents, worktrees, or branches | Orca worker (exclusive worktree per part) | Merged into item branch or returned to the coordinator |
| Searching, reading, or researching in the current workspace (same CLI) | In-session subagent (`no-comments`, `/thermos` always in-session) | Returned directly in the session |
| Handing off to another chat with no results needed back | Workspace handoff | No `worker_done` round awaited |

## How does work get dispatched and come back?

The coordinator only starts workers after `orca orchestration run-create` succeeds.
Independent tasks run in parallel, while dependent tasks wait for their predecessor so Orca reports them ready.
Before reporting done or opening a PR, every `implementer` change goes through an **independent reviewer** checking a resolved commit SHA range (`<base-sha>..<head-sha>`).

```mermaid
flowchart TD
    O["You<br/>Hand over goal & approve PRs"]:::owner --> D["Coordinator<br/>run-create & pick effort"]:::dispatcher
    D --> W["Worker (implementer / researcher)<br/>Execute unit in worktree"]:::worker
    W -->|"Needs decision"| A["Ask & end turn"]:::dispatcher
    A -->|"Within authority"| D
    A -->|"Outside authority"| O
    W -->|"Research / lookup"| RPT["Report results & evidence"]:::dispatcher
    W -->|"Code change"| REV["Independent reviewer<br/>Check SHA range"]:::reviewer
    REV -->|"CHANGES / REJECT (1st fail)"| W
    REV -->|"2 failed reviews"| ESC["Escalation model<br/>(models.md escalation row)"]:::worker
    ESC --> REV
    REV -->|"APPROVE"| RPT
    RPT --> O
```

While running, you only receive updates at 5 milestones: **Handoff** (task split and roles), **Decision needed** (only outside granted authority), **Review** (independent check results), **Result** (evidence, PR URL, verdict, head SHA, session log), and **Merge** (individual approval per PR).

=== "1. Create worktree & claim"

    The coordinator runs one command from the repo's main checkout; it fetches, creates `.worktrees/<id>` on branch `<id>` off `origin/<default-branch>`, claims, assigns and sets `running`, then prints the absolute worktree path:

    ```sh
    bank backlog start <id> --assignee <agent>
    ```

    An item without a `key:` uses `<id>` for both the branch and the worktree name.

=== "2. Create run & worker-start"

    The coordinator creates the run first, confirms it succeeded, and only then calls `orca orchestration worker-start` per unit with real `<worker-md>` and `<role-md>` paths on disk.
    Effort is chosen per unit, the lead included (`medium` is a starting reference only), passed as `--effort`, and recorded as a `DEFAULT:` comment on the backlog item.

=== "3. Implement & review"

    The `implementer` writes tests and code in its assigned worktree.
    An independent reviewer receives `<base-sha>..<head-sha>` (never branch names) and returns `VERDICT: APPROVE`, `CHANGES` (fix within the chosen approach), or `REJECT` (approach cannot meet the goal).
    If a unit fails review twice, the playbook moves `implementer` to the `escalation` row of `prompts/pstack/models.md` on the implementer's CLI (claude: `opus`, opencode: `jet-general/claude-opus-5-6`, agy: `gemini-4-neon` at `high` effort).

=== "4. Verify & report"

    To state which agent or model actually ran a unit, the coordinator reads `worker.startOptions.launch.effective` (`agent`, `model`, `effort`) from `orca orchestration worker-show --dispatch <id> --full --json`, because `worker-list` omits `model` for `agy` dispatches.
    The final report summarizes merge-ready PRs, `DEFAULT:` comments, and verified evidence.

??? info "Choosing CLI, presets, models, effort, and `agy` quota recovery"
    **Choosing CLI (`prompts/protocol/dispatch.md` `Presets`):**

    One CLI runs a lead turn: the lead and all its helpers share it, and a new lead turn on the same ticket may use another preset.
    `Presets` picks the CLI when a bot launches a `lead` or hires a `researcher` before a lead exists, or when you explicitly name a CLI or model (`provider/model` runs on `opencode`).

    | Preset | lead | implementer | reviewer | researcher |
    |---|---|---|---|---|
    | `cheap` (default) | agy | agy | agy | claude |
    | `company` | opencode | opencode | opencode | opencode |
    | `claude-only` | claude | claude | claude | claude |

    - `cheap` (default): personal projects.
    - `company`: company projects.
    - `claude-only`: on the owner's request.

    A preset is soft guidance for the Orca playbook; no code enforces it.

    **Default model table (`prompts/pstack/models.md`):**

    | Role | claude | opencode | agy |
    |---|---|---|---|
    | Implementer: feature, refactoring | sonnet | `jet-general/deepseek-v4p1-flash-1214` | `gemini-helium` |
    | Implementer: bug-fix | sonnet | `jet-general/deepseek-v4p1-flash-1214` | `gemini-helium` |
    | Implementer: perf-issue | opus | `jet-general/deepseek-v4p1-flash-1214` | `gemini-helium` |
    | Reviewer | opus | `jet-general/gpt-6.1-terra` | `gemini-4-neon` |
    | Lead | `role-lead` | `jet-general/deepseek-v4p1-flash-1214` | `gemini-helium` |
    | Escalation (two failed reviews) | `opus` | `jet-general/claude-opus-5-6` | `gemini-4-neon` (`high` effort) |

    Default effort is `medium` (`high` on `opencode`, passed as `provider/model#high`), and it is the starting level only: the bot (for a lead) or the lead (for its helpers) picks another level by complexity; on `agy`, an in-session subagent must always name the model explicitly (the display name from `agy models`) because an omitted `Model` inherits the lead's model.
    A model you name overrides the default table; effort never exceeds the top of the target CLI's effort ladder.

    - `claude`: `--agent claude --model <model> --effort <level>` (ladder: `low`, `medium`, `high`, `xhigh`, `max`).
    - `opencode`: `--agent opencode --model <provider/model#high>` (no `--effort`; `#high` is the default effort, the starting level; ladder via `#variant`: `low`, `high`, `max`).
    - `agy`: `--agent antigravity --model <base>-<level>` (`agy models` lists full ids; ladder: `low`, `medium`, `high`, `xhigh`).

    **`agy` account switch on quota or account-changed error (`prompts/bots/bot.md`):**

    Only the coordinator (bot/coordinator session) switches the `agy` account (`orca account select` is host-wide and shared by every lead). A lead that hits quota commits and posts `HANDOFF:` if it can still work, then asks the coordinator and waits; a user-invoked lead tells you instead of switching.

    1. **Coordinator:** run `orca account list --json` and inspect `session.usedPercent` (5h) and `weekly.usedPercent`.
    2. **Coordinator:** pick the account with the lowest 5-hour usage, weekly usage below 90, and not the account that hit the limit.
    3. **Coordinator:** run `orca account select --agent antigravity --account <id>`, then list again to confirm `activeAccountId`.
    4. **Coordinator:** record one item comment `DEFAULT: switched agy account ...` for your confirmation, confirm the old lead stopped, and start a new lead on the same preset in the same worktree (ask you first before switching preset; comment reason and preset on the ticket).
    5. **Running workers:** keep the old account.

!!! danger "Never `worker-start` if `run-create` fails, and never use `send` for Claude follow-ups"
    If `orca orchestration run-create` fails and you still call `worker-start`, the system produces duplicate workers.
    Likewise, for follow-up work on an existing worktree (such as merging `main` or rerunning checks), start a fresh `implementer` as a subagent (the lead and its helpers share one CLI, per `prompts/protocol/dispatch.md` `Presets`) instead of using `orca orchestration send` on a Claude dispatch, because `send` reopens that Claude session and accepts no model flag.

## What mail does a worker send and when?

A worker communicates with the coordinator through the Orca mailbox bound to its run's `taskId` and `dispatchId`.
The coordinator receives mail sent with no recipient or from helper workers via `orca orchestration` commands.

```mermaid
sequenceDiagram
    participant W as Worker
    participant D as Coordinator
    participant U as You

    Note over W: Receive TASK & check mail if notified
    W->>D: ask (--question), end turn
    alt Within goal and granted authority
        D->>W: reply, Orca wakes the worker
    else Needs your decision
        D->>U: Forward question or blocker
        U->>D: Decision
        D->>W: reply, Orca wakes the worker
    end
    alt Blocked needing coordinator action
        W->>D: send --type escalation
    else Finished or unable to complete
        W->>D: send --type worker_done (--outcome succeeded | failed)
        D->>D: Read report, verify evidence, or request fixes
    end
```

- **`check`**: reads incoming mail when Orca notifies you of new messages.
- **`ask`**: used when an answer is needed to proceed; the worker ends its turn right after sending and waits for Orca to wake it on `reply` (never use a local question prompt because the coordinator cannot see or answer it).
- **`send --type escalation`**: used when blocked and the coordinator must act before the worker can continue.
- **`send --type worker_done`**: sent **exactly once** when finished with a 3-sentence summary (what you did, what you found, what is left), plus real `--files-modified` or `--report-path` values if any. `--outcome failed` is only for when you could not finish (e.g., no repo access); completed work with bad results still uses `succeeded` and lists the problems in `--body`.

!!! tip "No polling loops on the mailbox"
    After sending `worker_done`, a worker returns to an idle prompt and does not keep calling `check` in a loop.
    At the coordinator level, Orca wakes the coordinator when notifications arrive, so it needs no sleep/poll loop either.
    Commands here use the `orca` executable; the orchestration skill defines how to pick the right executable for the environment.

=== "1. Check mailbox"

    ```sh
    orca orchestration check --terminal <terminal-id>
    ```

=== "2. Ask or report a blocker"

    ```sh
    # Ask the coordinator, then end your turn:
    orca orchestration ask --from <terminal-id> --question "<your question>"

    # Report a blocker needing coordinator action:
    orca orchestration send --from <terminal-id> \
      --type escalation --subject "Blocked: <reason>" --body "<details>" \
      --task-id <task-id> --dispatch-id <dispatch-id>
    ```

=== "3. Send completion (worker_done)"

    ```sh
    orca orchestration send --from <terminal-id> \
      --type worker_done --subject "<short status>" \
      --body "<3 sentences: what you did, what you found, what's left>" \
      --task-id <task-id> --dispatch-id <dispatch-id> \
      --outcome succeeded
    ```

    A failed `worker_done` report never counts as success.
    If a lead's PR report omits the session log path, the coordinator rejects it and sends the lead back via `orca orchestration send --to dispatch:<dispatch_id>` to write the log and report again.

## How does a lead run an item and report?

A single `/lead <id> [preset]` kickoff is enough to bind a session to one backlog item and run it to a merge-ready PR; the lead never merges.
The lead reports to **the coordinator** (a bot or you): when the kickoff carries a Task/Dispatch ID, the worktree and claim already exist and the coordinator moves item lanes; when you invoke it directly, the lead runs `bank backlog start` itself and moves lanes per `prompts/protocol/kanban.md`.
The lead never edits item code, tests, or repo docs itself; it hires every `implementer`, `reviewer`, and `researcher` as an **in-session subagent** sharing `.worktrees/<id>` (no `isolation`); it starts no Orca worker and stays on the session's CLI, treats `prompts/pstack/models.md` as the starting point, and changes a model only per `prompts/protocol/protocol.md` `Dispatch` (reason recorded in a `DEFAULT:` comment).

```mermaid
flowchart TD
    C["Coordinator<br/>(bot or you)"]:::dispatcher --> L["Lead (/lead &lt;id&gt; [preset])<br/>Read item, split units, own .worktrees/&lt;id&gt;"]:::lead
    L -->|"In-session subagent"| IMP["Implementer<br/>Write tests & code in .worktrees/&lt;id&gt;"]:::worker
    IMP -->|"Commit on branch"| CHK["Lead runs tests & CI gates"]:::lead
    CHK -->|"Independent subagent"| REV["Reviewer<br/>Check &lt;base-sha&gt;..&lt;head-sha&gt;"]:::reviewer
    REV -->|"CHANGES / REJECT"| IMP
    REV -->|"APPROVE final head"| PR["Tick Todo, write session log,<br/>open PR (never merge)"]:::lead
    PR -->|"worker_done or direct report"| C
```

When facing a non-reversible choice, an `agy` quota or account-changed error, or a unit still blocked after escalation, the lead reports to the coordinator (`orca orchestration ask` when bot-spawned, or asks you directly) and waits.
If context passes the lead limit (`Context <N>k tokens, past the lead limit`), the lead finishes the current unit, writes a `Handoff:` section in the session log, posts `HANDOFF: <log path>` on the item, and asks the coordinator for a replacement.

=== "1. Receive item & set up"

    The kickoff needs only `/lead <id>` and an optional preset name; `prompts/commands/lead/SKILL.md` owns the full procedure.
    The lead reads the item with `bank backlog show <id>`, reads any `Plan:` file, and checks the newest `HANDOFF: <log>` comment on the ticket to read its `Handoff:` section first (verifying leftover git state so finished work is never redone), then loads `poteto-mode`, `prompts/pstack/bank.md`, `prompts/protocol/dispatch.md`, and `prompts/pstack/models.md`.

=== "2. Hire subagents & review"

    Each unit goes to an in-session `implementer` subagent (and `researcher` when needed), starting its prompt with `Read ~/.config/luna-bank/framework/prompts/agents/<role>.md and act as that role.` plus the `.worktrees/<id>` path, file scope, and checks.
    The lead runs the tests and CI gates itself on the new head, then hires an independent `reviewer` subagent on the resolved SHA range `<base-sha>..<head-sha>` (preserving its `VERDICT:` and `REVIEWED:` format).
    After two failed review rounds on a unit, the lead re-runs `implementer` with the `escalation` row of `prompts/pstack/models.md`; if a blocking finding still survives, it stops and reports blocked to the coordinator.

=== "3. Open PR, log & report"

    Before opening the PR, the lead runs `git fetch` and merges `origin/<default-branch>` into the item branch (never rebases), runs the full check suite on the final head, and gets an independent `reviewer` `APPROVE` on that exact commit.
    It then opens the PR (owning it until CI is green with no conflicts or open review threads), ticks finished Todo lines via `bank backlog show <id>` and `bank backlog todo <id> --done ...`, writes the session log per `prompts/protocol/log.md`, and sends `worker_done` (or reports directly to you) with the PR URL, final head SHA, verdict, session log path, exact check commands with results, and what was not checked.

??? info "How does a project bot launch a lead in a terminal? (`bank-bot.json` + `prompts/bots/bot.md`)"
    Each managed project bot holds a `bank-bot.json` inside its home (`~/.orca/bots/<slug>/bank-bot.json`) with `name`, `repos` (one or several repos), and `preset` (absent or empty means the bot proposes one with a reason and waits for you before each lead; a preset in the config is the standing choice, and any other preset needs you before each lead); `bank setup` renders `SOUL.md` from the shared template `prompts/bots/bot.md` and links `MEMORY.md` and `memory/` into the bank (bot homes without `bank-bot.json` other than `reviewer` are left untouched).

    - **One ticket, one repo:** work spanning two repos splits into two ordered tickets linked with `--waits-on`; the bot hires `researcher` only for deep reading before a ticket has a lead.
    - **Ticket check before launch:** the bot re-reads the ticket with `bank backlog show <id>` and starts a lead only when it holds the goal (`Intent:`), Todo lines with their checks, settled decisions, scope, and limits; everything the lead must know goes into the ticket, never only into a message.
    - **Attach worktree under the bot:** after running `bank backlog start <id> --assignee <agent>` (the command prints the absolute worktree path), the bot runs `orca worktree set --worktree path:<worktree> --parent-worktree current` so its own view lists every worktree it runs. Run it from the bot's home folder, never after `cd` into the repo: `current` resolves from the working directory, so running it inside the repo attaches the worktree to the repo's main checkout while still reporting success.
    - **Two-step terminal launch:** launch the terminal with `orca agent launch --agent <cli> --model <model> --surface terminal --worktree path:<worktree> --json`, then start the worker with `orca orchestration worker-start --terminal <handle> --spec-file <file>`.
    - **Minimal lead spec:** send only `/lead <id> <preset>` plus the `prompts/commands/lead/SKILL.md` read without duplicating lead steps; on `worker_done`, verify the PR, ledger review verdict on the final head, and session log before presenting the PR for merge approval.

??? info "10-step backlog item lifecycle and status transitions"
    | # | Who | What happens | Item status |
    |---|---|---|---|
    | 1 | Project bot / You | Clarifies the goal and writes an item with a testable `Intent`. | `ready` |
    | 2 | Project bot / You | Hands the item off to run (the bot launches a lead for its repo, or you hand it over directly). | `ready` |
    | 3 | Coordinator | Runs `bank backlog start <id> --assignee <agent>`: creates worktree from `origin/main`, claims, assigns, sets `running`. | `running` |
    | 4 | Coordinator | Creates run (`run-create`), starts lead, registers lead's role. | `running` |
    | 5 | Lead | Splits item into units, writes briefs, hires in-session `implementer` subagents. | `running` |
    | 6 | Implementer, then reviewer | Implementer writes test and code; lead runs checks and hires an independent `reviewer` subagent on the SHA range. | `running` |
    | 7 | Lead | Merges `origin/main` into branch, gets independent review on final head, ticks Todo, opens PR, writes session log, sends `worker_done`. | `running`, then `review` |
    | 8 | Coordinator | Reads `worker_done`, sets `review` in that same turn and only after the PR exists, reconciles `bank backlog list` with `gh-axi pr list`. | `review` |
    | 9 | Coordinator | Reports merge-ready PRs; items waiting on your merge approval stay in `review`; items waiting on your plan approval or choice are set to `todo` with `waits-on: owner`; an item stopped by an obstacle is set to `blocked` with the obstacle. | `review` |
    | 10 | You | Approve and merge each PR; `backlog sync` closes the item. | `done` |

    ```mermaid
    stateDiagram-v2
        [*] --> ready: bot/you write the item
        ready --> running: coordinator claims, hands to lead
        running --> review: PR opened
        running --> blocked: hit an obstacle
        review --> blocked: hit an obstacle
        review --> done: PR merged, backlog sync
        done --> [*]
    ```

    - Before the PR opens, the item stays `running` through review-fix cycles.
    - No prompt defines a backward move from `review` to `running` or from `blocked` to its earlier status, though `bin/feature/work/backlog.mjs` (lines 205-252 read) does not block it.
    - Only the item's mover runs `backlog status`: the coordinator when it runs the item, else the session holding the item link; other sessions write `backlog comment`.
    - During reconciliation, a `running` item with an open PR becomes `review`; a `ready` item with a link and active owner becomes `running`.
    - To close an item manually with `backlog done`, run `git fetch` and confirm `origin/main` contains the commit.

## What worktrees, role joins, and checks apply?

Every parallel file-writing worker must run in an exclusive `.worktrees/<branch>` path rather than sharing a workspace or using `isolation`.
Alongside git isolation, every `worker-start` passes through a four-link join chain so the new session receives the right role, the right context, and accurate audit attribution.

```mermaid
flowchart TD
    S["worker-start spec<br/>with prompts/agents/&lt;role&gt;.md or /lead"]:::dispatcher --> L["bank ledger-hook (PostToolUse)<br/>Write dispatch row to ledger"]:::gate
    L --> H["Resolve ORCA_TERMINAL_HANDLE<br/>& write .cache/role-map/&lt;handle&gt;.json"]:::gate
    H --> SS{"Worker SessionStart<br/>Lookup role-map by handle"}:::gate
    SS -->|"Hit"| M["Record session_id + role in<br/>.cache/role-map-worker-sessions"]:::lead
    SS -->|"Miss after 5 s"| F["Log .cache/role-map-misses.jsonl<br/>Fail open to main mode"]:::error
```

- **Per-role context ownership:** When `SessionStart` finds the role in `.cache/role-map/<handle>.json`, `lead` keeps the full main context and writes session logs, while worker roles (`implementer`, `reviewer`, `researcher`, `thinker`) switch to subagent context and skip stubs and logs.
- **Automatic role-map creation:** `bank ledger-hook` reads `Read .../prompts/agents/<role>.md` (or `/lead <id>` / `prompts/commands/lead/SKILL.md`), gets `ORCA_TERMINAL_HANDLE` from the output (or `orca orchestration worker-show`), and writes the `dispatch` row to `work/<project>/ledger/<YYYY-MM>.jsonl` plus `.cache/role-map/<handle>.json`. `bank role-register` remains only for manual use when the hook did not run.

=== "1. Create & claim worktree"

    Creating a worktree and `claim` are separate steps: `git worktree add` creates the checkout directory on a new branch, while `bank backlog claim` only writes `<id>.claim` holding the branch name, the absolute path of `git-common-dir` (the shared `.git` directory), and a timestamp; `bank backlog start` bundles both into one command for the coordinator.
    From the main checkout, `--branch` and `--checkout` are required; rerunning `claim` is a no-op, claiming an already-claimed item prints `taken by`, and `bank backlog list` uses this link to flag `[drift: ...]` when `status:` disagrees with the PR or worktree.
    The claim-before-`worker-start` order is inferred from how the playbook places `--worktree`.

=== "2. Automatic role-map join"

    Ensure every spec starts with `Read <worker-md> before anything else.` (an existing absolute path) and `Read <role-md> and act as that role.` (or `/lead <id>`).
    If `.cache/role-map/<handle>.json` does not exist yet when the worker opens (such as a manual launch or delayed hook write), `SessionStart` polls for up to 5 s (`BANK_ROLE_MAP_WAIT_MS` when `ORCA_AGENT_LAUNCH` is set) before failing open to `main`.

=== "3. Branch updates & cleanup"

    If `origin/main` moves before merge, update the item branch with `git fetch` and merge `origin/main` in a new Orca worker; never rebase.
    After the PR is merged and `backlog sync` closes the item, remove the worktree with `git worktree remove`.

!!! warning "Current `agy` adapter limits and `unverifiable` status"
    The `agy` adapter splits Orca worker context via `context role` at `SessionStart` (delivering `rules` and `skills`), adds `role_map_wait_ms` to its timeout when `ORCA_AGENT_LAUNCH` is set, and injects the subagent group (`context subagent --cli agy`) for `invoke_subagent` children, though without a `SubagentStart` event the `subagent-start` guard does not run.
    However, `agy`'s `PostToolUse` payload omits `tool_response`, so `worker-start` or `pr:open` calls originating from `agy` cannot parse `dispatchId` or PR numbers for the ledger or role-map (`docs/spec/memory/adapters.md`).
    Also, on timeout or `unverifiable` status, there is not enough evidence that the worker exited, so the coordinator does not reclaim or rerun on silence alone; after three failed starts in the same retry chain, retries are blocked automatically.

!!! danger "Never use `new-top-level` or rebase an open PR branch"
    Never use Orca `new-top-level` to create a workspace because it checks out at the repo root and leaves an empty folder behind; let `bank backlog start <id> --assignee <agent>` create the worktree for the item.
    Never rebase an open PR branch when `origin/main` moves ahead; always `git fetch` and merge `origin/main` in an Orca worker.

??? info "Interruption recovery reference and progress commands"
    **Handling interrupted work:**

    | Situation | System behavior |
    |---|---|
    | Worker needs your decision | Coordinator forwards the question or blocker to you, then replies to the worker. |
    | Worker reports an error | Coordinator reads the error and decides the next step within granted scope, or asks you. |
    | Worker stops without reporting done | Orca sends an escalation; coordinator checks status before guiding, retrying, or reporting to you. |
    | Timeout or `unverifiable` status | Not enough evidence to conclude the worker exited; coordinator does not reclaim or rerun on silence alone. |
    | Worker cannot start | Coordinator reads the failing stage and recovery guidance before retrying; 3 failed starts in a retry chain auto-block retries. |
    | `agy` out of quota or account-switch error | Coordinator-spawned lead commits and posts `HANDOFF:` if still able, then asks the coordinator; the coordinator switches the host-wide account (`prompts/bots/bot.md`) and records `DEFAULT:`, confirms the old lead stopped, and starts a new lead on the same preset (or asks you before switching preset). User-invoked lead tells you. |
    | Review fails | Fix and re-review; two failures move implementation to the `escalation` row of `prompts/pstack/models.md` for the implementer's CLI. |
    | Blocking finding survives escalation | Lead stops the unit and reports it blocked with the finding and evidence (`ask` to coordinator, or to you if user-invoked); you choose another round, a narrower PR, or closing it. |
    | Follow-up on an existing worktree | Start a new `implementer` as a subagent; never use `send` on a Claude dispatch. |
    | `run-create` fails | Stop immediately; do not `worker-start` because that duplicates workers. |
    | Lead is stuck or failed | The bot reads worker flags in `bank backlog list` on each check (`prompts/bots/bot.md`) and replaces with a fresh Orca lead on the same worktree (tracked by `dispatchId`, `taskId`, worktree path). |
    | Lead hits context limit | Lead starts no new unit, finishes the current one, writes a `Handoff:` section in the session log, posts `HANDOFF: <log path>`, and asks the coordinator for a replacement. |
    | Empty folder left at repo root | Caused by `new-top-level`; delete by hand and create the worktree first next time. |
    | `origin/main` moves before merge | Merge `origin/main` into the branch in an Orca worker, never rebase. |

    **Where results live & progress commands:**

    - **Backlog item** holds status (`running`, `review`, `blocked`, `done`), Todo entries, and comments; inspect with `bank backlog show <id>` or by lane with `bank backlog list` (see [Backlog and Kanban](backlog.md)).
    - **Worktrees and branches** hold in-flight code changes; the **session log** holds handover context; the **PR** holds the diff and review before your merge approval.
    - **Worker list:** run `orca orchestration worker-list` to view active workers and their status.

## Glossary

Run
:   One round of orchestration created with `orca orchestration run-create` before starting the first worker.

Task
:   One unit of work inside a run; independent tasks run in parallel while dependent tasks wait for predecessors.

Dispatch
:   One handoff of a task to a worker (`dispatchId`); a task can be re-dispatched multiple times for fixes or worker replacement.

Worktree
:   An isolated git checkout under `.worktrees/<branch>` so parallel file-writing workers never overwrite each other.

Claim
:   The `<id>.claim` link file tying a backlog item to its branch name and `git-common-dir` to detect status drift (`[drift: ...]`).

Role-map
:   The `.cache/role-map/<handle>.json` file mapping `ORCA_TERMINAL_HANDLE` to a worker's role so `SessionStart` loads the right context.

Item lead
:   A `/lead <id> [preset]` session that runs one backlog item end to end in `.worktrees/<id>` using in-session subagents (`implementer`, `reviewer`, `researcher`), opens a PR, and never merges.

Escalation
:   The fallback model tier (the `escalation` row of `prompts/pstack/models.md`, per CLI) triggered after two consecutive failed reviews, or the mail type sent when blocked needing coordinator action.

## Sources

- Conditions for using Orca, communication, workers, and safety: the binary's guide via `orca skills get orchestration` and `orca skills get orchestration --reference references/coordinator-loop.md`.
- Per-CLI launch flags and `agy` quota recovery: `prompts/bots/bot.md`.
- Presets, role registry, and CLI routing: `prompts/protocol/dispatch.md`; model table and effort ladders: `prompts/pstack/models.md`.
- Role-map join chain and per-role context: `docs/spec/memory/role-context.md`, `docs/spec/memory/adapters.md`.
- Backlog status, item linking, and merge authority: `prompts/pstack/bank.md`, `prompts/protocol/kanban.md`, `prompts/protocol/backlog.md`.
- Roles and workflows: `prompts/bots/bot.md`, `prompts/commands/lead/SKILL.md`, `prompts/agents/implementer.md`, `prompts/agents/reviewer.md`, `prompts/agents/researcher.md`.
- Verified behavior: `docs/spec/orchestrate/README.md`.
