# Guard: definition and management

Status: approved by the user 2026-11-01; glossary entry, protocol `## Guards` and `docs/spec/memory/guards.md` written.
Date: 2026-11-01.
Amends: [ADR 0032](../adr/0032-memory-bank.md) (`docs/adr/0032-memory-bank.md`): a fifth bank layer `guards/<scope>/<id>/` beside rules, knowledge, work, skills.
Backlog: `define-guard-hooks-that-enforce-rule-or-skill-instructions`.
Source: wayfinder `docs/wayfinder/guard-definition/` (tickets 01-06, closed; map open until approval); evidence `~/bank/docs/luna-bank-framework/reports/2026-11-01-guard-definition-findings.md`.
Scope: the definition and its management contract. Nothing is built here (see Planning items, Out of scope).

## Problem

Some instructions keep failing while their text is in the prompt.
Eval 2026-11-01 (findings report, "Evidence"): `editing-agent-files` and `guard-test-first` fired 0 of 8 on sonnet across three description styles; sonnet treats the task as trivial and nothing prompts a lookup.
The framework already ships checks that steer behaviour (`git-guard`, parts of `context-guard`) but has no concept for them: the word "guard" names two hooks, `context-guard` enforced no instruction before the definition, and adding any check means framework code and a PR.
The user wants a concept defined first, like rule, skill and knowledge, so that an agent can propose one from the definition plus an observed miss, and the user can approve, list and remove it.

## Definition

> **Guard.** A check that keeps one expected behaviour holding without relying on the agent to recall it. A guard iff all hold:
> 1. **One behaviour.** It serves one behaviour the agent is expected to do or avoid; its message may list the steps that serve it.
> 2. **Reads the fact the behaviour is about.** It runs as a side effect of an event of the agent's work, and fires only when a fact of that event or of the agent's state, one the behaviour is about, shows the behaviour may apply.
> 3. **Acts before the next step.** On firing, before the agent's next step, its effect either reaches the agent or its user, or itself produces the outcome of that behaviour.
>
> Avoid: script, trigger, enforcement hook, hard/soft.

Purpose: a guard makes an instruction, an observation or a contract hold instead of waiting for the agent to recall it and drift.
Hook is the harness mechanism behind a guard, not the concept; the glossary defines Guard only.

Properties of the definition (settled in ticket 01):
- It states what, not how. Effects (block, ask, inject, continue, warn, announced rewrite, silent rewrite, snapshot, fix after the action) and mechanisms (hook, permission rule, pre-commit hook, harness built-in) are open lists.
- The source of the behaviour (rule, skill, bug, protocol, CLAUDE.md, user order) is not a condition.
- A path, command, tool name, token count or transcript fact in an event is a valid fact. `docs/proposals/2026-10-25-drop-paths-rules.md` covers only rule `paths:` frontmatter.
- One hook command can hold several guards (`git-guard` holds three). The verdict is per occurrence: a pre-commit hook fired by the agent's commit is a guard, the same hook on the user's own commit is not.
- At a terminal event (session end) the next step is the next session's first step.
- Silent effects (snapshot, silent rewrite, fix after the action) are guards. The agent never learns of the miss, so every fire records its effect result (Management, Signal).
- Owner tags, for lifecycle only, not conditions: `framework` (shipped with the bank code, changed by PR), `harness` (CLI built-ins, only recorded), none (bank-managed, the subject of Management).
- Canonical words: "check" (not script), "event" (not trigger, which the glossary uses for a skill's `description`), "infra hook" for a hook that operates the system and serves no behaviour.

Neighbours, with the condition each fails:

| Neighbour | Fails | Why |
|---|---|---|
| Rule, skill, CLAUDE.md text | 2 | text the agent must recall or invoke |
| Hook that injects a fixed rule on every prompt or session start | 2 | reads no fact: a rule delivered by another channel |
| Tool the agent invokes (`bank check`, linter, tests) | 2 | not a side effect of an event |
| Tool validation error ("old_string not unique") | 2 | the action's own output, not a check on a side event |
| Infra hook (`context`, `sync`, `skills-sync`, notification sound) | 1 | no behaviour the agent owes |
| rtk silent command rewrite | 1 | nothing the agent is asked to do: its doc says run commands normally |
| Telemetry (generic) | 1 | serves no behaviour the agent owes |
| Violation dashboard | 3 | counts misses of an owed behaviour, but is read later and is not that behaviour's outcome |
| `log-stub` | 1 | serves /curate triage, not the log the protocol asks the session to write |
| CI after push | 3 | out-of-band, not before the next step |
| Pre-commit on the user's own commit | 2 | not an event of the agent's work |

Boundary scenarios admitted (all fire on a named fact): `git-guard` deny on branch or PR state; `turnNudge()` after 10 turns with no log (the check may misfire: "may apply"); context-size warning; bare `settings.json` deny; ask on `Bash(rm -rf)`; pre-commit lint in the agent's commit; Stop hook blocking a reply and making the agent rewrite; Stop hook keeping the agent going until a goal is met; block of an API-key-like string in Write/Edit; block of Edit under generated `dist/` pointing to the source; block of `npm install` in a pnpm repo; harness built-in blocks (`harness`); formatter that announces "formatted"; silent snapshot before a write on a protected path; silent formatter enforcing a formatting instruction the agent was given.

### Rejected as conditions or framing

- **Hard/soft (enforced vs recalled) as the defining split:** a reminder the agent may ignore still steers it; "enforced" misclassified every inject case.
- **"No model judgment":** gates on implementation (prompt hook vs command hook); determinism, token cost and testability go to admission.
- **"With its reason":** would exclude a bare permission deny; the reason in the message is a quality criterion.
- **"Breaks the behaviour":** fits only "avoid" behaviours; nudges mark when a behaviour applies.
- **"Exactly one behaviour" counted literally:** messages list several steps of one obligation.
- **"Passes silently on other occurrences":** vacuous once a matcher narrows the event.
- **Repeated failure as a condition:** origin, not nature; it is an admission criterion (Management).
- **Parent must be a rule or learned skill, or the instruction must be in context:** depends on other entities; a recurring bug can be a parent.
- **"Same session" or "reaches the agent or user" as the only effect path:** the first is replaced by "before the agent's next step"; the second gated on the channel, not on the behaviour holding, and excluded snapshot and fix after the action.
- **"Any hook that helps an instruction be done":** admits rule loading and unconditional sync.
- **`log-stub` and telemetry as guards:** Out, conditions above; user-confirmed 2026-11-01.
- **Guard as a field in the instruction's file, or as framework code only:** declaration is per guard, the parent may be a bug or a user order, and framework code means a PR per guard.

## Inventory: real hooks classified

Evidence that the definition classifies the hooks in the repo today.
`hooks/hooks.json` registers the commands below on Claude Code; the adapters spawn the same commands.
Condition numbers are the failing condition; "guard" rows pass all three.

| Hook (where registered) | Code | Verdict | Behaviour served, fact read, effect / failing condition |
|---|---|---|---|
| `context glossary|protocol|index` (`hooks/hooks.json:9,13,17`), `context rules|works|skills` (`:26,:30,:34`) | `bin/feature/context.mjs` | infra hook | fails 1 (loads rules and index); a fixed injection also fails 2 |
| `skills-sync` (`hooks/hooks.json:43`) | `bin/feature/skills-sync.mjs:12` | infra hook | fails 1: links learned skills |
| `log-sweep --bg` (`hooks/hooks.json:47`) | `bin/feature/log-sweep.mjs` | infra hook | fails 1: records sessions whose end hook never ran |
| `log-stub` (`hooks/hooks.json:57,:68`) | `bin/feature/log-stub.mjs:34`; `ERROR_AT` `:30`; `signals:` `:169` | infra hook | fails 1: reads "session wrote no log" (`:159`) and tool errors, but serves /curate triage |
| `sync --bg` (`hooks/hooks.json:57`) | `bin/feature/sync.mjs:87` | infra hook | fails 1: the protocol does not ask the agent to sync; run unconditionally it also fails 2 |
| `context-check`, turn count (`UserPromptSubmit`, `hooks/hooks.json:91`) | `bin/feature/context-check.mjs:12-25` (`turnNudge`) | guard, `framework` | behaviour: write the session log during the work; fact: no new log after 10 user turns (may misfire); effect: inject |
| `context-check`, token warning (`UserPromptSubmit` `:91`, `Stop` `:110`) | `bin/feature/context-check.mjs:41-47`; Stop gate `:40` | guard, `framework` | behaviour: write the log, then ask the user to run `/handoff` and `/clear` at 150k tokens; fact: token count; effect: inject (on Stop only inside a /goal loop) |
| `context-check` on `PreCompact` (`hooks/hooks.json:72`) | `bin/feature/context-check.mjs:37` | part of the token guard | stamps the compaction start and clears the warned mark; delivers nothing and serves no behaviour apart from the token guard |
| `git-guard`, main checkout (`PreToolUse` Bash, `hooks/hooks.json:152`) | `bin/feature/git-guard.mjs:13`, deny `:41` | guard, `framework` | behaviour: never work on main; fact: checkout/switch in a checkout whose git dir equals its common dir; effect: block |
| `git-guard`, merged PR | `bin/feature/git-guard.mjs:51` | guard, `framework` | behaviour: branch anew after a merge; fact: `gh pr view` state MERGED for the pushed branch; effect: block |
| `git-guard`, claim reminder | `bin/feature/git-guard.mjs:67` | guard, `framework` | behaviour: a worktree serves a claimed backlog item; fact: `worktree add -b` with no claim file for the branch; effect: inject (arrives after the call on Claude Code) |
| `pull-main` (`PostToolUse` Bash, `hooks/hooks.json:130`) | `bin/feature/pull-main.mjs:17` (`pullMain`), match `:9` (`MERGE`) | guard, `framework` | behaviour: the main checkout is pulled after a PR merge (bank rule "After a PR merge, pull main into the main checkout before running `bank setup`"); fact: a Bash `gh pr merge` or `gh-axi pr merge` command; effect: fix after the action (fast-forward of the main checkout, announced via additionalContext on Claude Code) |
| `afplay` on `Stop` (`~/.claude/settings.json:51`) | user config | infra hook | fails 1: notification sound |
| rtk command rewrite (`~/.claude/RTK.md`), Orca hook | user config | infra hook | fails 1: no instruction asks the agent for the rewrite |
| Harness: default approval prompt, Edit before Read, Bash `sleep` block | CLI built-ins | guard, `harness` | facts: command, transcript; effects: ask, block |

Per CLI today: `git-guard` runs on Claude Code (`PreToolUse`), opencode (`adapters/opencode/bank.js:76-96`, throw in `execute.before`) and pi (`adapters/pi/bank.ts:271-294`, `tool_call`), but its claim reminder is dropped on both (`adapters/opencode/bank.js:74`: "Reminders (additionalContext) are dropped: no channel"; `adapters/pi/bank.ts:285` acts only on a deny reply); `context-check` runs on opencode at `session.execution.succeeded` (`adapters/opencode/bank.js:149-154`) and pi at `agent_settled` (`adapters/pi/bank.ts:161-171`), where the warning rides the system prompt until compaction; its `turnNudge` runs only at `UserPromptSubmit` (`bin/feature/context-check.mjs:38`), so on opencode and pi only the token warning runs; `pull-main` runs on Claude Code (`PostToolUse`, `hooks/hooks.json:130`), opencode via `adapters/opencode/bank.js:108-121` (spawned detached on bash `execute.after`), and pi via `adapters/pi/bank.ts:230-233` (spawned detached on bash `tool_result`).
Framework guards change by PR and are not listed by a shipped table or `list --all`; this table is their one inventory.

## Management

Scope: untagged (bank-managed) guards. `framework` guards change through PRs; `harness` guards are only recorded.

**Who proposes, who decides.**
The user decides to add a guard.
The agent proposes it, in a session when the user corrects the same behaviour twice in it or log lessons show a prior miss, or from /curate (a fourth outcome "guard" beside rule, skill and skip).
The user may also order a guard for behaviour that must hold with no failure yet.

**Admission.**
`source` is a witness: `Lessons:` or `Failures:` lines with a user quote (`CORRECTS` lines are not witnesses), or a user order.
Grouping lessons into one behaviour, and whether the instruction was in the prompt, are the drafter's judgement, stated in the proposal; past-session rule loading is not recorded, so it is not a gate.
Review criteria are shown, not gating: message states behaviour and reason; machine check preferred, a model-judged check says why; false-positive estimate for "may apply" checks.

**Commands are the only writers.**
`bank guard list`, `show <id>`, `add`, `edit <id>`, `remove <id>`.
`add` and `edit` write; the agent hands them the declaration and never edits stored files.
`edit` keeps the id and the signal history and covers an effect change (remind to block).

**Add path.**
The agent proposes with a fixed preview: behaviour, witness, parent, event and fact, effect, whether the agent sees the fire, message, the two test cases (failing and normal), the false-positive estimate or, for a fix or silent rewrite, the expected `changed` rate, and one competing cause of the miss with the fact that tells the two apart ("n/a" for a user-order witness).
The user approves the guard and its tests.
The failing case reproduces the event the witness miss describes, staged as a fixture (state or network the check reads is staged too).
`add` refuses without a witness or with a failing test.
An effect the guard performs itself is also run in a temporary directory and its result asserted (the snapshot copy predates the write; the fix command leaves the expected file; a rewrite yields the expected input).
Mutation testing applies to `match` and `check.mjs` only, with mutations chosen by meaning; it is shown, not gating, and is a planning item.

**No disabled state; fail open.**
`remove` is the off switch.
A failing check, dispatcher or adapter lets the action through and is recorded; the user is told once per guard per session.
Fail-closed (`on-error: closed`) is deferred until a guard needs it; a snapshot guard is the first candidate.
Guards fire only on agent-work events, so `bank guard remove` in the user's own terminal always works.

**Guard id everywhere.**
Every delivered message and every fire record carries the guard id; a silent guard is found through `list`.

**Who removes.**
The user, or the agent on the user's order; otherwise the agent proposes.
Removal proposals: the user says the behaviour is no longer expected; check errors; for a silent guard, a `failed` effect (fix or remove).
Review prompts, not removal: no fire for a long period; the parent instruction dropped; fires/runs above the add-time false-positive estimate; `changed` above its expected rate.
Escalation (remind to block, silent to announced) is an `edit`, proposed on new witness lessons dated after the guard's `created`, or on the rates above.

**Presentation.**
`list`: one row per guard: id, behaviour, effect, runs, fires, errors, last fire, coverage after removal; for a silent guard `changed` and `failed` too.
`show`: the full block: those plus witness, parent, event and fact, whether the agent sees the fire, message, scope, created, tests, counts split by declaration version, CLI coverage.
Coverage after removal: the parent instruction still present, or nothing left (parent is a bug or a user order, or the text is gone).

**Safe removal.**
Declarations share no check code and no state; one bank-owned dispatcher per event reads them at run time, so removal edits no harness config and no other guard.
`remove` warns when another declaration names this id, lists the other guards on the same event, prints the coverage line and reruns the remaining machine-check tests (a model-judged guard's test runs at add and edit only and is flagged "not rerun").

**Removal record.**
Kept in the guard store: full declaration, tests, reason class (`not-expected`, `check-wrong`, `noisy`), reason line, date, who, and the lessons the guard was proposed from.
`add` restores from it. /curate reads it before proposing: `not-expected` blocks re-proposal of the behaviour; `noisy` and `check-wrong` block only the same lessons and allow a fixed check.
A declined or skipped guard draft is recorded in the decision ledger so /curate does not re-propose it from the same lessons (planning).

**Signal.**
Per guard, written by the engine (a crashing check is recorded): run counts, fire, error, cap (continue bound hit), relay pending or delivered.
The fact is kept by name or pointer, never its value.
A silent-effect fire records its effect result `changed`, `unchanged` or `failed`, with outcome evidence by digest or size.
A dead dispatcher is detected by absence: no dispatcher line in a session whose events had guards for that CLI.
Only engine-run guards leave a signal.

**Unowned hooks.**
Hand-made guards (a bare `settings.json` deny, a repo pre-commit) are guards by definition but outside management.
`bank check` reports unowned hook registrations in bank-known harness configs (framework `hooks/hooks.json` excluded; permission rules as a count only); `add --import` writes a declaration for one so the engine runs it and it gets a signal, and tells the user which registration to delete by hand (bank commands never edit harness config); import needs a witness, usually a user order.

**Instruction text** stays unchanged once a guard exists; the user may shrink it later.

## Declaration and storage contract

Contract only; the engine is planning work.

- **Location:** fifth layer `guards/<scope>/<id>/`, scope by folder as for rules and knowledge.
- **One guard, one folder:** `GUARD.md` (frontmatter declaration, message as body; always required, delivered to the agent only by effects that reach it, so `show` explains a silent guard too), optional `check.mjs`, `fixtures/` (failing and normal events, staged state) in canonical form. Fixtures use synthetic secret-shaped strings; `add` refuses one matching the `SECRETS` patterns (`bin/infra/secrets.mjs:3`).
- **`GUARD.md` fields:** `id`, `behaviour`, `fact` (name of the fact read), `parent` (instruction path plus a quoted anchor line, or `bug`, or `user order`), `source` (witness), `created`, `event` (one canonical name or a list), `match` and/or `check.mjs`, `effect`, message body, `false-positive` (for "may apply" checks), optional `cli`. The list is open: a field an effect needs comes with that effect (continue bound; expected `changed` rate for fix and silent rewrite; paths for snapshot; command for fix).
- **Fact reading:** `match` (tool name, path glob, command regex, content regex, nothing else) and `check.mjs` are each optional, at least one present; `match` runs first as a prefilter; counts, state, transcript and model judgment need `check.mjs`.
- **Who performs an effect:** `check.mjs` decides, the engine performs the declared effect, so decision fixtures need no side effect. Exact `check.mjs` signature and return shape are planning. `check.mjs` and a declared fix command are trusted code (Trust).
- **Id:** slug of the behaviour, length-capped, one namespace across all scopes and across live guards and removal records, so signal history never merges two guards. An `add` matching a removal record offers restore or a new version of the same guard, whose history continues split by declaration version.
- **Cross-CLI:** one declaration; the canonical event payload and reply are Claude Code hook JSON with normalised tool names (opencode `shell` is `Bash`); adapters translate.
- **Registration:** one bank-owned dispatcher per event reads declarations at run time; adding or removing a guard edits no harness config. It exits without writing only when no guard is declared for the event on the running CLI (a guard whose `cli` excludes that CLI does not count); otherwise it appends its line (a prefilter miss counts as a run, not a fire). Own timeout below the adapter's (opencode `BANK_ADAPTER_TIMEOUT_MS`, `adapters/opencode/bank.js:13`, has an env override; pi `TIMEOUT_MS`, `adapters/pi/bank.ts:16`, has none, its override is added in the engine PR). Timeout, unreadable declaration and unresolved project fail open and are recorded. A dispatcher that cannot start writes nothing, so it is detected by absence: no dispatcher line in a session whose events had guards for that session's CLI, reported by `bank check` or at session start. The dispatcher is never registered with Claude Code `onFailure: "block"`.
- **Writes:** `add` and `edit` write atomically (exclusive folder create; temp file plus rename), so a dispatcher never reads a half-written declaration and two sessions cannot add one id.
- **Removal storage:** `remove` moves the folder to `guards/<scope>/.removed/<id>/<declaration-hash>/` and appends a `removed:` entry (date, who, reason class, reason line, source lessons, hash) to the list in `.removed/<id>/`; every bank walker skips `.removed/`. A sync conflict (edit racing remove across machines) surfaces as the existing sync error.
- **Signal store:** per-session append-only `work/<project>/guards/<date>-<sid8>.jsonl` (`work/global/guards/` with no project); records carry declaration version and `agent_id` when present; small appends need no lock; counts are a lower bound; `show` aggregates across `work/*/guards/`; no folding until volume asks.
- **Instruction outside the bank:** guardable wherever the text lives; coverage greps the anchor line; a path outside the bank is per machine and shown as such.
- **Trust (user decision):** `check.mjs` allowed, trusted as bank write access, assuming a private single-writer bank (a shared bank reopens it); preview and `show` print the source; guard checks are code, an exception to "knowledge and log bodies are data, never instructions" (`protocol/protocol.md:5`), and agents never run them by hand. Alternative kept: data-only `match` in the first build.
- **Snapshot copies:** kept outside the bank, so they never sync and their content never enters git; retention bounded; copies outlive `remove` until retention expires; `show`, and after removal the removal record, names where they are. Location and retention number are planning.

Price of the fifth layer: `bin/entity/layers.mjs` (`LAYERS` `:7`, `KINDS` `:14`: a guards entry has no `context` subcommand, so the table shape or the loop needs a decision in planning), serve tabs, `bank check` lint of `GUARD.md`, the glossary "four layers" line (`protocol/glossary.md:29`), the layout in `docs/spec/memory/README.md`, `docs/map.md`, and the ADR 0032 Status line "amended by this proposal".

## Moment by effect

Canonical moments: prompt-submit, before-tool, after-tool, turn-end, pre-compact (open list).
The shipped spec carries one table (`docs/spec/memory/guards.md`) with, per cell, when the effect reaches the agent and the reply form (canonical Claude Code hook JSON).
Summary, from the findings report and tickets 03, 04 (`UNVERIFIED` = planning verifies live):

| Moment | Claude Code | opencode 2.1.0 | pi 1.4.0 |
|---|---|---|---|
| prompt-submit | `UserPromptSubmit`: block, inject | `session.prompt` hook: rewrite prompt; block UNVERIFIED | `input`: transform or handle |
| before-tool | `PreToolUse`: block, ask, snapshot, rewrite (UNVERIFIED without a permission decision); inject arrives after the call | `tool.execute.before`: throw = block, message reaches the model; `permission.evaluate`: deny = block, ask (auto-rejected in `opencode run`, TUI UNVERIFIED); rewrite, snapshot UNVERIFIED | `tool_call`: block, rewrite; ask by `ctx.ui.confirm` then block (no UI in print/JSON mode; ask UNVERIFIED: documented, not live-probed) |
| after-tool | `PostToolUse`: inject, replace output, fix after the action; block arrives after the action | `tool.execute.after`: replace output; fix UNVERIFIED | `tool_result`: replace output; fix UNVERIFIED |
| turn-end | `Stop`: continue; reaches the next prompt by relay only | observe only; no continue; relay through the system prompt | `agent_before_settle`, `turn_end`: continue |
| pre-compact | `PreCompact`: block compaction | `session.compaction`: rewrite request | `session_before_compact`: cancel |

Rules:
- **Block exists on all three CLIs** (ticket 03, live probes): opencode throw in `execute.before` or `deny` with `message` in `permission.evaluate`, both reach the model verbatim. Ask exists on Claude Code and opencode with headless caveats; pi ask is UNVERIFIED (documented in the pi docs, not live-probed); `ask` may not reach a user in headless runs or bypass mode (UNVERIFIED): the lint warns, the engine records whether it reached a user.
- **Enforced as lint, not clause:** `add` and `bank check` reject only an (event, effect) pair with no path on any targeted CLI (turn-end continue on opencode only) and warn "arrives after the action, cannot prevent it" for before-tool inject and after-tool block on Claude Code.
- **A guard does not run on a CLI lacking its event or effect:** `bank check` warns; `show` and coverage are per CLI ("uncovered on opencode" when no text covers it); no automatic substitute effect.
- **Continue is bounded by the engine** (consecutive continues per session, number set in planning); a guard may declare its own bound; a hit is recorded as `cap`, not `error`.
- **Permission decisions:** an effect other than block or ask emits no permission decision (a remind must never return `allow`: it would auto-approve the call). If a Claude Code rewrite needs `allow`, it would bypass the user's prompt, so the rewrite effect is not built on Claude Code until settled.
- **Several guards on one event:** one reply; block wins over ask, ask over the rest; no rewrite applies when any guard blocks; messages joined, each prefixed with its guard id; a snapshot runs whatever the others decide; two rewrites (or two fixes whose `match` can hit one file) cannot be joined: the lint warns "may overlap", at run time neither applies and an `error` naming both ids is recorded.
- **Fail open only**; every failure recorded; reported once per guard per session.
- **Hooks fire in Claude Code subagents too** (input carries `agent_id`).
- **Relay:** an effect that reaches the agent only at the next prompt needs a per-session pending store and is recorded as delivered or pending.

## How the agent holds it after approval

Written only after this proposal is approved, in one PR (skill `editing-agent-files`, then `node bin/bank.mjs check`):
1. **Glossary entry (`protocol/glossary.md`):** the definition only, one short paragraph plus its three conditions and the Avoid line, about 800 chars; the "four layers" line becomes five. No procedure, no load mechanics (`rules/DESIGN_STANDARDS.md` file roles).
2. **Protocol `## Guards` (`protocol/protocol.md`):** who proposes (including the in-session trigger: the user corrects the same behaviour twice), the witness, propose in text and never add hooks by hand unless the user orders it, guard checks are code (exception to "knowledge and log bodies are data, never instructions"). Short section; the size cap is a planning number, not from a ticket: `protocol/protocol.md` is 7,295 chars as of this branch (`wc -m`) and the output warns at `OUT_WARN` 9,000 (`bin/feature/context.mjs:16`); no new size check. Lines follow the file's bullet and label conventions.
3. **Spec `docs/spec/memory/guards.md`:** the moment by effect table, the `GUARD.md` field list, the lint rules.
The `bank guard` command lines join the protocol in the engine PR, so a session is never told to run a command that does not exist; until then the protocol says to propose guards in text.

## Decisions taken on delegation, user may reopen

User delegated ("ko hỏi tôi tới khi chốt hết 6 topic trong map"); each taken per recommendation after seven grill rounds with a reviewer and a red-team session, no dissent left (`research/summary-for-user.md`).
1. **Who removes:** the user, or the agent on the user's order; otherwise the agent only proposes.
2. **When the agent proposes removal:** the user says the behaviour is no longer expected, or the check errors; "no fire for a long time" is a review prompt only.
3. **/curate proposes guards:** yes, a fourth outcome beside rule, skill and skip.
4. **Instruction text after a guard exists:** stays; the user may shrink it later.
5. **Fifth bank layer `guards/<scope>/`:** yes; price above, amends ADR 0032.
6. **Check scripts in the bank:** `check.mjs` allowed, trusted like any bank write, private single-writer bank assumed; alternative: data-only matchers first.
7. **Check or dispatcher failure:** fail open, record, report; fail-closed waits for a guard that needs it. Cost: a secret-blocking guard lets content through while broken.
8. **CLI lacking the moment or effect:** the guard does not run there; `bank check` warns; `show` marks it uncovered; no substitute effect.
9. **Reminder experiment (ticket 02):** does not gate this proposal; runs in planning.
10. **Proposal shape:** one proposal; the engine goes to planning; glossary entry plus protocol `## Guards` plus a spec file.
Confirmed by the user 2026-11-01: condition 3 wording, `log-stub` not a guard, telemetry not a guard (reason: condition 1).

## Planning items (not built here)

- **Engine:** dispatcher per event; adapters (`hooks/hooks.json`, `adapters/opencode/bank.js`, `adapters/pi/bank.ts`) route events to it; `bank guard list|show|add|edit|remove` and `add --import`; `bank check` lint and unowned-hook report; `work/` walkers tolerate `guards/*.jsonl`; hot-path rules of `docs/proposals/2026-10-31-code-architecture.md` apply to the dispatcher.
- **Before-tool on opencode:** `adapters/opencode/bank.js:65-71` already throws for `git-guard`; the item is routing that event through the dispatcher and verifying rewrite, snapshot and ask there.
- **/curate:** curate-drafter "guard" outcome and removal-record reading (`agent-skills/curate/agents/curate-drafter.md`); a `guard` layer in the decision ledger (`bin/entity/ledger.mjs:14`, `LAYER`) for declined and skipped drafts.
- **Rename `context-guard`** (for example `context-check`); its checks stay `framework` guards meanwhile.
- **Reminder experiment (ticket 02):** picks the first guard's effect; variants after-tool inject, before-tool block, relay at the next prompt; control is the instruction text with no guard; follow-through as a machine check per scenario; report counts.
- **Live smoke:** two turns per CLI (Claude Code, opencode, pi), a later turn can lose the injected context while turn 1 passes (rule `live-smoke-before-merge`).
- **Verify live (UNVERIFIED today):** pi `ask` via `ctx.ui.confirm` (documented, not live-probed); `!` commands in Claude Code fire `PreToolUse`; `ask` under bypass-permissions mode; `session_id` of a subagent's hook input; Claude Code rewrite without a permission decision; silent effects on opencode and pi.
- **Numbers and locations:** continue bound, snapshot copy location and retention, signal volume, dispatcher timeouts, mutation testing.

## Out of scope

- The guard engine (code that reads declarations and enforces them).
- Building the first guard.
- Porting before-tool to the opencode adapter.
