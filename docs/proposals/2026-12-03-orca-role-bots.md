# Orca role bots

Date: 2026-12-03
Owner: than.an
Item: LBF-68 `lbf-68-orca-role-bots` (parent of LBF-69 to LBF-72 below)

## Choice

Dispatcher, Brainstormer and Reviewer each run as one Orca bot with one function that works across projects.
Today a role session is split per project: one dispatcher tab and one brainstormer tab per checkout.
The bank stays the single memory for all projects and all bots.
The terminal commands (`/dispatcher`, `/brainstormer`) stay as an entry point and read the same behaviour files as the bots.

## Bot shape

- **One bot per function:** each bot is one identity that knows many projects.
- **One chat per unit of work:** Dispatcher has one chat per item, Brainstormer one chat per topic, Reviewer one chat per review.
- **Lead and implementer stay Orca workers:** they are bound to a worktree and are not bots.

## Reviewer

- **The Reviewer bot reviews directly:** it reads the worktree and writes the review itself.
- **The lead calls it on its worktree:** at the step where the lead starts a reviewer worker today, it calls the Reviewer bot instead, before the PR opens:
  `orca automations create --bot Reviewer --once --by <now> --agent <cli> --model <id> --runs-in new --prompt "<brief>"`.
- **Brief:** the worktree path, the item's `Intent`, and the lead's address for the reply; never the lead's conclusions.
- **Model from the preset:** `--agent` and `--model` come from the session preset's reviewer column (`prompts/protocol/dispatch.md` Presets) and the reviewer row of `prompts/pstack/models.md`, so every preset keeps working.
- **Independent per review:** `--runs-in new` gives each review a fresh chat.
- **Standards per project:** the bot reads the project's repo `docs/policies/` and bank `rules/<project>/` and `knowledge/<project>/`.
- **PR-event trigger optional:** a GitHub automation (`github.pr_opened`, `github.pr_pushed`) is possible but is not the main path.

## Projects per chat

- **Declared at start, extendable:** the user names the chat's projects when it opens and adds a project when the work touches it.
- **Picked by approximate name:** the bot shows the project list from `orca repo list`, matched to bank projects by path, not by Orca name (Orca repo `cd-morpheus` points at folder `da-etl-catalogue-discovery`).
- **Kept in bank `.cache`:** the session registers its projects through a bank command, so a guard can read the list.
- **Guard:** an edit outside the listed projects is blocked, and the guard suggests the command that adds the project for the user to approve.
- **Bank takes the project from the session:** bank commands and start hooks read the session's project list; the current directory alone gives no project in a bot, which starts in `~/.orca/bots/<name>` (`bin/infra/git.mjs:19-23`).

## Session identity

- **Chat id when there is no terminal:** role-map and dispatcher registration key on `ORCA_AGENT_SESSION_ID` when `ORCA_TERMINAL_HANDLE` is empty.
- **Why:** today both key on the terminal handle, so a bot gets no role and receives the full main context, against the worker-role target in `docs/spec/memory/role-context.md` (Target).

## Adapter layer

- **Prompts call bank, bank calls Orca:** prompts use neutral bank commands and one adapter maps them to Orca, so Orca can be replaced.
- **Today:** Orca calls in code sit in `bin/infra/orca.mjs`; 7 prompt files call the Orca CLI directly.
- **Minimum command set, from the verbs prompts use today:**

  | Capability | Orca today |
  |---|---|
  | Start a worker by role, CLI, model and worktree | `orchestration worker-start` |
  | Send and receive results (`worker_done`, handoff) | `orchestration send`, `check`, `inbox` |
  | List workers and their state | `orchestration worker-list` |
  | Name a tab or chat | `terminal rename` |
  | List projects | `repo list` |
  | Run a bot once on a chosen CLI and model | `automations create --bot --once` |

## Memory

- **Bank is the only memory:** rules, skills and knowledge stay in the bank; each role gets its part at load time through the role filter in `docs/spec/memory/role-context.md`.
- **No per-bot split of rules and skills yet:** on 2026-12-03, 1 of 40 bank rules names lead and 1 names reviewer.
- **Bot memory in the bank:** each bot's `MEMORY.md` is stored in the bank and linked into `~/.orca/bots/<name>/`, so `bank sync` carries it to another machine; it holds pointers, not lessons.

## Evidence (smoke tests, 2026-12-03)

| Check | Result |
|---|---|
| Bot chat environment | `ORCA_TERMINAL_HANDLE` empty, `ORCA_AGENT_SESSION_ID` set, cwd `~/.orca/bots/<name>`, no `BANK_*` variables |
| Bank context at start | Glossary, protocol and rules injected on opencode, with no role |
| Model override | `--once` automation with `--agent claude --model sonnet` ran on the Sonnet alias in the bot folder, in a new chat |
| Session to bot | `orchestration send --to bot:<name> --chat new --type question` answers into the sender's inbox |
| Bot supervises a worker | Dispatcher bot started a worker and received its `worker_done` via `orchestration check --run <id> --wait` |
| Bot to bot | Brainstormer `--type handoff` to Dispatcher; the reply came back |
| Memory via symlink | The bot's edit and Orca's own annotation both landed in the symlink target |
| Lead-style review call | Reviewer bot on Sonnet read a repo worktree and mailed the result to the caller's terminal; the reported HEAD stat matched `git show --stat HEAD` |
| Reviewer on `agy` (reviewer CLI of `cheap` and `cross-family`) | `--agent antigravity --model gemini-4-neon-medium` ran on Gemini 4 Neon (Medium), read the repo HEAD (`396b9005`, matched `origin/main`) and mailed it back |

Bank context on an `agy` bot run was not checked; `docs/spec/memory/role-context.md` records an injection timeout under Orca launches (P13).

## Rejected

- **One bot per project:** a project-bound bot repeats today's one-tab-per-project cost.
- **A Reviewer bot that only starts reviewer workers:** the lead already does that, so the bot adds nothing.
- **Bank deriving the project from the current directory in a bot:** the bot folder is not a git repo.
- **Bot-private memory holding lessons:** curate cannot see it and other roles cannot reuse it.

## Build items

In order; item 1 blocks the rest.

1. LBF-69 Session project list and identity: project list with guard, and session identity on `ORCA_AGENT_SESSION_ID`.
2. LBF-70 Bank agent adapter layer.
3. LBF-71 Bot shells from bank setup: `SOUL.md` and `AGENTS.md` generated from the shared behaviour files, with bot `MEMORY.md` stored in the bank.
4. LBF-72 Lead calls Reviewer bot: on its worktree with the preset's model, replacing the reviewer worker.
