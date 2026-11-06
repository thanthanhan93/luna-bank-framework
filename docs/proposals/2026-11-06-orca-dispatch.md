# Proposal: Orca dispatch for orchestrate and curate

Date: 2026-11-06 · Status: draft for approval · Map: `docs/wayfinder/orca-ops-dispatch/map.md`

## Intent

Orchestrate and curate currently dispatch all work as subagents inside the coordinator's session.
Orca offers agent sessions that are independent (own context window, own terminal) and observable (worktree cards, comments, `tui-idle` waits).
This proposal decides which dispatch moves to Orca agents, judged only by observability and session isolation - no hard cost metrics.

Orca is a personal tool.
Framework code and framework skills never name or depend on the Orca CLI; orchestrate keeps the `.worktrees/` convention for its own integration worktree.
The Orca dispatch therefore lives in a personal layer outside the repo (decision 5).

## Goals and non-goals

- **Goals**: work visible on Orca cards while it runs; each dispatched agent gets a fresh context window.
- **Non-goals**: cost-per-task measurement; review flow with PR-linked worktrees; episodic recall via Orca session search; scheduled automations; absorbing the parked `background-curate` backlog item.

## Decisions

### 1. Dispatch boundary (map ticket 3)

**Move to Orca agents**:
- Implement calls.
  A sequential task runs as an Orca agent launched inside the item worktree, as a sequential task runs there today.
  A parallel task gets an Orca worktree branched from the item branch's HEAD; the coordinator merges it back and removes it, as it does for parallel tasks today (`agent-skills/orchestrate/SKILL.md` steps 2 and 4).
  Fix calls continue in the same agent via `terminal send`, keeping the commit chain.
- Proposal writing, launched via `agent launch` in the item worktree, when the settled rulings are already in files and the brief points to them. A short proposal, or a draft that settles new rulings with the user, stays in session.
- Plan writing, launched via `agent launch` inside the item worktree so the agent reads the item branch's code. The plan itself is saved to the bank as `writing-plans` requires, so launch location does not decide where it lands; this corrects ticket 03, which expected the plan to land on the item branch.

**Keep as in-session subagents**: S-tier fact gathering, plan review (findings feed one revise call, sent to the plan agent via `terminal send`), code/doc review (triage needs coordinator context), verify (verifier-only).
**HITL steps stay in the main session.**

Two independent thinkers (`glm-5p3`, `claude-sonnet-5-5`) converged on this split in the map (ticket 03, user-approved).
Four corrections to ticket 03: a sequential implement task runs in the item worktree instead of a new Orca-made worktree; plan placement as above; prep stays in the main session; the curate writer is added as a stage (both in decision 3).
The first also corrects ticket 04, which briefed every implement call with `worktree create --prompt`; decision 2 uses `agent launch` for every task.
Two later thinkers (sonnet, opus), given the goal and constraints but not this proposal, chose the same boundary for implement, fix, plan and proposal calls (run 2026-11-06, in the session that wrote this proposal; not recorded in a ticket).

### 2. Briefs and the return path (map ticket 4)

One-shot brief at launch (`agent launch` in the task's worktree for implement tasks, plan and proposal; parallel-task worktrees are made with `git worktree add`, decision 4): short prompt pointing at files already on disk (item, proposal, rulings, plan task) plus a **mandated machine-readable final report line** (red evidence, test pass/fail, sha or path).
No prose retelling of settled context.

Git is the source of truth for results.
Results return as **artifacts**: `Task <N>: done <sha>` appended to the plan (resume check unchanged), proposal/plan files, commits.
One `terminal read --screen` per brief collects the final report line; it is a completion signal, never the verdict.
Continuing work = a new brief via `terminal send`.
The coordinator verifies by running tests inside the task's worktree; exit codes are the truth (verifier-only holds).

The agent updates its card comment at checkpoints (implementing, done, blocker) for the human; the coordinator monitors mechanically via `tui-idle` and `worktree ps`.

### 3. Curate mechanical stages (map tickets 2, 3)

The LLM stages run via `agent launch` in the main checkout, writing directly to the bank's `.cache/curate/<run>/` (the writer also writes `knowledge/` notes) - normal curate behaviour, no `--out` flag needed: `curate-extractor` (one per batch), `curate-writer` and `curate-drafter` (ticket 03 lists prep, extract and draft; the writer is added here as a named stage) (`agent-skills/curate/SKILL.md` steps 2 and 6).
This keeps the user-approved ruling of ticket 03, with one correction: prep stays in the main session.
Prep is a command, not an agent call, and it takes the coordinator's own session id for `--skip-session` (`agent-skills/curate/SKILL.md:28`); run from an Orca agent it would skip the wrong session.
Validate, grep, inputs, verify, apply and every user-facing step also stay in the main session.

Orca replaces the subagent mechanics as follows: completion is detected with `terminal wait --for tui-idle` instead of a task notification; a failed batch or a failed verify gets its error lines through `terminal send` to the same agent, once, as `SendMessage` does today.
The 10-at-once cap per wave applies to Orca agents the same way.

**Known risk - session records.**
Ticket 06 (item 3) reports each Orca session produces its own transcript and log.
If those land in the bank as logs or stubs, the Orca sessions of one curate run (one per batch, plus the writer and the drafter) become input to the next `/curate`, because `curate prep --skip-session` skips exactly one session id (`bin/feature/curate/prep.mjs:38-56`).
The implement and plan agents of decision 1 would leave records too; those describe real work and are legitimate curate input, while a curate run's own agents are noise.
Whether the records land in the bank is unchecked.
The smoke in "Changes to ship" checks it; if curate-agent records land and cannot be excluded, curate dispatch reverts to subagents (see "What would change this").

### 4. Agent CLI, models and Lumen setup

Dispatch agents run **opencode** (user order 2026-11-06): `--agent opencode`, models and prefixes per the model table in `agent-skills/orchestrate/SKILL.md`, passed via `--model` at launch (this corrects ticket 04, whose "M = sonnet pool" differs from the table: M is the same pool as S).
Curate stages have no row in that table; their role files carry Claude aliases that an opencode launch cannot use.
Map them by band: `curate-extractor` and `curate-writer` (`model: haiku`) take S, `curate-drafter` (`model: sonnet`) takes M.
A launched session also loses the role files' tool restrictions (`disallowedTools`), so the brief states the write boundary per stage, taken from that stage's `out=` and staging paths (extractor: its batch file; writer: knowledge notes plus its manifest; drafter: staged rules, skills and `drafts.json`).

A fresh Orca session lacks the Lumen work context, which blocks every Lumen-backed ref in that table until set (picker, one ticket ID, then resend the prompt; ticket 06, item 2).
A probe on 2026-11-06 (one throwaway worktree, `glm-5p3-flash` answered in 3.1s) showed the skill can set it without a person: the plugin reads `<worktree>/.lumen/contexts.json`, so the skill writes a `default` entry into each dispatched worktree.
The entry keeps `source_tool: pi` (the plugin deletes a `default` owned by `opencode2`) and sets `branch_at_confirmation` to the worktree's branch (the plugin rejects a context whose branch differs when the branch name matches a Jira key pattern, a trailing `-<digits>`).
The ticket is the project's `default`; the probe did not check the gateway's spend log for it.
The exact steps live in the skill (`skills/global/orca-dispatch/SKILL.md`, "Before launch"), not here.
Dispatch is unattended.

Orca places worktrees it creates outside `.worktrees/` (probe: `<repo>/orca-probe-lumen-1106`, untracked in the main checkout).
The skill therefore creates parallel-task worktrees with `git worktree add` under `.worktrees/` and passes them to `agent launch --worktree path:`; `worktree create` is not used.

### 5. Where the Orca dispatch lives

A personal learned skill in the bank at global scope, `skills/global/orca-dispatch/SKILL.md`: orchestrate and curate run in any project, and a project-scope skill is listed only for its own project (`docs/map.md`, `bank:skills/`).
Its description (at most 250 characters, `SKILL_DESC_MAX`) names the moments it applies: orchestrate implement and fix calls, plan and proposal writing, curate's LLM stages.
It holds the Orca commands, the brief template with the final-report-line requirement, the Lumen setup step, and the verify-in-the-task's-worktree rule.
The brief template also carries the `bank context agent <role>` output that curate steps 2 and 6 paste into each stage prompt, and tells the agent to read its role file first (`${BANK_FRAMEWORK:-$HOME/.config/luna-bank/framework}/agents/implementer.md`, `.../agent-skills/curate/agents/curate-*.md` or the `writing-plans` skill), because subagent types carry those fixed rules and an `agent launch` session does not.
The skill triggers automatically on its description (user decision 2026-11-06); when the user says to use subagents for a run, the skill is skipped for that run.
Override mechanism: when it loads, its text states that for those moments the dispatch it describes replaces the subagent call the framework skill names; the framework skills stay valid as the default when it is absent.
`agent-skills/orchestrate/SKILL.md` and `agent-skills/curate/` stay unchanged.

This departs from ticket 05's earlier list of changes (edit orchestrate SKILL.md steps 3-4 and curate guidance), because those edits would put Orca into framework skills.

## Evidence

- **Implementer spike**: a real red-green task via Orca (`--agent claude`) completed clean in 1m32s; a one-shot self-contained brief sufficed; the mandated report line made the screen read reliable.
- **Context-parity spike**: subagent and Orca session load an identical full inject (~15 blocks; the Orca session measured 28.7k tokens at session start).
  Independence from Orca is conversation-history isolation, not information isolation.
  Real differences: return path (tool result vs screen), the Lumen setup step, and a separate session record per Orca agent.
- **Curate spike**: prep writes a fixed bank run dir (`bin/feature/curate/prep.mjs:90`), irrelevant in production (agents may write the run dir), relevant only to throwaway isolation.
- **Not yet proven**:
  - `agent launch` in the item worktree for sequential implement tasks, and a parallel worktree branched from the item branch's HEAD (the spike used a plain `worktree create`), and a launched agent following its role file from the brief.
  - Report-line reliability on the opencode TUI (the spike ran `--agent claude`).
  - Plan writing, proposal writing and `terminal send` fix continuation: no live run.
  - Card-comment checkpoints and `worktree ps` monitoring: no spike exercised them.
  - A curate stage run as an Orca agent, and whether its session record lands in the bank.

## Rejected

- **Orchestration mailbox for result return**: artifact plus one screen read covers a single-coordinator loop; a mailbox adds state and the deepest Orca coupling without a coordination need.
- **Report file at a fixed path**: adds an untracked file and a second contract; git already holds the truth.
- **`--out` flag for curate prep**: unnecessary once production agents may write the bank run dir; revisit only if throwaway isolation becomes a recurring need.
- **Edit the framework orchestrate and curate skills to dispatch via Orca**: puts Orca into framework skills; the personal skill carries it instead.
- **All calls, including review, to Orca**: review reports are judgment text the coordinator needs whole, and triage needs its context.

## What would change this

- **Curate-agent session records land in the bank and cannot be excluded from the next curate**: curate dispatch reverts to in-session subagents.
- **The Lumen gateway rejects or misattributes requests from the written `default` entry**: Orca dispatch needs a person to pick the ticket; if that blocks the use, fall back to subagents.
- **The final screen line is truncated or scrolls away in the opencode TUI**: switch result collection to a report file in the worktree.
- **Review calls regularly exceed ~10 minutes**: move review dispatch to Orca for card observability.

## Changes to ship (if approved)

1. New bank learned skill `skills/global/orca-dispatch/SKILL.md` per decision 5, written through the bank's skill-write flow.
2. After the skill is written and linked by `skills-sync`, before its first real use: one live smoke of the full cycle on a real backlog item - proposal write, plan write, a sequential implement, a parallel implement in its own worktree, a fix via `terminal send`, verify in the task's worktree, then one curate extract batch as an Orca agent with a check of `work/<project>/log/` for its session record - probing at least two turns of the dispatched session.
   The Lumen probe is done (decision 4); the smoke's launches use the skill's write step, and the check is that each runs without the picker.
   Start the smoke without naming the skill, and check that it loads and the Orca dispatch triggers on its own.
   A failed implement or plan path removes the skill again; a failed curate step drops only curate dispatch (see "What would change this"). The framework skills are untouched either way.
3. No change to `agent-skills/orchestrate/` or `agent-skills/curate/`.
