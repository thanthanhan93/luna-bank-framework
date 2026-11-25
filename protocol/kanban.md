# Backlog item lifecycle

Who moves a backlog item through its statuses, and when. Item format and command flags: `backlog.md`; status meanings: glossary `Item status`.

## Mover
- Status mover: the dispatcher when one runs the item; otherwise the session holding the item's link. Every other session records progress with `backlog comment` and never runs `backlog status`.

## Steps
- Start: create an item when a goal outlives the session; work landing in-session needs none. When the session opens a PR it will not see merged or stops with the finish line unmet: `backlog add`, then `backlog claim <id>` from inside its worktree (a dispatcher claims with `--branch <b> --checkout <dir>`). Name the id and Intent in that turn's reply. Handoff never creates, claims or edits items.
- Running: right after the claim, before any worker starts, the mover runs `backlog assign <id> <agent>`, then `backlog status <id> running` (add `--dispatch <id>` when an Orca worker owns it).
- Todo: update the linked item's Todo through `backlog todo` after each log write, before opening its PR, before reporting a unit done, and before turning away from an unfinished item. Run `backlog show <id>` before each `--done` call: indices renumber after every call.
- Review: before opening the PR, tick finished Todo lines; after it opens, tick any line the opening finished; then the mover runs `backlog status <id> review`. A dispatcher does this in the same turn it reads a PR-opening or PR-updating `worker_done`, before any other reply or dispatch.
- Blocked: on a wait for the owner (plan approval, merge approval, a choice), the mover runs `backlog status <id> blocked --comment "<what is needed>"`.
- Done: the PR merging closes the item through `backlog sync`. Before closing by hand (`backlog done`), run `git fetch`, confirm `git branch -r --contains <sha>` lists `origin/<default-branch>`, and compare each value or file the item names against `git show origin/<default-branch>:<path>`; a change found only uncommitted or on an unmerged branch gets committed and a PR, and the item stays open until it merges.

## Reconcile
- On each state check (`orca orchestration worker-list` or `check`, or a user state question), compare `backlog list` lanes with open PRs (`gh-axi pr list`): set `review` on every `running` item whose PR is open, and `running` on every `ready` item that has a link and an active owner.
