# Memory: adapters

## Purpose

The adapters serve `docs/goals.md` "bank-memory" by bringing bank context and checks to supported CLI sessions and recording sessions for curate.

## Terms

Shared terms (Bank, Item lead, Worker, Role) are owned by `prompts/protocol/glossary.md`.

- **Adapter**: maps a host event to bank commands and maps their replies to the host.
- **Child session**: an opencode session with a parent or one marked `BANK_DISPATCH=1`; a marked session without a parent is a **top-level worker**.
- **Lead**: a session Orca dispatches to own one backlog item to a merge-ready PR (`prompts/commands/lead/SKILL.md`).
- **Worker roles**: the roles (`reviewer`, `implementer`, `researcher`, `thinker`, each defined in `prompts/agents/*.md`) that run either as an in-session subagent or as an Orca-dispatched top-level session.
- **Bot session**: a session whose `ORCA_TERMINAL_HANDLE` is empty and whose working directory is under `~/.orca/bots/<Name>`.

## Owners

- `prompts/bots/bot.md` and `prompts/commands/lead/SKILL.md` own dispatch behaviour.
- `prompts/protocol/protocol.md` § Bank and Guards owns agent use of the bank and guards.
- [README](README.md) owns context blocks, the bank-wide context switch, backlog sync and bank sync; [curator](curator.md) owns background curate; [guards](guards.md) owns guard decisions.

## Interfaces

- **Hosts**: Claude Code hooks, the opencode plugin and the agy adapter receive session, prompt, tool, compaction and shutdown events; replies supply context or deny decisions.
- **Bank**: commands read context, guards, logs and configuration; write skill links, stubs, signals, role-map state and background-job state.
- **Git**: setup installs checkout and merge hooks; those maintain the local graph and its freshness stamp.
- **Dispatch**: opencode reads `BANK_DISPATCH`; dispatch itself is owned by `prompts/bots/bot.md` and `prompts/commands/lead/SKILL.md`.
- **Detached spawns**: adapter background jobs (signals, stubs, sweeps, shutdown sync) run detached so the host does not wait on them.

## Role context matrix

Promised context parts by role and CLI (context parts: glossary, protocol, rules project, rules global, skills project, skills global, guards; INDEX is never injected at session start on any CLI and remains a manual command gated by the context switch).

| Role | CLI | Expected context parts | Stubs and background jobs | Guards |
|---|---|---|---|---|
| User session (dispatcher, brainstormer) | Claude Code, opencode, agy | full main set: glossary, protocol, rules (global and project), skills (global and project), as switched; no INDEX | writes stubs and runs background jobs (skill sync, log sweep, backlog sync, due audit snapshot, background curate) | main guard moments |
| Orca-dispatched lead (`ORCA_TERMINAL_HANDLE` mapped to `lead`, overrides `BANK_DISPATCH=1`) | Claude Code, opencode, agy | full main set, as switched; no INDEX | writes stubs and runs background jobs; records its session role for audit counts | main guard moments plus lead handoff warning |
| Managed project bot (`bank-bot.json` in bot home, `ORCA_TERMINAL_HANDLE` empty) | Claude Code, opencode, agy | only the bank parts named in `prompts/bots/bot.md` `context:` frontmatter (`rules`, `skills`, `protocol`, `glossary`); project rules and skills apply after the bot adds a project | no role-map poll wait | main guard moments |
| Worker roles (Orca-dispatched top-level session mapped to a worker role) and Reviewer bot | Claude Code, opencode, agy | subagent group only: rules and skills (as switched); no glossary, protocol or INDEX | writes no session log or stub; starts no background curate or audit snapshot; marked as a worker session for log sweep | `subagent-start` guard; carries `top_level_worker: true` in guard events (may spawn subagents) |
| In-session subagent / child session | Claude Code, opencode, agy | subagent group only: rules and skills (as switched); no glossary, protocol or INDEX; host may still load repo instruction files | writes no session stub and starts no background curate | `subagent-start` guard (with child `agent_id` and `agent_type` where available) |

When `ORCA_TERMINAL_HANDLE` is set, its role-map entry takes precedence over bot-home resolution.
Unmanaged bot homes (no `bank-bot.json`) and non-bot working directories resolve to no role and keep the full main set.
For subagent `rules`, opencode and agy inject both global and project scopes; Claude Code injects project rules only because global rules are loaded separately by the host outside the subagent switch.

## Steps

### 1. Install

**Trigger/Input**: `bank setup [--dry]` or `bank uninstall [--dry]`, framework checkout, bank, CLI installations and configuration.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| setup | normal | creates bank, CLI and global-instruction links (`~/.claude/CLAUDE.md` and `~/.gemini/GEMINI.md` as direct symlinks to the framework's global `CLAUDE.md`, the Gemini link only when `~/.gemini` exists), installs plugins and skills, configures pstack, installs git hooks (symlink, or a marked chain block appended into a real foreign hook file) and runs `bank check` | - |
| guards | normal | deploys each repo guard folder into the bank file for file (extra bank files removed); when the bank guards root, scope or guard folder is a symlink it copies over the guard folder without deleting anything in the link target, then removes every real bank guard folder in any scope that the repo lacks, skipping hidden folders and a symlinked guards root, scope or guard folder, so nothing is deleted through a symlink | - |
| guards | `--dry` | prints `would create`, `would update` or `would remove` for each guard change and changes nothing | - |
| git hook install | absent, our symlink, real foreign file, or foreign symlink | symlink when destination is absent or already our symlink; real foreign hook file gets an appended chain block marked `bank-hook-chain-start`/`bank-hook-chain-end` that invokes the repo hook fail-open, never replacing or deleting foreign content; rerun re-appends when marker is missing and is a no-op when present | foreign symlink is a conflict and left unchanged; resolve conflict and rerun |
| global instructions | link to old bank config, real file, or foreign symlink | a link to `bank:config/CLAUDE.md` is relinked to the framework's global `CLAUDE.md`; setup never seeds the target; `bank check` warns on mismatch | real file or foreign symlink is a conflict left unchanged |
| agy skills | `~/.gemini` exists | links framework skills and commands into `~/.gemini/config/skills`; uninstall removes framework skill links only | conflicts preserve existing entries |
| opencode assets | normal | links the opencode plugin, session-handle TUI plugin (added to `~/.config/opencode/cli.json` when present), repo and curate agents, and framework commands (including `curate`) into `~/.config/opencode/`; removes dangling command links that point into the framework | - |
| Orca bots | managed bot homes exist (`reviewer`, or any bot home with `bank-bot.json`) | renders each managed bot's `SOUL.md` (`prompts/bots/bot.md` with `{ name, repos, preset }` from `bank-bot.json` for project bots, or `prompts/agents/reviewer.md` for `reviewer`, no frontmatter), links `MEMORY.md` and `memory/` to `bank:work/global/bots/<slug>/` (a real `MEMORY.md` and `memory/` move into the bank first), leaves unmanaged bot homes and Orca files (`AGENTS.md`, `CLAUDE.md`, `bot.json`) unchanged; rerun reports `ok` only; `--dry` changes nothing; no managed bot homes: no `[Orca bots]` section and nothing created | an invalid `bank-bot.json`, a real `MEMORY.md` beside a different bank copy, or a foreign `MEMORY.md` symlink is a conflict left unchanged (other valid bots still sync); setup exits 1 |
| uninstall | after setup | removes the links setup made (`bank` bin, framework and bank links, Claude skills, rules, agents and pstack playbooks, opencode plugin, session-handle plugin and `cli.json` entry, agents and commands), runs Claude plugin uninstall and marketplace remove, keeps foreign links and bank data; a second run removes nothing; `--dry` removes nothing | - |
| uninstall | Orca bot memory linked | restores bot `MEMORY.md` and `memory/` as real copies, keeps `SOUL.md` and the bank copy; `--dry` prints `would restore` and keeps the links | - |
| graphify | installed | runs `graphify install --platform` for Claude and opencode; dry run reports the commands instead | - |
| graphify | absent | prints installation guidance; does not count a conflict | install graphify and rerun setup |
| graphify install | command fails | reports the failed platform and counts a conflict; setup exits 1 | other platforms still attempted; rerun after repair |
| link or configuration | conflicting existing entry | reports conflict and leaves the entry unchanged; setup exits 1 | resolve conflict and rerun |
| pstack source or proposed playbooks | preflight fails | reports failure and counts a conflict; pstack mutations and playbook links are skipped | fix source or playbooks and rerun |
| dependency fetch | fails with no valid existing copy | reports failure; setup exits 1 | rerun after restoring access |
| final check | fails | reports check findings; setup exits 1 | fix findings and rerun |

Agy project instructions load through the project's `AGENTS.md`.

### 2. Session start: main inject

**Trigger/Input**: Claude Code `SessionStart`, opencode context hook or agy `SessionStart`; session directory and bank.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| Claude Code startup, clear or compact | normal | glossary, both protocol parts (`--part 1`, `--part 2`), rules and skills commands run (no INDEX) | - |
| Claude Code resume or fork | normal | rules and skills commands run | - |
| opencode main session | normal | glossary, protocol, global and project rules and skills are joined in that order and cached per session | - |
| agy main session | normal | injects the main set, narrowed by role on the same rules as Claude Code and opencode | - |
| opencode session lookup | fails | fallback directory and main-session treatment used; result not cached | next context call retries lookup |
| opencode session lookup | has no directory | fallback directory and main-session treatment used; result not cached | next context call retries lookup |
| context command | bank missing | the affected block is absent, except a context-building exception can produce an error line as context | session continues; next trigger retries |
| context command | switched off | the affected block is absent, except a context-building exception can produce an error line as context | session continues; next trigger retries |
| context command | command fails | the affected block is absent, except a context-building exception can produce an error line as context | session continues; next trigger retries |
| `bank check` | whole session-start load exceeds the configured warning limit | warns for that scope, counting glossary, protocol, global rules and skill descriptions, and enabled project rules and skills | warning only; no load-time enforcement |

### 3. Session start: background jobs

**Trigger/Input**: session start and opencode plugin setup; bank and session directory.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| Claude Code session start | normal | runs skill sync, log sweep, backlog sync, due audit snapshot and background curate | - |
| opencode plugin setup | normal | starts a detached log sweep | - |
| opencode context | normal: session lookup succeeds | starts backlog sync in that directory; main sessions also sync skills and start background curate and due audit | - |
| opencode context under `opencode serve` | running as a shared server | backlog sync, background curate and audit snapshot inherit the session-handle map entry (with `ORCA_AGENT_SESSION_ID` cleared); log sweep and shutdown sync clear both | - |
| background spawn | fails | logs an error; session continues | job did not run; a later trigger can retry |
| opencode lookup | fails | skips backlog sync, curate and audit for that call | next successful lookup can start them |

### 4. Subagent start

**Trigger/Input**: Claude Code `SubagentStart` (or `SessionStart` for an Orca-dispatched worker role or Reviewer bot), opencode context hook for a child, worker-role or Reviewer bot session, or agy `SessionStart`.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| child | normal | injects subagent context and runs the subagent-start guard; opencode runs that guard once per child session | - |
| Orca-dispatched worker role | `ORCA_TERMINAL_HANDLE` maps to a worker role | receives subagent rules and skills only (no glossary, protocol, index, stubs or background curate), runs `subagent-start` guard, marks the session as a worker for log sweep, and carries `top_level_worker: true` in guard events | when `ORCA_AGENT_LAUNCH` is set and a spawning marker is fresh, polls briefly up to the configured role-map wait window; if still absent, logs a miss and fails open to full main context |
| Orca-dispatched lead | `ORCA_TERMINAL_HANDLE` maps to `lead` | receives full main context, writes stubs, and runs background jobs (overrides legacy `BANK_DISPATCH=1`) | - |
| Orca-dispatched worker under `opencode serve` | shared server; session-handle TUI plugin binds the tab's active non-child session to `ORCA_TERMINAL_HANDLE` once, never overwriting | role resolves from the session-handle map, never from the server's inherited `ORCA_TERMINAL_HANDLE` or `ORCA_AGENT_SESSION_ID`; a session without a map file keeps main context | - |
| Orca-dispatched worker under `opencode serve` (late map) | session-handle map appears after first session lookup | drops cached session and system prompt entries for that session and resolves the worker role on the next lookup or context call | - |
| bot session | `ORCA_TERMINAL_HANDLE` empty, cwd under `~/.orca/bots/<Name>` | Reviewer bot receives subagent rules and skills (plus `subagent-start` guard on opencode and Claude Code) and writes no stub; a project bot with `bank-bot.json` resolves to role `bot` and receives only the parts named in `prompts/bots/bot.md` `context:` frontmatter; no role-map poll wait | unmanaged bot homes (no `bank-bot.json`) and non-bot cwds resolve to no role and keep main context |
| opencode marked worker | `BANK_DISPATCH=1` without `ORCA_TERMINAL_HANDLE` (in-process `--standalone` only) | uses child context; guard payload identifies the session as an agent, and a parentless marked worker carries `top_level_worker: true` | - |
| subagent context | bank missing | no subagent context | session continues |
| Claude Code subagent context | combined output exceeds the configured subagent output cap | skills are dropped first and a warning goes to stderr | rules remain; omitted skills are not injected |

### 5. Prompt submit

**Trigger/Input**: Claude Code `UserPromptSubmit`, opencode prompt hook or agy `PreInvocation` (invocation 0, top-level only); prompt and session.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| prompt | normal | runs prompt-submit guard; Claude Code also runs context check | - |
| opencode guard reply | block | prompt hook throws the block reason | prompt text remains unchanged |
| opencode prompt | empty or missing text | no guard command runs | prompt proceeds |
| opencode guard call | timeout, invalid reply or error | no block or inject | prompt proceeds |

### 6. Before tool

**Trigger/Input**: Claude Code `PreToolUse`, opencode execute-before hook (requires opencode 2.1.0+) or agy `PreToolUse`; tool name, input, session and cwd.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| tool call | normal | runs before-tool guard; Bash/shell/run_command also runs git guard and ledger recording (writes role-map spawning marker on `orca orchestration worker-start`); Claude Code Agent calls run isolation check | - |
| opencode `subagent` tool call | normal | guards and ledger recording see tool name `Agent`, so a `match-tool: Agent` guard fires on opencode | - |
| agy `invoke_subagent` child tool call | child has a parent in agy's conversation database | guard payload carries `agent_id` (the child conversation id) and `agent_type` (the agent name), also on after-tool and prompt-submit, so per-subagent guards apply; a main session carries neither | no database, row or parent: the call is treated as a main session |
| Claude Code tool call | normal | transcript scan appends each new failed tool result from the session transcript once as a failed tool event (tool, exit code, first error line); already-scanned timestamps and subagent transcripts are skipped | missing bank: nothing written, no scan state |
| opencode before-tool guard | block | throws reason and caches the verdict; a matching permission evaluation sets deny | - |
| opencode git guard | denies | throws git guard reason before applying the other guard reply | - |
| git guard lookup or guard call | error or timeout | no denial from that failed call | tool proceeds unless another check denies it |

### 7. After tool

**Trigger/Input**: Claude Code `PostToolUse`, opencode execute-after hook or agy `PostToolUse`; tool input and result.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| successful opencode tool result | normal | runs after-tool guard and appends injected context to the result | - |
| opencode tool result | nonzero numeric exit | skips guard | result unchanged |
| opencode tool result | content is not an array | skips guard | result unchanged |
| tool result | any CLI (claude, opencode, agy) | appends a tool event with CLI, tool, `ok`, exit code and error text | - |
| tool-event stdin | malformed | exits 0 with empty stdout; no event | tool proceeds |
| guard call | error or invalid reply | no injected context | result unchanged |
| agy `PostToolUse` | `pr:open` call | payload omits tool response, so agy-originated `pr:open` calls cannot satisfy the parsed `pr` gate in ledger recording | - |

### 8. Turn end: context check

**Trigger/Input**: Claude Code `UserPromptSubmit`, `Stop` or `PostToolUse` (lead only); opencode completed turn or successful tool call (lead only); agy `PreInvocation` (invocation 0 top-level only, invocation > 0 top-level lead only; child skipped) or `Stop` (`continuationActive` forwarded as `stop_hook_active`); transcript or token usage and session.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| main session | normal | context check can issue a context-size warning or log nudge; opencode holds the reply for later context calls | - |
| lead session (role-map `lead`, session role `lead`, or kickoff prompt matching `/lead` or `prompts/commands/lead/SKILL.md`, which records the session role and registers the handle when unregistered) | context over the configured lead handoff limit on `UserPromptSubmit`, `PostToolUse` (mid-turn, top-level lead only; subagent calls carrying `agent_id` and agy child `PreInvocation` calls are skipped) or the first `Stop` of the session | lead handoff text on `UserPromptSubmit` and `PostToolUse`; `Stop` replies `decision: block` (translated to `decision: continue` on agy) once per session whether `stop_hook_active` is false or true (one marker shared by `PostToolUse` and `Stop`, so a `Stop` after a `PostToolUse` warning is silent); the non-lead warning text is never sent to a lead | - |
| non-lead main session (bot, user session) | context over the configured warning token limit | old warning, `Stop` only when `stop_hook_active` is true (in a hook loop), at most once per session; no handoff text | - |
| opencode lead session | successful tool call with the last step's tokens at or past the configured lead handoff limit | lead handoff text appended to that tool result, once until the next compaction ends; under the limit no check runs; workers and subagents are skipped; the adapter asks the context check whether the session is a lead, so a role registered after session start counts | a failed tool call carries no warning, the next successful one does; an empty reply leaves the check armed |
| opencode lead session | turn ends past the limit with no tool-result warning since the last compaction ended | handoff text held for later context calls until the next turn end; it counts as the one warning; a turn end after a warning sends only the log nudge | - |
| opencode non-lead main session | context over the configured warning token limit | old warning at every turn end, nothing in tool results | - |
| opencode turn | empty or invalid context-check reply | clears prior stored warning | next completed turn checks again |
| transcript or event | unreadable or invalid | no warning for this call | session proceeds; later events can retry |

### 9. Compact

**Trigger/Input**: Claude Code `PreCompact`, opencode compaction hook (compaction start) or `session.compaction.ended`; session and transcript.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| compaction | normal | Claude Code runs stub, context check and pre-compact guard; opencode clears cached context and warning and starts a stub | - |
| opencode main session | `session.compaction.ended` | removes the warning marker, drops the stored token count and re-arms the lead handoff warning so passing the limit again gives exactly one more; tool calls between compaction start and its end stay silent | a compaction that never ends leaves the warning spent |
| opencode pre-compact guard | unrouted | no pre-compact guard call | compaction continues without that check |
| stub | write fails | no updated stub for this call | later turn, end or sweep can retry |

### 10. Session end

**Trigger/Input**: Claude Code `SessionEnd`, opencode completed turn or location shutdown, or agy `Stop`; session record and cwd.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| end | normal | Claude Code runs stub then background sync; opencode writes main-session turn stubs and on shutdown starts end stubs followed by sync; agy runs stub and sync on `Stop` | - |
| session | missing bank, invalid id or no project | no stub | later sweep can retry eligible sessions |
| session | no usable user text (e.g. only `/clear` markup) | no stub | later sweep can retry eligible sessions |
| opencode export | fails | pointer-only stub can be written | curate treats an unpaired stub as noise |
| process | killed before end event | end hook does not run | later sweep can close eligible sessions |

### 11. Git graph maintenance

**Trigger/Input**: git post-checkout for a new worktree or post-merge; main checkout graph and graphify availability.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| new worktree | main graph stamp matches the new HEAD | copies main graph first and stamps the copy | - |
| new worktree | main graph stamp differs from the new HEAD; update is available | copies main graph first, updates then stamps | - |
| new worktree | main graph stamp differs from the new HEAD; update is unavailable | copies main graph first, extracts then stamps | - |
| new worktree | main graph unavailable | extracts a graph and stamps it | - |
| post-merge | normal | appends a ledger `merge` event for the local merge (branch, last commit subject; not `PR <n>`), extracts the graph, attempts clustering and stamps the extraction result | - |
| copy, graphify or hashing | fails or times out | writes a failed stamp when possible; git action is not blocked | graph can be stale; repair and rebuild |

## agy

The agy adapter translates startup, invocation, tool and stop events to bank commands.
Its setup, event mappings and agy-only event gaps are documented in [`adapters/agy/README.md`](../../../adapters/agy/README.md).
A `worker-start` with no parsed receipt recovers its dispatch id from the newest `ready` or `running` dispatch in `orca orchestration worker-list` whose workspace matches the `--worktree` path and which has no ledger `dispatch` row yet.

## Invariants

- Failed opencode awaited calls return no reply and do not themselves deny the host action.
- opencode guard failure notices go to stderr, not into session context.
- opencode child sessions do not write session stubs or start background curate.
- Worker roles write no session log or stub and may spawn subagents (`top_level_worker: true` exempts them from nested-subagent limits).
- No CLI adapter injects INDEX at session start.

## Reference

- Goal: `docs/goals.md` "bank-memory".
- ADR: `docs/adr/0032-memory-bank.md`, `docs/adr/0038-pi-coding-agent-adapter.md` (historical; pi adapter removed).
- Proposals: `docs/proposals/2026-11-11-hook-standards.md`, `docs/proposals/2026-11-10-agent-isolation-hook.md`.
- Map: `docs/map.md`; policy: `docs/policies/hook-standards.md`.
- Host observations and limits: `docs/research/cli-effect-parity/matrix.md`.

## Open

- Host behaviour on Claude Code auto-compaction and opencode prompt-block presentation needs a current live probe before reliance.
- INDEX in the main set: keep or delete, owned by `index-off-trial`.
- Whether an opencode child sees the invocable skill list (its `# SKILLS` context block is absent; the listing itself was not probed).
