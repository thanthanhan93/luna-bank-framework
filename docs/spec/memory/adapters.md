# Memory: adapters

## Purpose

The adapters serve `docs/goals.md` "bank-memory" by bringing bank context and checks to supported CLI sessions and recording sessions for curate.

## Terms

Shared terms are owned by `protocol/glossary.md`.
An **adapter** maps a host event to bank commands and maps their replies to the host.
A **child session** is an opencode session with a parent or one marked `BANK_DISPATCH=1`; a marked session without a parent is a **top-level worker**.

## Owners

- `pstack/orca.md` § Orca cross-CLI dispatch owns dispatch behaviour.
- `protocol/protocol.md` § Bank and Guards owns agent use of the bank and guards.
- [README](README.md) owns context blocks, backlog sync and bank sync; [curator](curator.md) owns background curate; [guards](guards.md) owns guard decisions.

## Interfaces

- **Hosts**: Claude Code hooks and the opencode plugin receive session, prompt, tool, compaction and shutdown events; replies supply context or deny decisions.
- **Bank**: commands read context, guards, logs and configuration; write skill links, stubs, signals and background-job state.
- **Git**: setup installs checkout and merge hooks; those maintain the local graph and its freshness stamp.
- **Dispatch**: opencode reads `BANK_DISPATCH`; dispatch itself is owned by `pstack/orca.md`.

## Steps

### 1. Install

**Trigger/Input**: `bank setup [--dry]`, framework checkout, bank, CLI installations and configuration.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| setup | normal | creates bank and CLI links, installs plugins and skills, configures pstack, installs git hooks and runs `bank check` | - | none |
| graphify | installed | runs `graphify install --platform` for Claude and opencode; dry run reports the commands instead | - | none |
| graphify | absent | prints installation guidance; does not count a conflict | install graphify and rerun setup | test: bin/feature/setup.test.mjs "graphify step: installs per-CLI skills, fail-open without the CLI" |
| graphify install | command fails | reports the failed platform and counts a conflict; setup exits 1 | other platforms still attempted; rerun after repair | none |
| link or configuration | conflicting existing entry | reports conflict and leaves the entry unchanged; setup exits 1 | resolve conflict and rerun | none |
| pstack source or proposed playbooks | preflight fails | reports failure and counts a conflict; pstack mutations and playbook links are skipped | fix source or playbooks and rerun | none |
| dependency fetch | fails with no valid existing copy | reports failure; setup exits 1 | rerun after restoring access | none |
| final check | fails | reports check findings; setup exits 1 | fix findings and rerun | none |

### 2. Session start: main inject

**Trigger/Input**: Claude Code `SessionStart` or opencode context hook; session directory and bank.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| Claude Code startup, clear or compact | normal | glossary, protocol, index, rules, works and skills commands run | - | none |
| Claude Code resume or fork | normal | rules, works and skills commands run | - | none |
| opencode main session | normal | glossary, protocol, global and project rules, skills, index and works are joined in that order and cached per session | - | none |
| opencode session lookup | fails | fallback directory and main-session treatment used; result not cached | next context call retries lookup | test: adapters/opencode/bank.test.mjs "session lookup failure: falls back to ctx.location, does not cache" |
| opencode session lookup | has no directory | fallback directory and main-session treatment used; result not cached | next context call retries lookup | none |
| context command | bank missing | the affected block is absent, except a context-building exception can produce an error line as context | session continues; next trigger retries | none |
| context command | switched off | the affected block is absent, except a context-building exception can produce an error line as context | session continues; next trigger retries | none |
| context command | command fails | the affected block is absent, except a context-building exception can produce an error line as context | session continues; next trigger retries | none |
| `bank check` | whole session-start load exceeds `CONTEXT_WARN` | warns for that scope, counting glossary, protocol, global rules and skill descriptions, and enabled project rules, skills, index and works | warning only; no load-time enforcement | none |

### 3. Session start: background jobs

**Trigger/Input**: session start and opencode plugin setup; bank and session directory.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| Claude Code session start | normal | runs skill sync, log sweep, backlog sync, due audit snapshot and background curate | - | none |
| opencode plugin setup | normal | starts a detached log sweep | - | test: adapters/opencode/bank.test.mjs "plugin setup spawns log-sweep --bg: an idle transcript under HOME gets a stub, setup does not wait for it" |
| opencode context | normal: session lookup succeeds | starts backlog sync in that directory; main sessions also sync skills and start background curate and due audit | - | none |
| background spawn | fails | logs an error; session continues | job did not run; a later trigger can retry | test: adapters/opencode/bank.test.mjs "detached background spawn failure (session dir missing) is logged and does not crash the process" |
| opencode lookup | fails | skips backlog sync, curate and audit for that call | next successful lookup can start them | none |

### 4. Subagent start

**Trigger/Input**: Claude Code `SubagentStart`, or first opencode context call for a child session.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| child | normal | injects subagent context and runs the subagent-start guard; opencode runs that guard once per child session | - | none |
| opencode marked worker | normal | uses child context; guard payload identifies the session as an agent, and a parentless marked worker carries `top_level_worker: true` | - | none |
| subagent context | bank missing | no subagent context | session continues | none |
| Claude Code subagent context | combined output exceeds `OUT_MAX` | skills are dropped and a warning goes to stderr | rules remain; omitted skills are not injected | none |

### 5. Prompt submit

**Trigger/Input**: Claude Code `UserPromptSubmit` or opencode prompt hook; prompt and session.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| prompt | normal | runs prompt-submit guard; Claude Code also runs context check | - | none |
| opencode guard reply | block | prompt hook throws the block reason | prompt text remains unchanged | test: adapters/opencode/bank.test.mjs "prompt-submit block wins: the throw leaves the prompt text unchanged" |
| opencode prompt | empty text | no guard command runs | prompt proceeds | test: adapters/opencode/bank.test.mjs "prompt-submit: empty or missing prompt text spawns no guard" |
| opencode prompt | missing text | no guard command runs | prompt proceeds | test: adapters/opencode/bank.test.mjs "prompt-submit: empty or missing prompt text spawns no guard" |
| opencode guard call | timeout | no block or inject | prompt proceeds | test: adapters/opencode/bank.test.mjs "prompt-submit: crash, garbage and hang let the prompt through unchanged" |
| opencode guard call | invalid reply | no block or inject | prompt proceeds | test: adapters/opencode/bank.test.mjs "prompt-submit: crash, garbage and hang let the prompt through unchanged" |
| opencode guard call | error | no block or inject | prompt proceeds | test: adapters/opencode/bank.test.mjs "prompt-submit: crash, garbage and hang let the prompt through unchanged" |

### 6. Before tool

**Trigger/Input**: Claude Code `PreToolUse` or opencode execute-before hook; tool name, input, session and cwd.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| tool call | normal | runs before-tool guard; Bash also runs git guard; Claude Code Agent calls run isolation check | - | none |
| opencode before-tool guard | block | throws reason and caches the verdict; a matching permission evaluation sets deny | - | test: adapters/opencode/bank.test.mjs "guard deny path: permission.evaluate sets deny for the matching call when the throw was swallowed" |
| opencode git guard | denies | throws git guard reason before applying the other guard reply | - | none |
| git guard lookup or guard call | error | no denial from that failed call | tool proceeds unless another check denies it | none |
| git guard lookup or guard call | timeout | no denial from that failed call | tool proceeds unless another check denies it | none |

### 7. After tool

**Trigger/Input**: Claude Code `PostToolUse` or opencode execute-after hook; tool input and result.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| successful opencode tool result | normal | runs after-tool guard and appends injected context to the result | - | test: adapters/opencode/bank.test.mjs "after-tool inject: a successful call gets the context pushed as a text part; the payload is canonical" |
| opencode tool result | nonzero numeric exit | skips guard | result unchanged | test: adapters/opencode/bank.test.mjs "after-tool: a failed tool call (result.metadata.exit != 0) spawns no guard and pushes nothing" |
| opencode tool result | content is not an array | skips guard | result unchanged | none |
| guard call | error | no injected context | result unchanged | test: adapters/opencode/bank.test.mjs "after-tool: allow, crash, garbage and hang push nothing and do not throw" |
| guard call | invalid reply | no injected context | result unchanged | test: adapters/opencode/bank.test.mjs "after-tool: allow, crash, garbage and hang push nothing and do not throw" |

### 8. Turn end: context check

**Trigger/Input**: Claude Code `UserPromptSubmit` or `Stop`, or opencode completed turn; transcript or token usage and session.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| main session | normal | context check can issue a context-size warning or log nudge; opencode holds the reply for later context calls | - | none |
| opencode turn | empty context-check reply | clears prior stored warning | next completed turn checks again | none |
| opencode turn | invalid context-check reply | clears prior stored warning | next completed turn checks again | none |
| transcript or event | unreadable | no warning for this call | session proceeds; later events can retry | none |
| transcript or event | invalid | no warning for this call | session proceeds; later events can retry | none |

### 9. Compact

**Trigger/Input**: Claude Code `PreCompact` or opencode compaction hook; session and transcript.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| compaction | normal | Claude Code runs stub, context check and pre-compact guard; opencode clears cached context and warning and starts a stub | - | none |
| opencode pre-compact guard | unrouted | no pre-compact guard call | compaction continues without that check | test: adapters/opencode/bank.test.mjs "no guard call for an UNROUTED opencode moment: compaction and turn end spawn no `guard run`" |
| stub | write fails | no updated stub for this call | later turn, end or sweep can retry | none |

### 10. Session end

**Trigger/Input**: Claude Code `SessionEnd`, opencode completed turn or location shutdown; session record and cwd.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| end | normal | Claude Code runs stub then background sync; opencode writes main-session turn stubs and on shutdown starts end stubs followed by sync | - | none |
| session | missing bank | no stub | later sweep can retry eligible sessions | none |
| session | invalid id | no stub | later sweep can retry eligible sessions | none |
| session | no project | no stub | later sweep can retry eligible sessions | none |
| session | no usable user text | no stub | later sweep can retry eligible sessions | none |
| opencode export | fails | pointer-only stub can be written | curate treats an unpaired stub as noise | none |
| process | killed before end event | end hook does not run | later sweep can close eligible sessions | none |

### 11. Git graph maintenance

**Trigger/Input**: git post-checkout for a new worktree or post-merge; main checkout graph and graphify availability.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| new worktree | main graph stamp matches the new HEAD | copies main graph first and stamps the copy | - | none |
| new worktree | main graph stamp differs from the new HEAD; update is available | copies main graph first, updates then stamps | - | none |
| new worktree | main graph stamp differs from the new HEAD; update is unavailable | copies main graph first, extracts then stamps | - | none |
| new worktree | main graph unavailable | extracts a graph and stamps it | - | none |
| post-merge | normal | extracts the graph, attempts clustering and stamps the extraction result | - | none |
| copy, graphify or hashing | fails | writes a failed stamp when possible; git action is not blocked | graph can be stale; repair and rebuild | none |
| copy, graphify or hashing | times out | writes a failed stamp when possible; git action is not blocked | graph can be stale; repair and rebuild | none |

## Parity

One row per bank command a hook or adapter calls; cells are machine-parsed.

| Command | Claude Code | opencode |
|---|---|---|
| `agent-isolation` | done: PreToolUse (Agent) | n/a: Claude Agent tool isolation field has no counterpart |
| `backlog sync` | done: SessionStart | done: context hook |
| `context glossary` | done: SessionStart | done: context hook |
| `context index` | done: SessionStart | done: context hook |
| `context protocol` | done: SessionStart | done: context hook |
| `context rules` | done: SessionStart | done: context hook (--global) |
| `context skills` | done: SessionStart | done: context hook |
| `context subagent` | done: SubagentStart | done: context hook (child or dispatched) |
| `context works` | done: SessionStart | done: context hook |
| `context-check` | done: UserPromptSubmit, Stop, PreCompact | done: session.step.ended / turn end |
| `audit snapshot` | done: SessionStart | done: context hook, main session only |
| `curate-bg` | done: SessionStart | done: context hook |
| `git-guard` | done: PreToolUse (Bash) | done: execute.before |
| `guard run` | done: UserPromptSubmit, PreToolUse, PostToolUse, PreCompact, SubagentStart | done: prompt, execute.before, execute.after, context (pre-compact unrouted) |
| `log-stub` | done: SessionEnd, PreCompact | done: turn end, compaction, location.shutdown |
| `log-sweep` | done: SessionStart | done: setup |
| `skills-sync` | done: SessionStart | done: context hook |
| `sync` | done: SessionEnd | done: location.shutdown |

## Invariants

| Behaviour | Proven by |
|---|---|
| Failed opencode awaited calls return no reply and do not themselves deny the host action. | none |
| opencode guard failure notices go to stderr, not into session context. | test: adapters/opencode/bank.test.mjs "guard systemMessage on every routed moment puts nothing in the session, still runs the guard (which records the signal), and fails open" |
| opencode child sessions do not write session stubs or start background curate. | none |

## Reference

- `docs/map.md`; `docs/overview/04-adapter-parity.html`; `docs/policies/hook-standards.md`.
- `docs/proposals/2026-11-11-hook-standards.md`; `docs/proposals/2026-11-10-agent-isolation-hook.md`.
- `docs/research/cli-effect-parity/matrix.md` records host observations and limits.

## Open

### Code versus intent

None identified.

### Undecided

- `docs/adr/0038-pi-coding-agent-adapter.md` remains accepted despite removal of the pi adapter in commit `e6b15f27`; decide whether its status or scope needs revision.
- Host behaviour on Claude Code auto-compaction and opencode prompt-block presentation needs a current live probe before reliance.
