# How the Backlog and Kanban work

!!! abstract "10-second summary"
    The **Backlog** tracks work that spans multiple sessions or leaves a PR unmerged; each item is a Markdown file in the bank moving through lanes from creation to close.
    The **status mover** (the bot or coordinator, or the session holding the branch link) is the only actor that changes lanes via `backlog status`; the **Kanban** board in `bank ui` renders those items as cards by column.
    Authoritative sources: `prompts/protocol/backlog.md`, `prompts/protocol/kanban.md`, `bin/entity/backlog.mjs`, `bin/feature/work/backlog.mjs`, `bin/feature/work/backlog-sync.mjs`.

## Main parts

<div class="grid cards" markdown>

-   :material-file-document-edit-outline:{ .lg } **Item anatomy (`<id>.md`)**

    ---

    Each item lives at `bank:work/<p>/backlog/<id>.md` with frontmatter (`kind`, `status`, `assignee`, `waits-on`, `dispatch`), `Intent:`, `Todo:` steps, `## Notes`, and `## Comments`.
    `Parent:`, `Measure:`, `Cause:`, and `catchable:` add context or close requirements depending on kind.

-   :material-view-column-outline:{ .lg } **Seven work lanes**

    ---

    Input lanes are `triage`, `todo`, `ready`; active and waiting lanes are `running`, `review`, `blocked`; the terminal lane is `done`.
    The first three lanes are derived automatically from `Intent:` and `waits-on:`, while later lanes are set by the mover or close flow.

-   :material-source-branch:{ .lg } **Claim, PR, and close**

    ---

    An `<id>.claim` file links the item to a git branch and checkout so sync can track worktrees and landing PRs.
    Once a landing PR merges, `bank backlog sync` moves the item to `done/`; other cases use `bank backlog done` to close manually.

-   :material-account-switch-outline:{ .lg } **Status mover & Kanban**

    ---

    Only the **status mover** (the bot, coordinator, or session holding `.claim`) changes lanes via `backlog status`; other sessions record progress with `backlog comment`.
    The **Kanban** tab (`#kanban`) in `bank ui` renders cards across 7 columns and enforces the same CLI status rules.

</div>

## How does an item move through the lanes?

```mermaid
flowchart TD
    input["Create item<br/>triage · todo · ready"]:::input --> work["Take the work<br/>running"]:::work
    work --> review["Open PR<br/>review"]:::review
    work -. "Hit an obstacle" .-> blocked["Stopped by an obstacle<br/>blocked"]:::blocked
    review -. "Hit an obstacle" .-> blocked
    blocked -. "Resume" .-> work
    review --> done["Complete<br/>done"]:::done
```

This is the common flow, not a limit on every lane change.
An item can be closed manually before `review`; an item whose wait cleared can return to the fitting lane, not necessarily `running`.
The **status mover** is the bot or coordinator running that item, or, when none runs it, the session currently holding the item's branch link.
Only the mover changes lanes with `backlog status`; other sessions record progress with `backlog comment`.

### When is an item created, and which lane does it enter?

Create with `bank backlog add "<title>" --kind <kind>` when the work's goal exceeds the current session or leaves a PR waiting to merge.
Work completed within the session that leaves no PR waiting to merge does not need an item.
`kind` is one of four values: `fix` (wrong behavior repaired), `feat` (behavior added), `chore` (no behavior change, including docs and refactoring), or `decision` (ends in a recorded decision).

```mermaid
flowchart LR
    intent{"Has Intent?"}:::decision -->|"No"| triage["triage"]:::input
    intent -->|"Yes"| wait{"Still a wait condition?"}:::decision
    wait -->|"Yes"| todo["todo"]:::input
    wait -->|"No"| ready["ready"]:::input
```

- **`triage`.** No `Intent:` yet stating the reason and the completion goal.
- **`todo`.** Has `Intent:` but `waits-on:` still points to an unclosed item or a textual wait condition.
- **`ready`.** Has `Intent:` and no wait; if the item pointed to in `waits-on:` has closed, the item qualifies for here too.

`add` picks this lane itself; `assignee:` is not needed to enter `ready`.
Before handing off work, editing `--intent` or `--waits-on` via `backlog status <id>` without a lane also recomputes the lane.
`Parent:` attaches a child item to its parent when one goal is too large and splits into several items, one PR each; the parent closes only once every child is done.
An item that only runs after another uses `waits-on:`; items that only share a topic take no `Parent:` (rule: `prompts/protocol/backlog.md` Parent).
When adding a child, `add --parent <id>` assigns an unused color to a parent without one; an assigned color stays unchanged.
When the palette is exhausted, the command refuses to create the child.
Tags are topic labels added at the user's request with `bank backlog tag add <id> <tag>` and removed with `bank backlog tag rm <id> <tag>`; tags use lowercase letters, numbers and hyphens.
`Measure:` only references an audit measure id.
An item with kind `fix` needs `Cause:` recorded (the first point where the system went wrong) and `catchable: yes|no` (whether the procedure should have caught the error) before it can close.

### Who takes the work and records progress?

When a bot or coordinator starts a ticket, it runs one command `bank backlog start <id> --assignee <agent>` from the ticket's repo: it fetches, creates `.worktrees/<id>` on branch `<id>` off `origin/<default-branch>`, claims, assigns and sets `running`, then prints the absolute worktree path; `claim`, `assign` and `status` stay as separate verbs for handoff, reassignment and the Kanban board.

1. The status mover attaches the item to a branch with `bank backlog claim <id>` from that branch's worktree.
   A bot or coordinator outside the worktree can pass `--branch <b> --checkout <dir>` as well.
2. The mover runs `bank backlog assign <id> <agent>`, then `bank backlog status <id> running` before the worker starts.
   When an Orca worker owns the work, add `--dispatch <ctx_id>` to the `status` command.
3. While working, update with `bank backlog todo <id> --add "<step>"`, `--replace <n> "<step>"` or `--done <n,...>`.
   Before each `--done`, run `bank backlog show <id>` and mark the finished indices in one command because open Todo lines are renumbered after each update.
   Use `bank backlog comment <id> "<progress>"` to store results and exchange between sessions.

??? info "Details of `.claim` file and claim boundaries"
    `claim` without flags refuses the main checkout and detached HEAD.
    The `<id>.claim` branch link stores the branch name on line 1, `checkout: <git common dir>` on line 2, and the link time under `linked:` on line 3.
    The link stands in for the branch while `assignee:` records the working agent; the two do not substitute for each other.

### What happens with an open PR, waiting on you, and completion?

Before opening a PR, mark the finished Todo steps done on the branch.
`Todo:` only holds steps to do before merge; work that must run after merge is a separate item created before the PR opens.
After the PR opens or is updated, the mover moves to `review` with `bank backlog status <id> review`.
When reconciling status, the bot or coordinator also moves `running` items with an open PR to `review`, or `ready` items that have a link and an assignee to `running`.

If an obstacle stops the item from finishing (CI broken upstream, missing data), the mover moves it to `blocked` and names the obstacle with `bank backlog status <id> blocked --comment "<the obstacle>"`.
Waiting on you is not `blocked`: a PR waiting for your merge approval sits in `review`; a plan waiting for your approval or an option waiting for your choice sits in `todo` with `waits-on: owner`.
An item waiting on another item or a condition also sits in `todo` with `waits-on:`.
Once you have answered, the mover updates the lane per the remaining work.

There are two paths to close an item:

1. **PR merge.** `bank backlog sync` checks that the PR's source branch is the branch in `.claim` and the target branch is the repo's default branch (landing PR).
   If no landing PR is still open and a landing PR merged after `linked:`, sync moves the item into `done/`, deletes the link and records merge evidence.
   The session-start hook calls `backlog sync --bg`; you can also call `bank backlog sync` directly.
2. **Manual close.** Use `bank backlog done <id> [--evidence <path>]` for a decision that needs no PR, a completed parent item, stacked PRs, or a merge outside GitHub.
   Before closing by hand, `git fetch`, confirm the commit is on `origin`'s default branch, and compare the item's files or values with that branch's state.
   If the newer change sits on an unmerged branch, keep the item open.

Both paths move the file into `backlog/done/<id>-<YYYY-MM-DD>.md`, set `status: done`, delete `.claim` and leave a `Done:` line.
Sync also sweeps `todo` items waiting on a closed item id, removes `waits-on:` and promotes them to `ready`; textual wait conditions are not auto-unlocked.

!!! warning "Warning when closing `kind: fix` items"
    A kind `fix` item missing `Cause:` or `catchable: yes|no` at close gets a `warn:` warning, but is still closed.

!!! danger "Never edit item files directly or put merge steps in Todo"
    A Todo never contains a merge step or `backlog done`; if an open line still has such a tail after the branch step is done, remove the tail with `--replace` before marking done.
    Create, rename, move, or delete item files and `.claim` links only through `backlog` commands instead of editing by hand; `## Notes` is the only place to record item context directly.

## Worked example: an item from creation to PR merge

=== "1. Create item (`add`)"

    Create a new item with `Intent:` and no wait condition so the system automatically places it in `ready`:

    ```sh
    node bin/bank.mjs backlog add "Fix search timeout" \
      --kind fix \
      --intent "Prevent search hang when ollama is slow"
    ```

=== "2. Claim & run (`running`)"

    From the working branch's worktree, the mover attaches `.claim`, assigns an agent, and moves the item to `running`:

    ```sh
    node bin/bank.mjs backlog claim fix-search-timeout
    node bin/bank.mjs backlog assign fix-search-timeout codex
    node bin/bank.mjs backlog status fix-search-timeout running --dispatch ctx_123
    ```

=== "3. Update Todo"

    Add a checkable step, then inspect current ordinals before marking it done:

    ```sh
    node bin/bank.mjs backlog todo fix-search-timeout --add "Tests: timeout fallback passes"
    node bin/bank.mjs backlog show fix-search-timeout
    node bin/bank.mjs backlog todo fix-search-timeout --done 1
    ```

=== "4. Open PR (`review`)"

    After opening the PR targeting the default branch and recording `Cause:` / `catchable:`, the mover moves the item to `review`:

    ```sh
    node bin/bank.mjs backlog status fix-search-timeout review \
      --cause "bin/feature/bank/search.mjs:180" \
      --catchable yes
    ```

=== "5. Merge & close (`sync`)"

    Once the landing PR merges, run `sync` (or wait for the session-start hook) to move the file to `done/`, delete `.claim`, and unlock `todo` items waiting on this one:

    ```sh
    node bin/bank.mjs backlog sync
    ```

## When do you need to step in?

- **An item waiting on you.** A PR in `review` needs your merge approval; a `todo` item with `waits-on: owner` needs your plan approval or choice. Decide, then let the mover change the lane.
- **A `blocked` item.** Read the obstacle in the last comment of `backlog list`; the item resumes only when the obstacle is removed.
  Dragging a card to `blocked` in the UI writes a generic comment; it does not replace describing the specific obstacle in the item.
- **`waits-on:` is a textual condition.** After the condition is met, the mover edits the item; sync only auto-unlocks when the value is a closed item id.
- **`[drift: ...]`.** The status recorded in the item does not match the stored link, worktree or PR result.
  Investigate the cases below; do not treat the flag as proof a PR has merged.
- **`[idle <n>d]`.** The item has not changed in a while; this is not a new lane.
  The marker is measured from the latest of `touched:`, comments and `created:`; default thresholds are 7 days (amber), 14 days (orange), 30 days (red), and `done` items carry no such label.
- **`Cleanup`.** The end of `backlog list` reminds about idle links that may need `release`, parents whose children are all `done`, and open Todos on recently closed items.
  Read the content before cleaning; a parent does not close just because its children finished.

### What do drift flags say?

| Flag | Condition | How to handle |
|---|---|---|
| `no worktree` | `running` but no link | Attach a branch with `claim`, or change lane |
| `worktree missing` | Link exists, checkout exists, but no matching worktree or PR | Recreate the worktree, `release` if dropping the branch, or close if finished |
| `checkout missing` | The link's git common dir no longer exists | `release --force` when the holding branch is gone; re-attach from the right checkout |
| `closed PR` | The landing PR closed without merging | Reopen or replace the PR; if dropping the branch, `release` and change lane |
| `PR into <base>, not default` | Worktree gone, PR targets only a non-default branch | Get the PR into the default branch or close by hand after merging |
| `landing PR merged before link time` | PR merged before the link was created | Do not treat the old PR as evidence; use a new branch or fix the link |
| `in worktree` | A `triage`/`todo`/`ready` item already has a worktree | Move to `running` if being worked, or `release` |
| `open PR` | The input item already has an open landing PR | Move to `review` |
| `not in done/` | Item file still open but `status: done` | Use `backlog done` to move the file |
| `done` | File already in `done/` but status is not `done` | Fix the closed item's metadata |

??? info "`gh as of <age>`, sync failures, and exit codes when the bank is missing"
    `gh as of <age>` is not drift: the latest sync could not read GitHub, so the stale PR cache is still displayed and the item does not auto-close; check `gh auth status` or the network, then run `bank backlog sync`.
    Sync does not stop because one item failed: stderr names that item's id, the command exits `0`, and other items continue; if the cache write fails, the old cache is kept; for legacy-format links or a lost checkout, sync does not call `gh`.
    With the bank missing, `backlog sync --bg` exits `0` silently, while other backlog commands exit `2`.

## Reading and using the Kanban board

Open `node bin/bank.mjs ui`, pick the **Kanban** tab (`#kanban`).
The board has seven columns: `triage`, `todo`, `ready`, `running`, `review`, `blocked`, `done`.
The `triage` and `done` columns and initially empty columns collapse into a vertical rail; click the rail to open, click **✕** at the top of a column to collapse.
The `done` column only shows items completed in the last 14 days until you click **show all … done**.

### What does a card show?

```text
↳ <parent item>                   only when Parent: is set
<Item name>                       click to read the full item
<Summary>
[project] [kind] [PR n] [@assignee] [waits-on: ...] [drift: ...]
⛔ <blocking reason>              only when blocked has a Todo (blocked: ...)
<date> [idle nd] [↩ n]            number of other files leading to the item
```

The status chips can carry further PR details or branch state.
`gh as of <age>` reports stale GitHub data; `idle` marks time without updates, not a deadline.
The date on a card is the created or updated date, depending on the sort choice.
Cards in `done` cannot be dragged.

- **Click a card or press `Enter`/`Space`.** Opens the item content; close the detail page to return to the Kanban.
- **Drag a card to another column.** The UI calls the same `backlog status` rules as the CLI; the card only moves after the server accepts.
  Do not drag into `done`; use `backlog done` or wait for the post-merge sync.
  If moved to `todo` without `waits-on:`, the UI fills the textual condition `owner moved it to todo in bank ui`.
  If moved to `blocked`, the UI records `moved to blocked in bank ui`; name the obstacle explicitly in the item.
  When a rule rejects the move, the UI shows the error and keeps the card in the old column.
- **Filters at the top of the board.** Pick a project, switch **Swimlane | Columns**, swim by **Parent | Tag**, filter one parent with its colour chip, filter by tag chips, or **collapse all** / **expand all** rows.
  Long-open cards keep their `idle <n>d` chip.
  The browser remembers column collapse, the view, collapsed rows, and the parent and tag filters per bank; the first open is the swimlane.

## Lookup of conditions and commands

### Why is a command rejected?

| Command | Condition to fix |
|---|---|
| `add` | `--kind` is required; the title is non-empty and at most 5 words; the id is a slug of at most 60 characters, not colliding with an open item. `--id` allows choosing a different id. |
| `add --parent` | The parent must exist among open items or in `done/`. |
| `add --waits-on` | Needs `--intent`; one unclosed item id or one textual condition, not a list, not the item itself, not a closed item. |
| `add/status --measure`, `--catchable` | The Measure id must be known to audit; `catchable` only accepts `yes` or `no`. |
| `status` | No direct transition to `done`; leaving `triage` needs `Intent:`; entering `running` needs `assignee:`; entering `blocked` needs `--comment`; entering `todo` needs a valid `waits-on:`. |
| `status ready/running` | No transition while `waits-on:` still points to an open item. `--dispatch` is only for `running`; `--waits-on` is only for `todo` or edits before dispatch. |
| `claim` | No claim from the main checkout or detached HEAD; `--branch` and `--checkout` go together and the checkout must be an existing git checkout. |
| `claim/release/drop/done` | When another branch holds the link, the command does not overwrite; use `--force` only when the holding branch is gone. `done` adds: a parent with an open child is refused with the list; `--force` overrides. |
| `done` | Does not overwrite an existing `done/<id>-<date>.md` file. |
| `todo` | Indices are the ordinals of open Todo lines from `show`; do not use `--done` and `--replace` on the same line. |

`backlog release <id>` removes the branch link; `backlog drop <id>` deletes the item.
Without a bank or a valid project context, pass `MEMORY_BANK` and run inside a git repo, or use `--project <name>`.

### Where does the data live?

| Part | Location | Meaning |
|---|---|---|
| Open items | `bank:work/<p>/backlog/<id>.md` | `kind`, `status`, `Intent:`, `Todo:`, notes and comments |
| Branch link | `bank:work/<p>/backlog/<id>.claim` | Branch, git common dir, claim time; deleted on release, drop or done |
| Closed items | `bank:work/<p>/backlog/done/<id>-<YYYY-MM-DD>.md` | `status: done` and `Done:` evidence |
| Action ledger | `bank:work/<p>/ledger/<YYYY-MM>.jsonl` | The add, assign, status, claim, drop, done and merge events |
| PR cache | `bank:.cache/backlog-sync.json` | PRs, target branches, check time, GitHub read state; can be rebuilt |
| Item edit locks | `bank:.cache/backlog/<p>/<id>/` | Prevents two processes editing the same item; not git data |
| Worktree | `<repo>/.worktrees/<branch>` | A separate checkout for the work; not inside the bank |

### View and check

- `node bin/bank.mjs backlog list` lists open items by lane, including `blocked:`, drift, idle and `Cleanup` when there is cleaning to do.
- `node bin/bank.mjs backlog show <id>` reads frontmatter, Intent, the numbered open Todo steps, Notes and the latest comments (long notes and comments are truncated in `show` output while the item file keeps the full content).
- `node bin/bank.mjs backlog sync` reconciles GitHub and unlocks completed dependencies.
- `node bin/bank.mjs ui` opens the local Kanban interface.

!!! tip "Audit measures tracking the backlog"
    Audit uses `backlog-throughput-and-merge-time` to track closing, dispatching and merging; `orchestrate-handoff-to-merge-hours-median` measures the span from dispatch to merge; `fix-prs-per-merged-pr` tracks the share of fix PRs.
    `catchable-fixes-per-merged-pr` is named in the audit spec but has no dedicated measuring script in `bin/feature/audit/measure/` yet.

## Glossary

Backlog
:   The project's list of work stored as individual Markdown files under `bank:work/<p>/backlog/` to track across sessions.

Status mover
:   The bot or coordinator running that item, or the session holding the item's `.claim` file when none runs it; only the mover calls `backlog status`.

Branch link (`.claim`)
:   The `<id>.claim` file attaching an item to a git branch, the checkout's git common dir, and the `linked:` timestamp so sync can track landing PRs.

Landing PR
:   A pull request whose head branch matches the branch in `.claim` and whose base branch is the repository's default branch.

Drift
:   A mismatch between the `status:` recorded in an item and its `.claim` file, actual worktree, or cached PR state.

Idle
:   An inactivity label measured from the latest of `touched:`, comments, and `created:`; it is not a work lane.

## Sources

- Mover procedure, PRs, manual close and reconcile: `prompts/protocol/kanban.md` (`## Mover`).
- Item structure, lanes, links and commands: `prompts/protocol/backlog.md`.
- Status rules, drift, idle, closing items: `bin/entity/backlog.mjs` (`updateTodos`, `formatShow`, `mutateItem`, `closeItem`).
- Lane change, claim, release, drop, done, sync rules: `bin/feature/work/backlog.mjs` (`statusVerb`, `applyStatus`, `claimVerb`, `releaseVerb`, `dropVerb`, `doneVerb`, `syncVerb`).
- PR checking and unlocking dependencies: `bin/feature/work/backlog-sync.mjs` `syncBacklog`.
- Cards, columns and Kanban interactions: `bin/feature/ui/views/kanban/` (`board.mjs`, `card.mjs`, `drawer.mjs`, `sidebar.mjs`, `worker-box.mjs`) and `bin/feature/ui/core/kanban.mjs`.
- Card-move API: `bin/feature/live/serve.mjs` `POST /api/backlog-status`, `POST /api/backlog-tag`.
- Idle thresholds and check commands: `config/defaults.json`, `bin/feature/work/backlog.mjs`.
