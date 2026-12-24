# Memory: adapters

## Purpose

The adapters serve `docs/goals.md` "bank-memory" by bringing bank context and checks to supported CLI sessions and recording sessions for curate.

## Terms

Shared terms are owned by `prompts/protocol/glossary.md`.
An **adapter** maps a host event to bank commands and maps their replies to the host.
A **child session** is an opencode session with a parent or one marked `BANK_DISPATCH=1`; a marked session without a parent is a **top-level worker**.

## Owners

- `prompts/bots/bot.md` and `prompts/commands/lead/SKILL.md` own dispatch behaviour.
- `prompts/protocol/protocol.md` § Bank and Guards owns agent use of the bank and guards.
- [README](README.md) owns context blocks, backlog sync and bank sync; [curator](curator.md) owns background curate; [guards](guards.md) owns guard decisions.

## Interfaces

- **Hosts**: Claude Code hooks and the opencode plugin receive session, prompt, tool, compaction and shutdown events; replies supply context or deny decisions.
- **Bank**: commands read context, guards, logs and configuration; write skill links, stubs, signals and background-job state.
- **Git**: setup installs checkout and merge hooks; those maintain the local graph and its freshness stamp.
- **Dispatch**: opencode reads `BANK_DISPATCH`; dispatch itself is owned by `prompts/bots/bot.md` and `prompts/commands/lead/SKILL.md`.
- **Detached spawns**: every adapter background child (signals, stubs, sweeps, shutdown `sync`) starts through `bin/infra/detach.mjs`, the one `bin/` module an adapter imports; it passes the child an env allowlist and the `BANK_TEST_RUN_ID` tag (`structure[boundary]`, `structure[detach]`).

## Steps

### 1. Install

**Trigger/Input**: `bank setup [--dry]` or `bank uninstall [--dry]`, framework checkout, bank, CLI installations and configuration.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| setup | normal | creates bank, CLI and global-instruction links (`~/.claude/CLAUDE.md` and `~/.gemini/GEMINI.md` as direct symlinks to `<repo>/prompts/global/CLAUDE.md`), installs plugins and skills, configures pstack, installs git hooks (symlink, or a marked chain block appended into a real foreign hook file) and runs `bank check` | - | test: bin/feature/setup/setup-skills.test.mjs "setup: normal run creates bank and CLI links, installs plugins and skills, configures pstack, installs git hooks and runs bank check"; chain: bin/feature/setup/setup-sheets-hooks.test.mjs "git hooks: foreign real post-commit is chained without conflict; one commit fires foreign then ledger; rerun does not duplicate" |
| guards | normal | deploys each repo guard folder into the bank file for file (extra bank files removed); when the bank guards root, scope or guard folder is a symlink it copies over the guard folder without deleting anything in the link target, then removes every real bank guard folder in any scope that the repo lacks, skipping hidden folders and a symlinked guards root, scope or guard folder, so nothing is deleted through a symlink | - | test: bin/feature/setup/setup.test.mjs "setup deploys every repo guard folder to the bank file for file, drops extra files, removes bank guards the repo lacks, is idempotent", "setup leaves a bank guard behind a symlinked guards root, scope or guard folder alone and reports matching copies ok", "setup with a symlinked scope copies a differing guard copy over the link without deleting a sentinel beside it"; unit: bin/entity/guard.test.mjs "deployGuardFolder: copies over a symlinked guards root or scope without deleting files in the target", "deployGuardFolder: copies into the target of a symlinked guard folder without deleting its files", "staleGuardFolders: lists bank guards the repo does not own in global and other scopes, skips repo-owned and hidden folders", "staleGuardFolders: a repo with no guards lists every real visible bank guard folder", "staleGuardFolders: skips a symlinked bank guards root, scope or guard folder" |
| guards | `--dry` | prints `would create`, `would update` or `would remove` for each guard change and changes nothing | - | test: bin/feature/setup/setup.test.mjs "setup --dry reports would remove for bank guards the repo lacks, deletes nothing and writes nothing" |
| git hook install | absent, our symlink, real foreign file, or foreign symlink | symlink when destination is absent or already our symlink; real foreign hook file gets an appended chain block marked `bank-hook-chain-start`/`bank-hook-chain-end` that invokes the repo hook fail-open (`... "$@" >/dev/null 2>&1 \|\| true`), never replacing or deleting foreign content; rerun re-appends when marker is missing (another tool's reinstall can drop it) and is a no-op when present; the block is the single ownership marker (owner: `gitHooksStep` / `installGitHook` in `bin/feature/setup/setup.mjs`) | foreign symlink is a conflict and left unchanged; resolve conflict and rerun | test: bin/feature/setup/setup-sheets-hooks.test.mjs "git hooks: foreign real post-commit is chained without conflict; one commit fires foreign then ledger; rerun does not duplicate" |
| agy skills | `~/.gemini` exists | links framework skills and commands into `~/.gemini/config/skills`; uninstall removes framework skill links only | conflicts preserve existing entries | test: bin/feature/setup/setup.test.mjs "agy links framework skills idempotently and uninstall preserves unrelated configuration" |
| Orca bots | managed bot homes exist (`reviewer`, or any bot home with `bank-bot.json`) | renders each managed bot's `SOUL.md` (`prompts/bots/bot.md` with `{ name, repos, preset }` from `bank-bot.json` for project bots, or `prompts/agents/reviewer.md` for `reviewer`, no frontmatter), links `MEMORY.md` and `memory/` to `bank:work/global/bots/<slug>/` (a real `MEMORY.md` and `memory/` move into the bank first), leaves unmanaged bot homes and Orca files (`AGENTS.md`, `CLAUDE.md`, `bot.json`) unchanged; rerun reports `ok` only; `--dry` changes nothing; no managed bot homes: no `[Orca bots]` section and nothing created | an invalid `bank-bot.json`, a real `MEMORY.md` beside a different bank copy, or a foreign `MEMORY.md` symlink is a conflict left unchanged (other valid bots still sync); setup exits 1 | test: bin/feature/setup/setup-bots.test.mjs "fresh run renders SOUL.md for multi-repo, single-repo, and static reviewer bots; leaves unmanaged bots and Orca files untouched", "existing real MEMORY.md content moves into bank and survives through symlink", "second run prints no created or updated lines for Orca bots and exits 0", "--dry changes nothing for seeded bots", "missing bot homes: no Orca bots section and nothing created", "invalid bank-bot.json reports conflict, exits 1, and still syncs valid sibling bots", "real MEMORY.md plus existing different bank copy reports conflict, exits 1, leaves both untouched", "foreign symlink at bot MEMORY.md with absent bank copy reports conflict and exits 1 under --dry" |
| uninstall | after setup | removes the links setup made (`bank` bin, framework and bank links, Claude skills, rules, agents and pstack playbooks, opencode plugin and commands), runs Claude plugin uninstall and marketplace remove, keeps foreign links and bank data; a second run removes nothing; `--dry` removes nothing | - | test: bin/feature/setup/uninstall.test.mjs "setup then uninstall removes symlinks and runs plugin uninstall; bank data kept", "--dry removes nothing" |
| uninstall | Orca bot memory linked | restores bot `MEMORY.md` and `memory/` as real copies, keeps `SOUL.md` and the bank copy; `--dry` prints `would restore` and keeps the links | - | test: bin/feature/setup/uninstall.test.mjs "uninstall restores Orca bot memory links as real copies and keeps the bank copy" |
| graphify | installed | runs `graphify install --platform` for Claude and opencode; dry run reports the commands instead | - | test: bin/feature/setup/setup-skills.test.mjs "graphify step: installed runs graphify install --platform for claude and opencode; --dry reports commands instead" |
| graphify | absent | prints installation guidance; does not count a conflict | install graphify and rerun setup | test: bin/feature/setup/setup-skills.test.mjs "graphify step: installs per-CLI skills, fail-open without the CLI" |
| graphify install | command fails | reports the failed platform and counts a conflict; setup exits 1 | other platforms still attempted; rerun after repair | test: bin/feature/setup/setup-skills.test.mjs "graphify install: failing platform reports error, counts conflict, exits 1, and still attempts other platforms" |
| link or configuration | conflicting existing entry | reports conflict and leaves the entry unchanged; setup exits 1 | resolve conflict and rerun | test: bin/feature/setup/setup.test.mjs "setup: conflicting link or configuration entry reports conflict, leaves entry unchanged, and exits 1" |
| pstack source or proposed playbooks | preflight fails | reports failure and counts a conflict; pstack mutations and playbook links are skipped | fix source or playbooks and rerun | test: bin/feature/setup/setup-pstack.test.mjs "setup: pstack source or proposed playbooks preflight failure skips pstack mutations and playbook links, exits 1" |
| dependency fetch | fails with no valid existing copy | reports failure; setup exits 1 | rerun after restoring access | test: bin/feature/setup/setup.test.mjs "bank setup missing dependency version on fetch error continues setup but exits 1" |
| final check | fails | reports check findings; setup exits 1 | fix findings and rerun | test: bin/feature/setup/setup.test.mjs "setup: failing final bank check reports findings and exits 1" |

Agy project instructions load through the project's `AGENTS.md`.
Setup links global instructions: `~/.claude/CLAUDE.md` and `~/.gemini/GEMINI.md` are direct symlinks to `<repo>/prompts/global/CLAUDE.md` (the Gemini link only when `~/.gemini` exists); a link to `bank:config/CLAUDE.md` is relinked, a real file or a foreign link is a conflict left unchanged, and setup never seeds the target (owner: `globalInstructionsStep` in `bin/feature/setup/setup.mjs`; `bank check` warns otherwise via `globalInstructionWarns` in `bin/feature/bank/check.mjs`).

### 2. Session start: main inject

**Trigger/Input**: Claude Code `SessionStart` or opencode context hook; session directory and bank.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| Claude Code startup, clear or compact | normal | glossary, both protocol parts (`--part 1`, `--part 2`), rules and skills commands run (no INDEX) | - | test: bin/feature/bank/sync-commit.test.mjs "Claude Code SessionStart startup/clear/compact: runs glossary, protocol, rules and skills commands" |
| Claude Code resume or fork | normal | rules and skills commands run | - | test: bin/feature/bank/sync-commit.test.mjs "Claude Code SessionStart resume/fork: runs rules and skills commands only" |
| opencode main session | normal | glossary, protocol, global and project rules and skills are joined in that order and cached per session | - | test: adapters/opencode/bank.test.mjs "opencode main session: joins glossary, protocol, global and project rules and skills in order and caches per session" |
| opencode session lookup | fails | fallback directory and main-session treatment used; result not cached | next context call retries lookup | test: adapters/opencode/bank.test.mjs "session lookup failure: falls back to ctx.location, does not cache" |
| opencode session lookup | has no directory | fallback directory and main-session treatment used; result not cached | next context call retries lookup | test: adapters/opencode/bank.test.mjs "opencode session lookup: empty directory falls back to ctx.location and main-session treatment, uncached, retries next call" |
| context command | bank missing | the affected block is absent, except a context-building exception can produce an error line as context | session continues; next trigger retries | test: bin/feature/session/context.test.mjs "context commands with missing bank: every block is absent and exits 0" |
| context command | switched off | the affected block is absent, except a context-building exception can produce an error line as context | session continues; next trigger retries | test: bin/feature/session/context.test.mjs "context off/on/status: switch gates rules, index, skills; glossary and protocol stay on" |
| context command | command fails | the affected block is absent, except a context-building exception can produce an error line as context | session continues; next trigger retries | test: adapters/opencode/bank.test.mjs "context command failure: failed context command omits only that block in opencode; context-building exception prints an error line" |
| `bank check` | whole session-start load exceeds `CONTEXT_WARN` | warns for that scope, counting glossary, protocol, global rules and skill descriptions, and enabled project rules and skills | warning only; no load-time enforcement | test: bin/feature/bank/check.test.mjs "check: CONTEXT_WARN counts glossary, protocol, global rules and skills, plus enabled project parts, warning only" |

### 3. Session start: background jobs

**Trigger/Input**: session start and opencode plugin setup; bank and session directory.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| Claude Code session start | normal | runs skill sync, log sweep, backlog sync, due audit snapshot and background curate | - | test: bin/feature/bank/sync-commit.test.mjs "Claude Code SessionStart background jobs: runs skills-sync, log-sweep, backlog sync, due audit snapshot and curate-bg" |
| opencode plugin setup | normal | starts a detached log sweep | - | test: adapters/opencode/bank.test.mjs "plugin setup spawns log-sweep --bg: an idle transcript under HOME gets a stub, setup does not wait for it" |
| opencode context | normal: session lookup succeeds | starts backlog sync in that directory; main sessions also sync skills and start background curate and due audit | - | test: adapters/opencode/bank-lifecycle.test.mjs "opencode context: successful lookup starts backlog sync in session dir; main session also syncs skills and starts curate-bg and due audit" |
| opencode context under `opencode serve` | process argv has `serve` | `backlog sync`, `curate-bg`, and `audit snapshot` inherit the session-handle map entry (with `ORCA_AGENT_SESSION_ID` cleared); `log-sweep` and shutdown `sync` clear both | - | test: adapters/opencode/bank.test.mjs "opencode serve detached spawns: background jobs carry session handle and drop ORCA_AGENT_SESSION_ID; log-sweep and END drop both" |
| background spawn | fails | logs an error; session continues | job did not run; a later trigger can retry | test: adapters/opencode/bank-lifecycle.test.mjs "detached background spawn failure (session dir missing) is logged and does not crash the process" |
| opencode lookup | fails | skips backlog sync, curate and audit for that call | next successful lookup can start them | test: adapters/opencode/bank-lifecycle.test.mjs "opencode lookup failure: skips backlog sync, curate-bg and audit snapshot until a later lookup succeeds" |

### 4. Subagent start

**Trigger/Input**: Claude Code `SubagentStart` (or `SessionStart` for an Orca-dispatched worker role or Reviewer bot), or first opencode context call for a child, worker-role or Reviewer bot session.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| child | normal | injects subagent context and runs the subagent-start guard; opencode runs that guard once per child session | - | test: adapters/opencode/bank-lifecycle.test.mjs "subagent start: injects subagent context and runs subagent-start guard (once per child on opencode)" |
| Orca-dispatched worker role | `ORCA_TERMINAL_HANDLE` maps to a worker role in `ROLE_MODES` (`bin/entity/role-map.mjs`) | receives subagent rules and skills only (no glossary, protocol, index, stubs or bg curate), runs `subagent-start` guard, and carries `top_level_worker: true` in guard events | absent after `BANK_ROLE_MAP_WAIT_MS` poll logs miss and fails open to full main context | test: bin/feature/session/context.test.mjs "context: ORCA_TERMINAL_HANDLE trims worker roles to subagent group, keeps lead full, and fails open on miss" |
| Orca-dispatched lead | `ORCA_TERMINAL_HANDLE` maps to `lead` | receives full main context, writes stubs, and runs bg jobs (overrides legacy `BANK_DISPATCH=1`) | - | test: adapters/opencode/bank.test.mjs "role map: ORCA_TERMINAL_HANDLE splits lead from worker role and fails open on miss"; test: adapters/opencode/bank.test.mjs "role map: lead handle with legacy BANK_DISPATCH=1 keeps main session: main context, turn stub, backlog sync, curate-bg and audit" |
| Orca-dispatched worker under `opencode serve` | process argv has `serve`; `bank-session-handle` TUI plugin binds the tab's active non-child session in `bank:.cache/opencode-session-handles/<sid>.json` once, never overwriting | role resolves from the session-handle map, never from the server's inherited `ORCA_TERMINAL_HANDLE` or `ORCA_AGENT_SESSION_ID`; a session without a map file keeps main context | - | test: adapters/opencode/bank.test.mjs "role map under opencode serve: role comes from the session-handle map, never server env or prompt text; missing map keeps main" |
| Orca-dispatched worker under `opencode serve` (late map) | map file `bank:.cache/opencode-session-handles/<sid>.json` appears after first `W.session` | drops cached session and system prompt entries for `<sid>` and resolves the worker role on the next `W.session` or `context` call | - | test: adapters/opencode/bank.test.mjs "role map under opencode serve: map file written after first W.session (session.created or context) invalidates cache and resolves worker role" |
| bot session | `ORCA_TERMINAL_HANDLE` empty, `cwd` under `~/.orca/bots/<Name>` | Reviewer bot receives subagent rules and skills (plus `subagent-start` guard on opencode and Claude Code) and writes no stub; a project bot with `bank-bot.json` resolves to role `bot` and receives only the parts named in `prompts/bots/bot.md` `context:` frontmatter (`bin/entity/bot.mjs`, `bin/feature/session/context.mjs`); no role-map poll wait | unmanaged bot homes (no `bank-bot.json`) and non-bot cwds resolve to no role and keep main context | test: bin/feature/session/context.test.mjs "context and context role: bot home cwd trims Reviewer to rules+skills, project bot to context: list, and keeps checkout full"; agy: adapters/agy/bank.test.mjs "bot home SessionStart: Reviewer bot gets subagent group and writes no stub; project bot gets context: list; checkout keeps main set"; opencode: adapters/opencode/bank.test.mjs "bot home session: Reviewer bot gets subagent context + guard; project bot gets context: list; checkout keeps main set" |
| opencode marked worker | normal | uses child context; guard payload identifies the session as an agent, and a parentless marked worker carries `top_level_worker: true` | - | test: adapters/opencode/bank-lifecycle.test.mjs "opencode marked worker: uses child context and sends agent_id, with top_level_worker: true only when parentless" |
| subagent context | bank missing | no subagent context | session continues | test: bin/feature/session/context.test.mjs "context subagent with missing bank: prints nothing for claude and opencode, exits 0" |
| Claude Code subagent context | combined output exceeds `OUT_MAX` | skills are dropped and a warning goes to stderr | rules remain; omitted skills are not injected | test: bin/feature/session/context.test.mjs "context subagent --cli claude: over the cap drops skills first, one stderr warning; skills ride along when it fits" |

### 5. Prompt submit

**Trigger/Input**: Claude Code `UserPromptSubmit` or opencode prompt hook; prompt and session.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| prompt | normal | runs prompt-submit guard; Claude Code also runs context check | - | test: adapters/opencode/bank-guards.test.mjs "prompt submit: runs prompt-submit guard on both CLIs and context-check on Claude Code" |
| opencode guard reply | block | prompt hook throws the block reason | prompt text remains unchanged | test: adapters/opencode/bank-guards.test.mjs "prompt-submit block wins: the throw leaves the prompt text unchanged" |
| opencode prompt | empty text | no guard command runs | prompt proceeds | test: adapters/opencode/bank-guards.test.mjs "prompt-submit: empty or missing prompt text spawns no guard" |
| opencode prompt | missing text | no guard command runs | prompt proceeds | test: adapters/opencode/bank-guards.test.mjs "prompt-submit: empty or missing prompt text spawns no guard" |
| opencode guard call | timeout | no block or inject | prompt proceeds | test: adapters/opencode/bank-guards.test.mjs "prompt-submit: crash, garbage and hang let the prompt through unchanged" |
| opencode guard call | invalid reply | no block or inject | prompt proceeds | test: adapters/opencode/bank-guards.test.mjs "prompt-submit: crash, garbage and hang let the prompt through unchanged" |
| opencode guard call | error | no block or inject | prompt proceeds | test: adapters/opencode/bank-guards.test.mjs "prompt-submit: crash, garbage and hang let the prompt through unchanged" |

### 6. Before tool

**Trigger/Input**: Claude Code `PreToolUse` or opencode execute-before hook; tool name, input, session and cwd.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| tool call | normal | runs before-tool guard; Bash also runs git guard and `ledger-hook` (writes role-map spawning marker on `orca orchestration worker-start`); Claude Code Agent calls run isolation check | - | test: adapters/opencode/bank-guards.test.mjs "before tool: runs before-tool guard, git-guard on Bash/shell, and agent-isolation on Claude Agent calls"; test: adapters/opencode/bank-guards.test.mjs "opencode shell execute.before (unrecorded hook.tool.execute.before) calls ledger-hook with PreToolUse; edit does not"; test: adapters/agy/bank.test.mjs "PreToolUse run_command spawns ledger-hook and writes spawning marker for worker-start; write_file does not" |
| opencode `subagent` tool call | normal | guards and `ledger-hook` see tool name `Agent`, so a `match-tool: Agent` guard fires on opencode | - | test: adapters/opencode/bank-guards.test.mjs "opencode subagent tool reaches before-tool guards as Agent, so match-tool Agent guards fire on opencode" |
| agy `invoke_subagent` child tool call | `conversation_summaries.db` row names a parent | guard payload carries `agent_id` (the child conversation id) and `agent_type` (the row's `agent_name`), also on after-tool and prompt-submit, so per-subagent guards such as `tool-cap-block` apply; a main session carries neither | no DB, row or parent: the call is treated as a main session | test: adapters/agy/bank.test.mjs "guard events of an invoke_subagent child carry agent_id and agent_type from conversation_summaries.db, so tool-cap-block caps self and research and never the parent" |
| Claude Code tool call | normal | `tool-event --scan-transcript` appends each new `is_error` tool result from the session transcript once as a failed tool event (tool, exit code, first error line); already-scanned timestamps and subagent transcripts are skipped | missing bank: nothing written, no scan state | test: bin/feature/work/tool-event.test.mjs "toolEventHook --scan-transcript: appends new claude is_error tool_results and skips already-scanned ts" |
| opencode before-tool guard | block | throws reason and caches the verdict; a matching permission evaluation sets deny | - | test: adapters/opencode/bank-guards.test.mjs "guard deny path: permission.evaluate sets deny for the matching call when the throw was swallowed" |
| opencode git guard | denies | throws git guard reason before applying the other guard reply | - | test: adapters/opencode/bank-guards.test.mjs "opencode git guard: deny throws git-guard reason before applying before-tool guard reply" |
| git guard lookup or guard call | error | no denial from that failed call | tool proceeds unless another check denies it | test: adapters/opencode/bank-guards.test.mjs "before tool: git-guard or guard error produces no denial and allows other checks to decide" |
| git guard lookup or guard call | timeout | no denial from that failed call | tool proceeds unless another check denies it | test: adapters/opencode/bank-guards.test.mjs "before tool: git-guard or guard timeout produces no denial and allows other checks to decide" |

### 7. After tool

**Trigger/Input**: Claude Code `PostToolUse` or opencode execute-after hook; tool input and result.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| successful opencode tool result | normal | runs after-tool guard and appends injected context to the result | - | test: adapters/opencode/bank-guards.test.mjs "after-tool inject: a successful call gets the context pushed as a text part; the payload is canonical" |
| opencode tool result | nonzero numeric exit | skips guard | result unchanged | test: adapters/opencode/bank-guards.test.mjs "after-tool: a failed tool call (result.metadata.exit != 0) spawns no guard and pushes nothing" |
| opencode tool result | content is not an array | skips guard | result unchanged | test: adapters/opencode/bank-guards.test.mjs "after-tool: non-array result.content skips guard and leaves result unchanged" |
| tool result | any CLI (`--cli claude`, `opencode`, `agy`) | `tool-event` appends a tool event with CLI, tool, `ok`, exit code and error text | - | test: bin/feature/work/tool-event.test.mjs "toolEventHook: records claude, opencode, and agy tool events" |
| `tool-event` stdin | malformed | exits 0 with empty stdout; no event | tool proceeds | test: bin/feature/work/tool-event.test.mjs "bank tool-event CLI: exits 0 with empty stdout on malformed stdin" |
| guard call | error | no injected context | result unchanged | test: adapters/opencode/bank-guards.test.mjs "after-tool: allow, crash, garbage and hang push nothing and do not throw" |
| guard call | invalid reply | no injected context | result unchanged | test: adapters/opencode/bank-guards.test.mjs "after-tool: allow, crash, garbage and hang push nothing and do not throw" |

### 8. Turn end: context check

**Trigger/Input**: Claude Code `UserPromptSubmit`, `Stop`, or `PostToolUse` (lead only); opencode completed turn or successful tool call (lead only); agy `PreInvocation` (invocation 0, top-level only; child skipped), `PreInvocation` (invocation > 0, top-level lead only; child skipped), or `Stop` (`continuationActive` forwarded as `stop_hook_active`); transcript (Claude `assistant` usage or agy `PLANNER_RESPONSE` `input_tokens` + `cache_read_tokens` and `created_at` timestamp) or token usage and session.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| main session | normal | context check can issue a context-size warning or log nudge; opencode holds the reply for later context calls | - | test: adapters/opencode/bank-sessions.test.mjs "turn end context check: main session emits context-size warning or log nudge, held by opencode for later context calls" |
| lead session (role-map `lead`, session role `lead`, or kickoff prompt matching `/lead` or `prompts/commands/lead/SKILL.md`, which records the session role and calls `writeRoleEntry` when the handle is unregistered) | context over `context.lead_handoff_tokens`, `UserPromptSubmit`, `PostToolUse` (mid-turn, top-level lead session only: subagent calls carrying `agent_id` and agy child `PreInvocation` calls are skipped) or the first `Stop` of the session | lead handoff text on `UserPromptSubmit` and `PostToolUse`; `Stop` replies `decision: block` (translated to `decision: continue` on agy) once per session (one marker shared by `PostToolUse` and `Stop`, so a `Stop` after a `PostToolUse` warning is silent); the `warn_tokens` text is never sent to a lead | - | test: bin/feature/session/context-check.test.mjs "context-check: a lead past 220k gets the handoff warning on UserPromptSubmit even when BANK_CTX_WARN_TOKENS disables the main warning", "context-check: a lead past 220k is blocked once on Stop without stop_hook_active, then silent", "context-check: a lead past 220k gets the handoff warning mid-turn on PostToolUse, once, and a later Stop stays silent", "context-check: a lead subagent PostToolUse (agent_id) is silent and leaves no mark, the lead call still warns once", "context-check: lead key env override fires mid-turn on PostToolUse at low tokens", "context-check: PostToolUse is silent for non-lead main sessions and worker roles"; test: adapters/agy/bank.test.mjs "PreInvocation invocationNum > 0: lead crossing 220k in PLANNER_RESPONSE transcript gets injectSteps without turn nudge", "PreInvocation invocationNum > 0: agy child subagent sharing lead handle does not receive lead handoff warning", "Stop: translates lead context-check block to continue and forwards continuationActive as stop_hook_active" |
| non-lead main session (bot, user session) | context over `context.warn_tokens` | old warning, `Stop` only in a hook loop; no handoff text | - | test: bin/feature/session/context-check.test.mjs "context-check: dispatcher and other main sessions keep the old warning and never see the handoff text" |
| opencode lead session | successful tool call with the last step's tokens at or past `context.lead_handoff_tokens` | lead handoff text appended to that tool result, once until the next compaction ends; under the limit no `context-check` runs; workers and subagents are skipped; the adapter asks `context-check` whether the session is a lead, so a role registered after session start counts | a failed tool call carries no warning, the next successful one does; an empty reply leaves the check armed | test: adapters/opencode/bank-guards.test.mjs "opencode lead mid-turn: under the lead limit a tool call adds no text and spawns no context-check", "opencode lead mid-turn: the first tool call past the limit carries the handoff text, later and parallel calls add nothing, turn end stays silent", "opencode lead mid-turn: BANK_CTX_LEAD_HANDOFF_TOKENS lowers the limit, an invalid value keeps the default", "opencode lead mid-turn: a failed tool call carries no warning, the next successful one does", "opencode lead mid-turn: a role registered after the session started is warned at the next tool call", "opencode worker and subagent past the lead limit: no tool-result warning and no context-check" |
| opencode lead session | turn ends past the limit with no tool-result warning since the last compaction ended | handoff text held for later context calls until the next turn end; it counts as the one warning; a turn end after a warning sends only the log nudge | - | test: adapters/opencode/bank-guards.test.mjs "opencode lead turn end: a turn that passes the limit with no later tool call warns in later context calls, and the next tool call does not repeat it; again after a compaction ends", "opencode lead turn end: the log nudge still arrives after a mid-turn handoff warning" |
| opencode non-lead main session | context over `context.warn_tokens` | old warning at every turn end, nothing in tool results | - | test: adapters/opencode/bank-guards.test.mjs "opencode non-lead main session: no tool-result warning, the old warning at every turn end" |
| opencode turn | empty context-check reply | clears prior stored warning | next completed turn checks again | test: adapters/opencode/bank-sessions.test.mjs "opencode turn end: empty context-check reply clears prior warning and next turn checks again" |
| opencode turn | invalid context-check reply | clears prior stored warning | next completed turn checks again | test: adapters/opencode/bank-sessions.test.mjs "opencode turn end: invalid context-check reply clears prior warning and next turn checks again" |
| transcript or event | unreadable | no warning for this call | session proceeds; later events can retry | test: bin/feature/session/context-check.test.mjs "context-check: unreadable transcript produces no warning and exits 0; later readable transcript warns" |
| transcript or event | invalid | no warning for this call | session proceeds; later events can retry | test: bin/feature/session/context-check.test.mjs "context-check: invalid event stdin or invalid transcript lines produce no warning and exit 0; later valid input warns" |

### 9. Compact

**Trigger/Input**: Claude Code `PreCompact`, opencode compaction hook (compaction start) or `session.compaction.ended`; session and transcript.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| compaction | normal | Claude Code runs stub, context check and pre-compact guard; opencode clears cached context and warning and starts a stub | - | test: adapters/opencode/bank-sessions.test.mjs "compaction: Claude Code runs stub, context-check and pre-compact guard; opencode clears cached context and warning and starts stub" |
| opencode main session | `session.compaction.ended` | runs `context-check` with `PreCompact`, which removes the warning marker, drops the stored token count and re-arms the lead handoff warning: past the limit again gives one more; tool calls between the compaction start and its end get no second warning | a compaction that never ends leaves the warning spent | test: adapters/opencode/bank-guards.test.mjs "opencode lead mid-turn: a compaction still running stays silent, its end (unrecorded session.compaction.ended) re-arms exactly one more warning" |
| opencode pre-compact guard | unrouted | no pre-compact guard call | compaction continues without that check | test: adapters/opencode/bank-guards.test.mjs "no guard call for an UNROUTED opencode moment: compaction and turn end spawn no `guard run`" |
| stub | write fails | no updated stub for this call | later turn, end or sweep can retry | test: bin/feature/session/log-stub.test.mjs "log-stub: write failure exits 0 with no updated stub, later call retries" |

### 10. Session end

**Trigger/Input**: Claude Code `SessionEnd`, opencode completed turn or location shutdown; session record and cwd.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| end | normal | Claude Code runs stub then background sync; opencode writes main-session turn stubs and on shutdown starts end stubs followed by sync | - | test: adapters/opencode/bank-sessions.test.mjs "session end: Claude runs stub then sync --bg; opencode writes turn stubs and shutdown runs end stubs then sync --bg" |
| session | missing bank | no stub | later sweep can retry eligible sessions | test: bin/feature/session/log-stub.test.mjs "log-stub: missing bank writes no stub and exits 0; later sweep retries once bank exists" |
| session | invalid id | no stub | later sweep can retry eligible sessions | test: bin/feature/session/log-stub.test.mjs "log-stub: invalid session id writes no stub and exits 0" |
| session | no project | no stub | later sweep can retry eligible sessions | test: bin/feature/session/log-stub.test.mjs "log-stub: no project writes no stub and exits 0" |
| session | no usable user text | no stub | later sweep can retry eligible sessions | test: bin/feature/session/log-stub.test.mjs "log-stub: transcript whose only user records are /clear markup writes no stub; /clear then a real turn still does" |
| opencode export | fails | pointer-only stub can be written | curate treats an unpaired stub as noise | test: bin/source/opencode.test.mjs "opencode export failure: writes pointer-only stub that curate prep treats as noise" |
| process | killed before end event | end hook does not run | later sweep can close eligible sessions | test: bin/feature/session/log-sweep.test.mjs "log-sweep CLI: exit 0, empty stdout, stub closed at the last record; second run writes nothing" |

### 11. Git graph maintenance

**Trigger/Input**: git post-checkout for a new worktree or post-merge; main checkout graph and graphify availability.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| new worktree | main graph stamp matches the new HEAD | copies main graph first and stamps the copy | - | test: bin/feature/setup/setup-sheets-hooks.test.mjs "post-checkout hook: matching main graph stamp copies main graph and stamps the copy without invoking graphify" |
| new worktree | main graph stamp differs from the new HEAD; update is available | copies main graph first, updates then stamps | - | test: bin/feature/setup/setup-sheets-hooks.test.mjs "post-checkout hook: stale main graph stamp with update available copies main graph, runs update, and stamps" |
| new worktree | main graph stamp differs from the new HEAD; update is unavailable | copies main graph first, extracts then stamps | - | test: bin/feature/setup/setup-sheets-hooks.test.mjs "post-checkout hook: stale main graph stamp without update copies main graph, runs extract, and stamps" |
| new worktree | main graph unavailable | extracts a graph and stamps it | - | test: bin/feature/setup/setup-sheets-hooks.test.mjs "post-checkout hook: main graph unavailable extracts a graph and stamps it" |
| post-merge | normal | appends a ledger `merge` event for the local merge (branch, last commit subject; not `PR <n>`, so `isPrMerge` readers skip it), extracts the graph, attempts clustering and stamps the extraction result | - | test: bin/feature/work/ledger.test.mjs "git hooks post-commit and post-merge record commit and merge in action ledger with CLI/role resolution"; graph: bin/feature/setup/setup-sheets-hooks.test.mjs "post-merge hook: extracts graph, attempts clustering, and stamps extraction result" |
| copy, graphify or hashing | fails | writes a failed stamp when possible; git action is not blocked | graph can be stale; repair and rebuild | test: bin/feature/setup/setup-sheets-hooks.test.mjs "git graph hooks: copy or graphify failure writes failed stamp when possible, a hook without node writes none, and none blocks git" |
| copy, graphify or hashing | times out | writes a failed stamp when possible; git action is not blocked | graph can be stale; repair and rebuild | test: bin/feature/setup/setup-sheets-hooks.test.mjs "git graph hooks: graphify timeout writes failed timeout stamp and does not block git" |

## opencode

The opencode plugin (`adapters/opencode/bank.js`) is symlinked to `~/.config/opencode/plugins/memory-bank.js` by `bank setup`, which also links `adapters/opencode/session-handle` to `~/.config/opencode/bank-session-handle`, adds `./bank-session-handle` to `~/.config/opencode/cli.json` when present (both removed by `bank uninstall`), links repo and curate agents into `~/.config/opencode/agents/`, and links framework commands (including `curate`) into `~/.config/opencode/commands/<name>.md`, removing dangling command links that point into the framework (same policy as the agent links).
`git-guard` runs in `ctx.tool.hook("execute.before")` on shell/bash calls, which requires opencode 2.1.0+ (opencode 2.0.26 has no before-tool hook).
The plugin imports `../../bin/infra/detach.mjs` relatively; Node resolves the symlink to its real path first, so the import works from `~/.config/opencode/plugins/memory-bank.js` (probed 2026-12-12: a temp-dir symlink to `adapters/opencode/bank.js` loads under `node` and under `bun`). The shutdown `node -e` script loads the module by absolute file URL passed in argv.
On the `compaction` hook, the adapter clears cached session context and context-guard warnings before starting a stub.

## agy

The agy adapter translates startup, invocation, tool and stop events to bank commands.
Its setup, event mappings and agy-only event gaps are documented in [`adapters/agy/README.md`](../../../adapters/agy/README.md).
Its `PostToolUse` payload and `canonicalEvent` omit `tool_response`, so AGY-originated `pr:open` calls cannot satisfy the parsed `pr` gate in `ledger-hook`.
A `worker-start` with no parsed receipt takes its `dispatchId` from `recoverDispatches` (`bin/feature/work/ledger-hook.mjs`): the newest `ready` or `running` dispatch in `orca orchestration worker-list` whose workspace is the `--worktree` path and which has no ledger `dispatch` row yet.

## Parity

One row per bank command a hook or adapter calls; cells are machine-parsed.

| Command | Claude Code | opencode | agy |
|---|---|---|---|
| `agent-isolation` | done: PreToolUse (Agent) | n/a: Claude Agent tool isolation field has no counterpart | n/a: Claude Agent tool isolation field has no counterpart in agy invoke_subagent |
| `backlog sync` | done: SessionStart | done: context hook | done: SessionStart |
| `context glossary` | done: SessionStart | done: context hook | done: SessionStart |
| `context index` | n/a: manual CLI command only (removed from SessionStart) | n/a: manual CLI command only (removed from context hook) | n/a: manual CLI command only (removed from SessionStart) |
| `context protocol` | done: SessionStart (--part 1, --part 2) | done: context hook | done: SessionStart |
| `context role` | n/a: hooks read role map directly | done: context hook | done: SessionStart |
| `context rules` | done: SessionStart | done: context hook (--global) | done: SessionStart (--global) |
| `context skills` | done: SessionStart | done: context hook | done: SessionStart |
| `context subagent` | done: SubagentStart | done: context hook (child or dispatched) | done: SessionStart (invoke_subagent child); Orca worker gets rules + skills via SessionStart |
| `context-check` | done: UserPromptSubmit, Stop, PreCompact, PostToolUse (top-level lead only, `agent_id` calls skipped) | done: session.step.ended / turn end, execute.after (top-level lead only; workers and subagents skipped), session.compaction.ended | done: PreInvocation (invocation 0, top-level only; child skipped), PreInvocation (invocation > 0, top-level lead only; child skipped), Stop (block -> continue; continuationActive -> stop_hook_active) |
| `audit snapshot` | done: SessionStart | done: context hook, main session only | done: SessionStart |
| `curate-bg` | done: SessionStart | done: context hook | done: SessionStart |
| `git-guard` | done: PreToolUse (Bash) | done: execute.before | done: PreToolUse (run_command) |
| `guard run` | done: SessionStart (subagent-start, Orca worker roles), UserPromptSubmit, PreToolUse, PostToolUse, PreCompact, SubagentStart | done: prompt, execute.before, execute.after, context (pre-compact unrouted) | done: PreInvocation (invocation 0), PreToolUse, PostToolUse (no inject channel); no PreCompact or SubagentStart |
| `guard signal` | n/a: Claude Code invokes hooks/hooks.json directly without a JS adapter | done: adapter error reporting | done: adapter error reporting |
| `ledger-hook` | done: PreToolUse (Bash), PostToolUse (Agent, Bash), PostToolUseFailure (Bash), SubagentStart, SubagentStop | done: execute.before (shell), execute.after (subagent, shell; failed shell as PostToolUseFailure), session.inbox.enqueued (subagent) | done: PreToolUse (run_command), PostToolUse (invoke_subagent, run_command; error as PostToolUseFailure), Stop (child) |
| `log-stub` | done: SessionEnd, PreCompact | done: turn end, compaction, location.shutdown | done: Stop |
| `log-sweep` | done: SessionStart | done: setup | done: SessionStart |
| `skills-sync` | done: SessionStart | done: context hook | done: SessionStart |
| `sync` | done: SessionEnd | done: location.shutdown | done: Stop (approximates SessionEnd) |
| `tool-event` | done: PostToolUse, PreToolUse (--scan-transcript) | done: execute.after | done: PostToolUse |

## Invariants

| Behaviour | Proven by |
|---|---|
| Failed opencode awaited calls return no reply and do not themselves deny the host action. | test: adapters/opencode/bank-guards.test.mjs "invariant: failed opencode awaited calls return no reply and never deny the host action" |
| opencode guard failure notices go to stderr, not into session context. | test: adapters/opencode/bank-guards.test.mjs "guard systemMessage on every routed moment puts nothing in the session, still runs the guard (which records the signal), and fails open" |
| opencode child sessions do not write session stubs or start background curate. | test: adapters/opencode/bank-sessions.test.mjs "invariant: opencode child sessions write no session stubs and start no background curate" |

## Reference

- `docs/map.md`; `docs/overview/04-adapter-parity.html`; `docs/policies/hook-standards.md`.
- `docs/proposals/2026-11-11-hook-standards.md`; `docs/proposals/2026-11-10-agent-isolation-hook.md`.
- `docs/research/cli-effect-parity/matrix.md` records host observations and limits.

## Open

### Code versus intent

None identified.

### Undecided

- Host behaviour on Claude Code auto-compaction and opencode prompt-block presentation needs a current live probe before reliance.
