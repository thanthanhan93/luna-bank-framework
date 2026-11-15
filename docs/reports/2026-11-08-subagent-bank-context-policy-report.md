# Subagent bank context policy - research report

Goal (user, 2026-11-08): "Research xem Claude Code subagent (SubagentStart chỉ chạy guard) và opencode child session (adapters/opencode/bank.js:63-80 inject đủ bộ) hiện nhận gì và cần gì theo từng role. Sau đó chọn policy và cơ chế switch per-session."

Item: subagent-bank-context-policy. Builds on work/luna-bank-framework/docs/2026-11-08-subagent-rules-loading/2026-11-08-subagent-rules-skills-loading-report.md (Decision: do not extend rule/skill loading; structural UTC-date test).

## Research 1: Claude Code subagents

ANSWER: Claude Code subagents get no per-role bank context. SubagentStart runs only `guard run subagent-start`, whose injected text is one fixed body per guard. A per-role set is possible through a guard, but the guard injects a fixed string and cannot run `bank context`. The only existing switch is a global file switch, not per-session or per-role.

FINDINGS

**1. Byte sizes** (`node bin/bank.mjs context <x> | wc -c` from the repo root, observed)
- glossary: 5653
- protocol: 7895
- rules --global: 16468
- rules, with project: 4612. Smaller than the global-only run; I did not investigate why.
- works: 3016
- index: 446
- skills: 970
- The six parts total about 34 KB, rules dominating.
- Gap: the global rules blob is 16468 B, but the report says subagents already get global rules through the `~/.claude/rules/bank` symlink.

**2. Roles** (inferred from agent `.md` descriptions and greps; the full `.md` bodies were not read)
- Claude Code subagent types:
  - `agents/{implementer,researcher,reviewer,thinker}.md`
  - `agent-skills/user-invoked/curate/agents/curate-{drafter,extractor,writer}.md`
  - built-ins `general-purpose`, `Explore`, `Plan`
- **researcher**
  - Read-only (`agents/researcher.md:3`). It would use the INDEX (knowledge lookup via `bank search`), the glossary, and protocol or project rules only when the question concerns them. Inferred.
- **implementer**
  - Edits only its brief's files, adds tests, commits (`agents/implementer.md:3`). It needs project rules, since the one recorded miss is a project-rule miss (item 4). It does not need works or protocol. Inferred.
- **reviewer, thinker**
  - They judge claims against "ADRs, rules, specs, constraints" (`reviewer.md:20`, `thinker.md:16-17`). They need project rules, and the glossary for terms. Inferred.
- **curate-drafter, curate-writer**
  - They already receive protocol and glossary slices in their task prompt through `bank context agent <role>` (`curate-drafter.md:26`, `curate-writer.md:22`). They need nothing else; the writer is the only role that writes bank knowledge.
- **curate-extractor**
  - The task prompt carries its definitions (`curate-extractor.md:21`). It needs nothing from the six parts.
  - `context.mjs:145` lists the usage as `<extractor|writer|drafter>`.
- **general-purpose, Explore, Plan**
  - No agent file exists. Their needs are unknown, because they depend on the brief. Unverified.
- No role evidently needs `works`. That is inferred, with no per-role evidence.

**3. Channel**
- **Hook wiring**
  - `hooks/hooks.json:90-99` runs only `guard run subagent-start --cli claude`, with a 5 s timeout.
  - SessionStart runs the context commands (`hooks.json:3-9`).
- **Payload**
  - `agent_id` and `agent_type` are present for subagents on Claude Code (`protocol/guard.md:57`, observed).
  - `docs/spec/memory/guards.md:51` confirms `agent_id`.
  - `guard-dispatch.mjs:25` copies only `agent_id` into signals.
- **Per-agent_type inject exists today**
  - `~/bank/guards/global/tool-call-inject/check.mjs:7-18` reads `event.agent_type` and fires a per-type budget line. The live hook injected it into this agent's context.
  - Its `GUARD.md` declares `event: subagent-start`, `effect: inject`.
  - The inject cell is allowed (`bin/entity/guard.mjs:10`, `CELLS`). The dispatch test is at `guard-dispatch.test.mjs:140-144`.
- **Limit**
  - A guard returns a `detail` string and a fixed body (`GUARD.md`). Its `check.mjs` imports only `node:` builtins and runs as a copied folder.
  - Output is a `SubagentStart additionalContext` of `id: message` lines (`guard-reply.test.mjs:60-62`).
  - I found no guard that shells out to `bank context`. I did not test whether `check.mjs` could.
- **opencode**
  - `adapters/opencode/bank.js:63-80` injects all six parts for every session, children included. Parts are joined and cached per session.
  - Only the `skills-sync` output is discarded.
  - The child's subagent-start guard runs on the first request (`bank.js:82+`), with `agent_type` taken from `session.get` (`adapters.md:74`).
- **Existing switch**
  - `bank context off|on|status [name…]` (`bin/feature/context.mjs:129-136`) writes a bank-wide file.
  - `bin/entity/context-switch.mjs:7`: `SWITCHABLE` is rules, index, skills and works. Glossary and protocol are always on.
  - It is not per-session, not per-role, and not an env var. It applies at the next session start, `/clear` or `/compact`.
  - No env var or flag gates the parts in `context.mjs` (grep of `process.env` and `argv` found nothing relevant).
  - Check whether opencode's `bank.js` honours the switch. The six calls at `bank.js:73` pass no flags, but `context.mjs` may check `isOff` internally. Unverified.

**4. Recorded misses**
- The `rg` search found only the prior report's single recorded miss, a subagent lacking project rule `use-local-today-in-tests`.
- It found no recorded miss for protocol, INDEX or glossary (limited scan).

UNVERIFIED
- Whether a guard's `check.mjs` can run `bank context` and return its output.
- Whether the `SubagentStart` payload carries other useful fields.
- Per-role needs for the built-in agent types.
- Whether opencode honours `context off` for its child sessions.
- Why `rules` with the project is smaller than `rules --global`.

SOURCES
- `/Users/than.an/workspace/luna-bank-framework/bin/feature/context.mjs`
- `/Users/than.an/workspace/luna-bank-framework/bin/entity/context-switch.mjs`
- `/Users/than.an/workspace/luna-bank-framework/bin/feature/guard-dispatch.mjs`
- `/Users/than.an/workspace/luna-bank-framework/bin/entity/guard.mjs`
- `/Users/than.an/workspace/luna-bank-framework/hooks/hooks.json`
- `/Users/than.an/workspace/luna-bank-framework/adapters/opencode/bank.js`
- `/Users/than.an/workspace/luna-bank-framework/protocol/guard.md`
- `/Users/than.an/workspace/luna-bank-framework/docs/spec/memory/guards.md`
- `/Users/than.an/workspace/luna-bank-framework/docs/spec/memory/adapters.md`
- `/Users/than.an/workspace/luna-bank-framework/agents/*.md`
- `/Users/than.an/workspace/luna-bank-framework/agent-skills/user-invoked/curate/agents/*.md`
- `/Users/than.an/bank/guards/global/tool-call-inject/{check.mjs,GUARD.md}`
- `/Users/than.an/bank/work/luna-bank-framework/docs/2026-11-08-subagent-rules-loading/2026-11-08-subagent-rules-skills-loading-report.md`

## Research 2: opencode child and Orca sessions

ANSWER: A child session and an Orca-launched session both get the full six-part inject, about 34 KB. A child also gets the `subagent-start` guard. A child writes no stub, but it does run `backlog sync`. I found no harm in the local opencode DB: no bank write or `backlog add`/`claim`/`log-close` in any session. The cost is real but small. The adapter has no role switch today. The only unverified switch is an env var such as `BANK_DISPATCH_ROLE`. Whether it reaches the plugin's `process.env` is unproven.

FINDINGS
- **Inject for every session** - `adapters/opencode/bank.js:63-79`: the `context` hook runs glossary, protocol, rules `--global`, works, index and skills with no `s.child` test. Pushed to `e.system` at :79 - observed
- **Child-only guard** - `:83-91`: first context call of a child runs `guard run subagent-start`. `who()` at :62 sends `agent_id` and `agent_type` for children only - observed
- **Child stub** - `:158-162`: `stub()` returns early on `s.child`, so no log-stub for children. Context-check is also skipped for children at :184 - observed
- **Backlog sync** - `:69-73`: `backlog sync --bg` is spawned per session start with no child test, so children run it too - observed
- **Orca-launched session** - has no `parentID`, so `child` is false. It gets the full inject, a stub, and no `agent_id` or `subagent-start`. The log `Facts:` lines 18-22 say the same, and Orca smoke showed the protocol and the claimed item in its system prompt on turn 1 - observed
- **Harm evidence, local DB** - `~/.local/share/opencode/opencode.db`: 138 sessions, 70 with `parent_id` (agents: general 58, dumb-agent 8, explore 4). In completed tool parts of child sessions, `backlog add`, `backlog claim`, `log-close`, `bank/work/*/log/` and `backlog/` match 0. Across all sessions, `backlog add`, `backlog claim` and `log-close` also match 0 - observed
- **Harm, caveat** - `bank` matched 10 parts in 5 child sessions, but the excerpts I printed were base64 noise. No child directory is under `/bank`. The DB is mostly other projects (`da-etl-catalogue-discovery`, `cds-morpheus`), so it says little about Orca-dispatched bank sessions. I did not check which of the 175 logs with `opencode session export` come from child sessions - inferred
- **Harm, actual** - The risk is only that the protocol text gives a child the session-owner duties (log write, Todo update, `backlog add`/`claim`). Nothing local shows a child acting on them. I did not check the per-session `Todo` file or any child session transcript for it - inferred
- **Token cost** - `node bin/bank.mjs context <x> | wc -c` from the repo cwd: glossary 5653, protocol 7895, rules `--global` 16468 (11915 when run in `~/bank`), works 3016, index 446, skills 970. Total 34448 B, about 8.6k tokens at 4 B/token (inferred). The DB has 70 children, so about 2.4 MB, about 600k tokens, if each child gets one inject (inferred). Average child context is 309k tokens (`sqlite3 select avg(tokens_input+cache_read+cache_write)`), so the inject is a small share of that
- **Switch signals available** - `session.get` gives `parentID` and `agent`, already cached as `s.child` and `s.agent` (:54-56). In the DB, `session.agent` is set for children. Orca top-level sessions have no marker except a possible env var - observed
- **Existing env switches** - `grep BANK_` finds none that select inject content. Existing ones are timeouts, `BANK_DUMP_EVENTS`, `BANK_FRAMEWORK`, `BANK_REF`, `BANK_TRASH` and similar - observed
- **Pi adapter** - `docs/spec/memory/adapters.md:95`: subagents have "no context and write no stubs", marked gap. `:92`: pi `subagent-start` is "not routed (no child marker)" - observed
- **opencode spec** - `adapters.md:74` and `:78`: children send `agent_id`/`agent_type` to the guards, and stubs skip `parentID` sessions. The doc says nothing about a child's inject set - observed
- **Claude Code** - `adapters.md:45`: SubagentStart runs only `guard run subagent-start --cli claude`, with no SessionStart inject. I did not open `hooks/hooks.json` - inferred from the doc

UNVERIFIED
- Whether an env var set on `opencode` launch reaches the plugin's `process.env`. I did not run `opencode serve` or attach, and I did not read the plugin API docs. The adapter reads `process.env.BANK_DUMP_EVENTS` at module scope (:18), so env is visible in the plugin process. Whether that process is the one Orca launched is untested.
- Whether the first-message tag is usable in the `context` hook: `e` carries only `sessionID`.
- Any harm in Orca-launched sessions.
- Per-role need: I did not read the agents' prompts.

SOURCES: `/Users/than.an/workspace/luna-bank-framework/adapters/opencode/bank.js`, `docs/spec/memory/adapters.md`, `adapters/pi/bank.ts` (grep only), `~/.local/share/opencode/opencode.db`, `~/bank/work/luna-bank-framework/backlog/subagent-bank-context-policy.md`, `~/bank/work/luna-bank-framework/log/2026-11-08-0928-orca-dispatch-realign.md`

## Main-session checks

- `bank context off` is honoured inside `bin/feature/context.mjs:161` (`if (isOff(BANK, sub)) return 0`), so it applies to Claude Code hooks and the opencode adapter alike; it is bank-wide, read from one file (`bin/entity/context-switch.mjs:7-13`), switchable parts rules, index, skills, works.
- The peer session 1903ec33 confirmed (2026-11-08) its branch `guard-utc-test-dates-1108` touches only `bin/infra/time.test.mjs` and `bin/feature/context.test.mjs`; it appended a Correction to its report: the opencode child gets the full inject, not only the guard.
- Peer finding outside this item: `bin/feature/serve.mjs:65` writes `st.mtime.toISOString().slice(0, 10)` (UTC) in production.

## Decision

Winner: a worker session gets rules only; the session owner keeps all six parts. Same set for every worker role on both CLIs.
- **opencode:** a child session (`s.child`, from `parentID`, `adapters/opencode/bank.js:56`) gets `context rules --global` only; glossary, protocol, works, index and skills are skipped. The subagent-start guard stays.
- **Claude Code:** unchanged; subagents already get global rules through the `~/.claude/rules/bank` symlink (`knowledge/global/claude-code-rule-symlinks-subagents.md`, live probe 2026-10-25) and the SubagentStart guard.
- **Curate agents:** unchanged; their slice comes from `bank context agent <role>` in the task prompt.
- **Switch:** a per-session worker marker, read in the adapter: `s.child` today; the child item `orca-dispatch-session-marker` adds a launch marker (candidate env `BANK_DISPATCH_ROLE`) that sets the same worker flag for Orca top-level sessions. Bank-wide `bank context off` (`bin/feature/context.mjs:161`) still applies on top.
- **Known asymmetry:** opencode `rules --global` adds project rules, Claude Code subagents get global rules only; accepted (the peer decision keeps project rules out of Claude Code subagents).

Pick: both thinkers (sonnet, opus) agreed to trim opencode children of the owner parts (protocol, works, index), keep Claude Code unchanged, and key the switch on `s.child` plus a launch marker for Orca. They differed on what a worker keeps: sonnet a per-role table (implementer glossary+rules+skills, reviewer glossary+rules, researcher and thinker glossary only); opus rules only for every role. On a decision whose goal says "the same on Claude Code and opencode", rules only matches what Claude Code subagents get today and is the smaller change; no evidence shows roles need different parts.

Rejected:
- Keep current, docs only: the CLIs stay inconsistent and Orca workers keep owner duties (log, Todo, `backlog add`/`claim`) in their prompt; the Orca brief must keep compensating lines.
- Per-role table (sonnet): a role map with no evidence that roles need different parts; adds glossary that Claude Code subagents do not get.
- Per-role map on `agent_type` for both CLIs via SubagentStart: new hook wiring; untested whether a guard can run `bank context`; no observed miss.
- Full set everywhere: contradicts the peer decision (one inferred miss in ~4000 transcripts) and adds ~34 KB per spawn.
- Reuse `bank context off|on`: bank-wide, not per session; turning protocol off would hit the main session.

Reverse when: a miss traced to a worker lacking glossary, INDEX or protocol (then per-role sets keyed on `agent_type`); Orca workers are meant to own the log and Todo (then they keep the full set).

Out of scope, noted: opencode children also spawn `backlog sync --bg` (`bank.js:69-73`); `bin/feature/serve.mjs:65` writes a UTC date in production.
