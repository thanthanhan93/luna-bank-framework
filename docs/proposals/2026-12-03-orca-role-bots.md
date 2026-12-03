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
  `orca automations create --name <name> --bot Reviewer --once --by <now> --agent <cli> --model <id> [--effort <level>] --runs-in new --prompt "<brief>"`.
- **Brief:** the worktree path, the `<base-sha>..<head-sha>` range under review (as `prompts/agents/reviewer.md` requires), the item's `Intent`, and the lead's address for the reply; never the lead's conclusions.
- **Model from the preset:** `--agent`, `--model` and `--effort` come from the session preset's reviewer column (`prompts/protocol/dispatch.md` Presets) and the reviewer row of `prompts/pstack/models.md`, so every preset keeps working.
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

- **Today:** role-map is written on `PostToolUse` of `orchestration worker-start`, which returns a terminal handle, and read at `SessionStart` only when `ORCA_TERMINAL_HANDLE` is set (`adapters/agy/bank.mjs:111`).
  A bot run has no terminal handle, and `automations create` returns no session id before the run starts, so role-map is never written for it: a bot gets no role and receives the full main context, against the worker-role target in `docs/spec/memory/role-context.md` (Target).
- **Bot role from the bot home:** a bot is one function, so its role is its bot.
  At `SessionStart`, a session whose cwd is `~/.orca/bots/<name>` takes its role from the bot name (Reviewer → `reviewer`, Dispatcher → `dispatcher`, Brainstormer → `brainstormer`); no pre-launch registration is needed.
- **Session key for per-session state:** the session project list keys on `ORCA_AGENT_SESSION_ID` when `ORCA_TERMINAL_HANDLE` is empty.
- **Addressing bots:** a bot is reached as `bot:<name>`, never by a terminal handle; dispatcher registration in `.cache/roles/<project>/dispatcher` and the brainstormer handoff (`prompts/commands/brainstormer/SKILL.md`, `--to <terminal>`) take `bot:Dispatcher` when the dispatcher is a bot.

## Adapter layer

- **Prompts call bank, bank calls Orca:** prompts use neutral bank commands and one adapter maps them to Orca, so Orca can be replaced.
- **Today:** code spawns `orca` in three places: `bin/infra/orca.mjs`, `bin/feature/ledger-hook.mjs:175` and `bin/source/quota.mjs:47`; 7 prompt files call the Orca CLI directly.
  The adapter becomes the one owner of all of them.
- **Command set, from every Orca verb prompts and code use today plus the bot additions:**

  | Capability | Orca today |
  |---|---|
  | Open a run | `orchestration run-create` |
  | Start a worker by role, CLI, model and worktree | `orchestration worker-start` |
  | Send and receive results (`worker_done`, handoff) | `orchestration send`, `check`, `inbox` |
  | List workers and read one | `orchestration worker-list`, `worker-show` |
  | Find and name a tab or chat | `terminal list`, `terminal rename` |
  | Set worktree lineage and display name | `worktree set` |
  | Read and switch CLI accounts (quota) | `account list`, `account select` |
  | List projects, matched to bank projects by path | `repo list` |
  | Run a bot once on a chosen CLI and model | `automations create --bot --once` |

  `terminal list` is retired where it only served terminal-handle discovery for a bot dispatcher (`bot:<name>` replaces it).

## Bot folder ownership

Rule (owner 2026-12-03): what does not change at run time belongs to the framework; what the bot or its runs update belongs to the bank.

| File in `~/.orca/bots/<name>/` | What it is | Changes at run time | Owner |
|---|---|---|---|
| `SOUL.md` | Who the bot is and how it works; Orca loads it as the bot's role prompt and the bot changes it only when the owner asks | No | Framework: generated by `bank setup` from the shared behaviour file |
| `MEMORY.md`, `memory/` | Facts the bot keeps across chats | Yes | Bank: linked into the bot folder |
| `AGENTS.md`, `CLAUDE.md` | Orca's fixed bootstrap: points to `SOUL.md` and `MEMORY.md` and states the memory rules | No | Orca: rewritten by Orca, never edited |
| `bot.json` | Bot id, name, default CLI, avatar | Set in the Orca UI | Orca |

## Memory

- **Bank is the only memory:** rules, skills and knowledge stay in the bank; each role gets its part at load time through the role filter in `docs/spec/memory/role-context.md`.
- **No per-bot split of rules and skills yet:** on 2026-12-03, 1 of 40 bank rules names lead and 1 names reviewer.
- **Bot memory in the bank:** each bot's `MEMORY.md` and `memory/` folder are stored in the bank and linked into `~/.orca/bots/<name>/`, so `bank sync` carries them to another machine; they hold pointers, not lessons.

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

The `agy` injection timeout recorded as P13 in `docs/spec/memory/role-context.md` needs `ORCA_TERMINAL_HANDLE` set (`adapters/agy/bank.mjs:111` waits on role-map only then); a bot run has it empty, so the `agy` Reviewer run received glossary, protocol and rules at `SessionStart` (reported by the bot's own review run, 2026-12-03).

## Rejected

- **One bot per project:** a project-bound bot repeats today's one-tab-per-project cost.
- **A Reviewer bot that only starts reviewer workers:** the lead already does that, so the bot adds nothing.
- **Bank deriving the project from the current directory in a bot:** the bot folder is not a git repo.
- **Bot-private memory holding lessons:** curate cannot see it and other roles cannot reuse it.

## Build items

LBF-69 and LBF-70 run in parallel; LBF-71 waits on LBF-69; LBF-72 waits on LBF-69, LBF-70 and LBF-71.

1. LBF-69 Session project list and identity: project list with path matching and guard, bot role from the bot home, session key on `ORCA_AGENT_SESSION_ID`, bot addressing as `bot:<name>`.
2. LBF-70 Bank agent adapter layer: every Orca call in prompts and code goes through bank.
3. LBF-71 Bot shells from bank setup: `SOUL.md` generated from the shared behaviour files and bot `MEMORY.md` and `memory/` stored in the bank.
   Orca owns `AGENTS.md`, `CLAUDE.md` and `bot.json` and replaces edits to them (`~/.orca/bots/<name>/AGENTS.md`, line 9), so `bank setup` writes none of them.
4. LBF-72 Lead calls Reviewer bot: on its worktree with the preset's model, through the adapter, replacing the reviewer worker.
