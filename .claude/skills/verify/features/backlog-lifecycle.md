# Backlog lifecycle

Backlog lifecycle covers creating an item, listing and showing it, claiming it, updating its status and todos, and closing it with `done`.

## Sub-features

- `backlog-add` creates `work/<project>/backlog/<id>.md` with `kind` and `Intent:`.
- `backlog-claim` writes `work/<project>/backlog/<id>.claim` for the current branch/checkout.
- `backlog-status` transitions an item (e.g. `todo --waits-on "<condition>"`).
- `backlog-todo` appends and checks off `Todo:` items via `--add` and `--done`.
- `backlog-done` atomically moves the item to `work/<project>/backlog/done/<id>-<YYYY-MM-DD>.md` and removes `.claim`.

## How to get to it (user POV)

- Run `node bin/bank.mjs backlog <add|list|show|claim|status|todo|done>` in a project repo.
- View or transition open items in `bank ui` Kanban (`POST /api/backlog-status`, except `done` which is CLI-only).

## Driving it with bank CLI

Preconditions:

- `verify.mjs launch --run-id "$RUN_ID"` and `verify.mjs doctor --run-id "$RUN_ID"` succeeded.
- `cd "$REPO"` with `BANK_BIN` pointing to the checkout's `bin/bank.mjs` and isolated env exported.

- **Add item.** Run `node "$BANK_BIN" backlog add "Verify lifecycle item" --kind chore --intent "prove lifecycle works" --id verify-lifecycle-item`. Exits `0` and creates `$MEMORY_BANK/work/repo/backlog/verify-lifecycle-item.md`.
- **List and show.** Run `node "$BANK_BIN" backlog list` and `node "$BANK_BIN" backlog show verify-lifecycle-item`. Both exit `0` and display `verify-lifecycle-item` and `prove lifecycle works`.
- **Claim item.** Create a worktree `git -C "$REPO" worktree add -q .worktrees/verify-lifecycle-item -b verify-lifecycle-item` and run `(cd "$REPO/.worktrees/verify-lifecycle-item" && node "$BANK_BIN" backlog claim verify-lifecycle-item)`. Exits `0` and writes `$MEMORY_BANK/work/repo/backlog/verify-lifecycle-item.claim`.
- **Transition to todo.** Run `node "$BANK_BIN" backlog status verify-lifecycle-item todo --waits-on "manual verify step"`. Exits `0` and sets `status: todo` with `waits-on: manual verify step` in frontmatter.
- **Add and complete a todo.** Run `node "$BANK_BIN" backlog todo verify-lifecycle-item --add "check side effects"` then `node "$BANK_BIN" backlog todo verify-lifecycle-item --done 1`. Both exit `0`.
- **Close item.** Run `(cd "$REPO/.worktrees/verify-lifecycle-item" && node "$BANK_BIN" backlog done verify-lifecycle-item)`. Exits `0`, moves the file to `$MEMORY_BANK/work/repo/backlog/done/verify-lifecycle-item-<YYYY-MM-DD>.md`, and deletes `.claim`.
- **Independent side-effect check.** Run `ls -la "$MEMORY_BANK/work/repo/backlog/" "$MEMORY_BANK/work/repo/backlog/done/"` and `node "$BANK_BIN" backlog list`. Open `backlog/` no longer contains `verify-lifecycle-item.md` or `.claim`, `done/` holds the dated file, and `backlog list` omits `verify-lifecycle-item`.
- **Proof.** Save command outputs, exit codes, and the `ls -la` / file inspection under `/tmp/bank-verify-evidence-$RUN_ID/backlog-lifecycle/`.

## Gotchas

- `backlog claim` refuses to run in the main checkout; create a worktree (`git worktree add .worktrees/<branch> -b <branch>`) and run `claim` (and `done`) from inside it.
- `backlog status <id> todo` fails with exit `2` unless `--waits-on "<item|condition>"` is provided (or already set).
- `backlog add` titles are limited to <=5 words (`ADD_USAGE` in `bin/feature/work/backlog.mjs`).
- `backlog done` requires local date (`YYYY-MM-DD`); check `done/` by glob `verify-lifecycle-item-*.md` rather than hardcoding UTC date.
