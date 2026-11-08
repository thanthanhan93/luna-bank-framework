# Proposal: Orca dispatch for orchestrate

Date: 2026-11-06, revised 2026-11-08 · Status: accepted 2026-11-08 (decision record below; smoke in Evidence) · Map: `docs/wayfinder/orca-ops-dispatch/map.md`

Revision 2026-11-08 aligns the proposal with the repo after the skill regroup (PR 315/316), the work-layer rework (ADR 0039), the guard engine (`subagent-start`, tool-cap guards) and the curate writer on sonnet (PR 336).
Decision record for this revision: `/Users/than.an/bank/work/luna-bank-framework/docs/2026-11-08-orca-dispatch-realign-report.md` (`## Decision`).

## Intent

Orchestrate and curate currently dispatch all work as subagents inside the coordinator's session.
Orca offers agent sessions that are independent (own context window, own terminal) and observable (worktree cards, comments, `tui-idle` waits).
This proposal decides which dispatch moves to Orca agents, judged only by observability and session isolation - no hard cost metrics.

Orchestrate and curate keep their subagent dispatch as the default and stay unchanged.
The Orca dispatch covers orchestrate's implement, fix, plan and proposal calls only; curate stays on subagents (decision 3).
It lives in its own skill, `agent-skills/orchestration/orca-dispatch/SKILL.md`, which replaces those calls when it loads (decision 6).
Orchestrate keeps the `.worktrees/` convention for its own integration worktree.

## Goals and non-goals

- **Goals**: work visible on Orca cards while it runs; each dispatched agent gets a fresh context window.
- **Non-goals**: cost-per-task measurement; review flow with PR-linked worktrees; episodic recall via Orca session search; scheduled automations; absorbing the parked `background-curate` backlog item.

## Decisions

### 1. Dispatch boundary (map ticket 3)

**Move to Orca agents**:
- Implement calls.
  A sequential task runs as an Orca agent launched inside the item worktree, as a sequential task runs there today.
  A parallel task gets an Orca worktree branched from the item branch's HEAD; the coordinator merges it back and removes it, as it does for parallel tasks today (`agent-skills/orchestration/orchestrate/SKILL.md` steps 2 and 4).
  Fix calls continue in the same agent via `terminal send`, keeping the commit chain.
- Proposal writing, launched via `agent launch` in the item worktree, when the settled rulings are already in files and the brief points to them. A short proposal, or a draft that settles new rulings with the user, stays in session.
- Plan writing, launched via `agent launch` inside the item worktree so the agent reads the item branch's code. The plan itself is saved to the bank as `writing-plans` requires, so launch location does not decide where it lands; this corrects ticket 03, which expected the plan to land on the item branch.

**Keep as in-session subagents**: S-tier fact gathering, plan review (findings feed one revise call, sent to the plan agent via `terminal send`), code/doc review (triage needs coordinator context), verify (verifier-only).
**HITL steps stay in the main session.**

The brief follows the `implementer-brief` skill (orchestrate step 3) and pastes the plan task verbatim plus every `Ruling:` line touching it (orchestrate step 3).
A task worktree does not claim the item; the claim stays on the item worktree (`protocol/backlog.md`).

Two independent thinkers (`glm-5p3`, `claude-sonnet-5-5`) converged on this split in the map (ticket 03, user-approved).
Corrections to ticket 03: a sequential implement task runs in the item worktree instead of a new Orca-made worktree; plan placement as above; curate dropped out of Orca dispatch (decision 3).
The first also corrects ticket 04, which briefed every implement call with `worktree create --prompt`; decision 2 uses `agent launch` for every task.
Two later thinkers (sonnet, opus), given the goal and constraints but not this proposal, chose the same boundary for implement, fix, plan and proposal calls (run 2026-11-06, in the session that wrote this proposal; not recorded in a ticket).

### 2. Briefs and the return path (map ticket 4)

One-shot brief at launch (`agent launch` in the task's worktree for implement tasks, plan and proposal; parallel-task worktrees are made with `git worktree add`, decision 4): short prompt pointing at files already on disk (item, proposal, rulings, plan task) plus a **mandated machine-readable final report line** (`REPORT:` with red evidence, the full-suite exit code, sha or path).
No prose retelling of settled context.
The launch pins `--surface terminal`.

Git is the source of truth for results.
Results return as **artifacts**: `Task <N>: done <sha>` appended to the plan (resume check unchanged), proposal/plan files, commits.
Completion is detected with `terminal wait --for tui-idle --timeout-ms <ms>`; one `terminal read --screen` per brief then collects the final report line.
The line is a completion signal, never the verdict.
`orchestration worker-start` + `worker_done` is not taken: unproven for an opencode worker, and it couples to Orca's supervised coordinator role the user did not ask for (report Decision Q1).
Continuing work = a new brief via `terminal send`.
The coordinator verifies by running tests inside the task's worktree; exit codes are the truth (verifier-only holds).

The agent updates its card comment at checkpoints (implementing, done, blocker) for the human, with `orca worktree set --worktree <sel> --comment <text>`; the coordinator monitors mechanically via `tui-idle`.

### 3. Curate stays on subagents (map tickets 2, 3; revised)

Curate stages (`curate-extractor`, `curate-writer`, `curate-drafter`) keep their in-session subagent dispatch (`agent-skills/user-invoked/curate/SKILL.md`); curate drops out of Orca dispatch.

The risk this proposal first flagged is now confirmed from code.
`stub()` writes a stub for every non-child session (`adapters/opencode/bank.js:157-168`), so each Orca session of a curate run (one per batch, plus the writer and the drafter) would become input to the next `/curate`.
`curate prep --skip-session` excludes exactly one session id (`bin/feature/curate/prep.mjs:38-57`).
The proposal's own revert rule therefore applies now.
Rejected options and the flip: report Decision Q3 and "Rejected" below.

### 4. Agent CLI, models and Lumen setup

Revised 2026-11-08 (user order "nhớ dùng 9router model"): dispatch agents run 9router models, `--model 9router/<group>` with the group from `pick-model`'s 9router column, and the Lumen context write below is dropped: the Lumen plugin tags only requests to LiteLLM providers, so a 9router session needs no ticket.
The Lumen startup picker still opens in each new session and can hold the pasted brief unsent; the coordinator reads the screen once after launch, sends Escape, then Enter when the brief is still in the input.
The rest of this section records the Lumen path as it was decided and smoked.


Dispatch agents run **opencode** (user order 2026-11-06): `--agent opencode`, models and prefixes per the `pick-model` skill (`agent-skills/orchestration/pick-model/SKILL.md`), passed via `--model` at launch (this corrects ticket 04, whose "M = sonnet pool" differs from the table: M is the same pool as S).

A fresh Orca session lacks the Lumen work context, which blocks every Lumen-backed ref in that table until set (picker, one ticket ID, then resend the prompt; ticket 06, item 2).
A probe on 2026-11-06 (one throwaway worktree, `glm-5p3-flash` answered in 3.1s) showed the skill can set it without a person: the plugin reads `<worktree>/.lumen/contexts.json`, so the skill writes a `default` entry into each dispatched worktree.
The entry keeps `source_tool: pi` (the plugin deletes a `default` owned by `opencode2`) and sets `branch_at_confirmation` to the worktree's branch (the plugin rejects a context whose branch differs when the branch name matches a Jira key pattern, a trailing `-<digits>`).
The ticket is the project's `default`; the probe did not check the gateway's spend log for it.
The exact steps live in the skill (`agent-skills/orchestration/orca-dispatch/SKILL.md`, "Before launch"), not here.
Dispatch is unattended: the plugin's startup picker still opens in each new session, and the coordinator dismisses it with Escape before a `terminal send` (an Enter there picks a ticket).

Orca's help does not state where `worktree create` places worktrees.
The skill creates parallel-task worktrees with `git worktree add` under `.worktrees/` and passes them to `agent launch --worktree path:`, so placement does not matter; `worktree create` is not used.
`orca worktree rm` also tries to delete the checked-out branch (it keeps branches it cannot prove merged), so the skill removes a task worktree with `git worktree remove` after the merge.

### 5. Hooks, guards and session records on a dispatched session

An Orca-launched opencode session carries the session marker (`BANK_DISPATCH=1`, launched with `--standalone`): the adapter treats it as a child session, so it gets the `subagent` context group, `subagent-start` (`tool-call-inject`), the `agent_id`-keyed `tool-cap-warn` and `tool-cap-block`, and leaves no stub; it also gets the before/after-tool guards and git-guard.
It loses `disallowedTools`.
The brief carries the write boundary.
One `backlog sync --bg` per dispatched session is accepted.
The session also gets the protocol and works inject (`adapters/opencode/bank.js:64-76`): it sees the claimed item in full (`bin/feature/context.mjs:67`) and receives the session-owner duties to write a log, update the item's Todo and run `backlog add`/`claim` (`protocol/protocol.md:56,63-64`), which Claude Code subagents never receive (`hooks/hooks.json:90-95`).
The brief therefore states that the coordinator owns the item, its Todo, the session log and every `bank backlog` command: the agent runs none and writes no bank file outside its write boundary.
This also covers the item's `Plan:` line that `writing-plans` asks for (`agent-skills/orchestration/writing-plans/SKILL.md:16`): the plan brief tells the agent to skip it, and the coordinator writes it.
Rejected options and flips: report Decisions Q2 and Q4.

### 6. Where the Orca dispatch lives

A framework skill, `agent-skills/orchestration/orca-dispatch/SKILL.md`, separate from orchestrate and curate (user correction 2026-11-06): the Orca commands stay out of the two skills it overrides.
Its description names the moments it applies: orchestrate implement and fix calls, plan and proposal writing.
It holds the Orca commands, the brief template with the final-report-line requirement, the Lumen setup step, and the verify-in-the-task's-worktree rule.
The brief template also tells the agent to read its role file first (`${BANK_FRAMEWORK:-$HOME/.config/luna-bank/framework}/agents/implementer.md` or the `writing-plans` skill), because subagent types carry those fixed rules and an `agent launch` session does not.
The skill triggers automatically on its description (user decision 2026-11-06); when the user says to use subagents for a run, the skill is skipped for that run.
Override mechanism: when it loads, its text states that for those moments the dispatch it describes replaces the subagent call the framework skill names; the framework skills stay valid as the default when it is absent.
`agent-skills/orchestration/orchestrate/SKILL.md` and `agent-skills/user-invoked/curate/` stay unchanged.

This departs from ticket 05's earlier list of changes (edit orchestrate SKILL.md steps 3-4 and curate guidance): a separate skill leaves both untouched.

## Evidence

- **Implementer spike** (`--agent claude`, before the opencode order): a real red-green task via Orca completed clean in 1m32s; a one-shot self-contained brief sufficed; the mandated report line made the screen read reliable.
- **Context parity** (report 3): before the marker an Orca-launched opencode session got the full session-start inject and no per-type tool cap; with the marker it gets the `subagent` context group, the `agent_id` guards and leaves no stub (Evidence line "Session marker smoke" below).
  Independence from Orca is conversation-history isolation, not information isolation.
  Real differences: return path (tool result vs screen), the Lumen setup step, no subagent-only guards without the marker (decision 5), and a separate session record per Orca agent.
- **CLI check**: all Orca commands the skill uses are valid in Orca 1.4.245 (`--help`, 2026-11-08).
- **Live smoke 2026-11-08** (throwaway item `orca-smoke-run`, worktree `.worktrees/orca-smoke-run-1108`, opencode `glm-5p3-flash`, Orca 1.4.245):
  - Sequential implement in the item worktree: red on assertion, commit, full suite exit 0, `REPORT:` line on screen after `tui-idle`; 1m23s.
  - Plugin inject: the agent answered that its system prompt holds "Memory bank protocol" on turn 1, and on turn 2 (sent via `terminal send`) also named the claimed item from the works inject.
  - Fix via `terminal send`: same agent, red then green, next commit in the same chain.
  - Parallel implement in a `git worktree add` worktree from the item branch: commit, merge back, full suite exit 0 on the merged branch; its session saw no claimed item (task worktree does not claim).
  - Proposal write (`jet-planner`) and plan write (`writing-plans` loaded by the agent, saved to the bank path): both landed; the plan agent wrote no `Plan:` line, so the coordinator adds it (skill "Collect").
  - Card comments: both worktrees showed the agents' `done` comments in `orca worktree ps`.
  - Bank: the item file and its `.claim` kept their hashes; the only new files under `work/<project>/log/` were hook stubs (one per agent turn end; the item worktree's carry `item:`, the task worktree's none).
  - Lumen: every launch ran on the written `default` context (footer `Lumen CDS-3333`), but the plugin's startup picker still opens in each new session and keeps focus; the skill sends Escape before a `terminal send`.
  - Auto trigger: a headless Claude Code coordinator (`claude -p "go on backlog item orca-smoke-run: implement the plan's tasks ..."`, sonnet, skill linked from the branch) loaded `orca-dispatch` on its own and launched an Orca agent in 3 of 3 runs on the description naming the spawn moment; on the earlier description it spawned `luna-bank:implementer` subagents in 1 of 2 runs.
  - Opencode coordinator: `opencode run --model jet-planner/glm-5p3 "go on backlog item orca-smoke-oc: implement the plan's tasks ..."` loaded `orchestrate`, `pick-model`, `implementer-brief` and `orca-dispatch` on its own, launched an Orca agent (`jet-executor/glm-5p3-flash`), verified with the full suite, appended `Task 1: done <sha>`, closed the terminal, and kept review on in-session subagents.
  - 9router agent (`9router/role-strong`, after the switch): red on assertion, commit, test exit 0; the launch left the brief unsent behind the Lumen picker until Escape then Enter. `9router/role-standard` failed with "No active credentials for provider: antigravity" (router setup, not the skill).
- **Full cycle on 9router, 2026-11-08** (throwaway item `orca-smoke-9r`):
  - Proposal write and plan write on `9router/role-strong`: both landed; the plan agent skipped the `Plan:` line as briefed.
  - A Claude Code coordinator (`claude -p "go on backlog item orca-smoke-9r: implement the plan's tasks in parallel ..."`) loaded `orca-dispatch` on its own, launched two parallel agents on `9router/role-fast` in task worktrees, sent Escape then Enter past the picker, merged both, ran the full suite (exit 0) and appended both `Task <N>: done` lines.
  - Implement then fix via `terminal send` on `9router/role-fast`: `half(x)` shipped as `x / 2`; the fix call ("half(5) returned 2.5, expected 2") went to the same agent, which pasted the red assertion (actual 2.5, expected 2), fixed it and committed on the same chain; the coordinator's own test run exited 0 and `half(5)` returned 2.
  - The item's `.claim` kept its hash; no agent wrote a log.
  - `9router/role-standard` (pick-model's M group) fails with "No active credentials for provider: antigravity", a router setup issue: every model in that combo is on an `antigravity` or `codex` connection, and those connections are inactive in 9router; `role-fast`, `role-strong`, `role-lead` and `role-specialist` answer.
  - Band fallback: a self-triggered Claude Code coordinator on an M-band call launched `9router/role-standard`, saw `No active credentials` on the screen, closed it, relaunched on `role-strong`, which committed with red evidence; the coordinator's test and full-suite runs exited 0.
- **Out of scope after the switch**: Lumen spend attribution per ticket.
- **Session marker smoke, 2026-11-08** (adapter commit `d4323e0`, skill commit `790bd1d`, model `9router/role-fast`, `opencode --standalone`):
  - Adapter live, 2 turns in a sandbox bank: the tool-cap count file grew 1 then 2 bytes with `BANK_DISPATCH=1` and no stub was written; the control without the marker had no count file and wrote a stub. `session.get` carries no `parentID` in both.
  - Skill text, headless, 3 samples each: the next text launched `orca terminal create` with `BANK_DISPATCH=1`, `--standalone`, a 9router ref and `--worktree path:`, and the brief file held neither the budget nor the ownership line; the old text, as control, launched `orca agent launch` with both lines and no marker.
  - One real Orca dispatch, 2 turns (sandbox bank and plugin config): handle from `result.terminal.handle`, the Lumen picker did not open, `REPORT:` on screen after each turn, count file 14 then 24 bytes (under the cap of 60), `parentID` absent, no stub, the real item file, its `.claim` files and `work/<project>/log/` unchanged, and no `serve --service` left carrying the marker.
  - Not exercised: `agent_type` at the guard, the 60-call cap firing, the `context subagent` text read from the session directly.
  - Marker needs `--standalone`: in a plain TUI the plugin runs in the shared `serve --service`, which the TUI's env never reaches.

## Rejected

- **Orchestration mailbox for result return**: artifact plus one screen read covers a single-coordinator loop; a mailbox adds state and the deepest Orca coupling without a coordination need.
- **Report file at a fixed path**: adds an untracked file and a second contract; git already holds the truth.
- **Edit the framework orchestrate and curate skills to dispatch via Orca**: puts Orca commands into the default path every user of the framework runs; the separate skill carries them instead.
- **All calls, including review, to Orca**: review reports are judgment text the coordinator needs whole, and triage needs its context.
- **`orchestration worker-start` / `worker_done` for the return path**: unproven for an opencode worker and couples to the supervised coordinator role (report Decision Q1).
- **Repeatable `--skip-session` / run marker for curate**: the launch is not known to expose the opencode session id; a marker is a new stub-format contract (report Decision Q3).
- **Suppress `backlog sync` for dispatched sessions**: no observed load (report Decision Q4).

## What would change this

- **User wants curate on cards and a probe shows the launch exposes the opencode session id**: curate dispatch returns with a repeatable `--skip-session` (report Decision Q3).
- **The bank plugin does not load, or its inject is lost on a later turn, in an Orca session**: the whole dispatch reverts to subagents.
- **`gh` rate-limit or overlapping sync failures from per-session `backlog sync --bg`**: add a lock in `backlog-sync.mjs` (report Decision Q4).
- **The Lumen gateway rejects or misattributes requests from the written `default` entry**: Orca dispatch needs a person to pick the ticket; if that blocks the use, fall back to subagents.
- **The final screen line is truncated or scrolls away in the opencode TUI, or `tui-idle` fires mid-turn**: probe `worker-start`/`worker_done`, else a report file in the worktree.
- **Review calls regularly exceed ~10 minutes**: move review dispatch to Orca for card observability.

## Changes to ship

1. Align `agent-skills/orchestration/orca-dispatch/SKILL.md` per this proposal: new paths, drop curate from description and scope, `implementer-brief` step, plan task + `Ruling:` paste, `--timeout-ms`, write boundary in the brief, task worktree does not claim, card comment command, removal order (`git worktree remove` after merge), pin `--surface terminal` on `orca agent launch` (it opens as a chat when the Chat UI setting is on; the return path needs a terminal handle), and drop the claim that `orca worktree create` places worktrees outside `.worktrees/` (placement is unstated and irrelevant: the skill uses `git worktree add` + `path:`).
2. Done 2026-11-08 (Evidence, "Live smoke"): one live smoke of the full cycle before merge, on a throwaway backlog item claimed in a real worktree so the item, its `.claim` and the log dir could be checked without touching live work.
   The skill reaches `~/.claude/skills/` only via `bank setup` from the main checkout after merge, so the smoke loads it from the branch by a temporary symlink `~/.claude/skills/orca-dispatch -> <worktree>/agent-skills/orchestration/orca-dispatch` (and the opencode skills dir if opencode is the coordinator), removed after the smoke.
   Merge and `bank setup` follow a passing smoke.
   First check that the bank plugin loads and its inject shows on turn 1 and a later turn of an Orca session.
   Then: proposal write, plan write, a sequential implement, a parallel implement in its own worktree, a fix via `terminal send`, verify in the task's worktree.
   After the run, the item file, its `.claim` and `work/<project>/log/` show no write by a dispatched agent (stubs from the hook excepted).
   The Lumen probe is done (decision 4); the smoke's launches use the skill's write step, and the check is that each runs on the written context without a person picking a ticket.
   Start the smoke without naming the skill, and check that it loads and the Orca dispatch triggers on its own.
   A failed implement or plan path removes the skill again; orchestrate and curate are untouched either way.
3. No change to `agent-skills/orchestration/orchestrate/` or `agent-skills/user-invoked/curate/`.
