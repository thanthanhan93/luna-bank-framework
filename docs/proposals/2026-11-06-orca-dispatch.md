# Proposal: Orca dispatch for orchestrate and curate

Date: 2026-11-06 · Status: draft for approval · Map: `docs/wayfinder/orca-ops-dispatch/map.md`

## Intent

Orchestrate and curate currently dispatch all work as subagents inside the coordinator's session. Orca offers agent sessions that are independent (own context window, own terminal) and observable (worktree cards, comments, `tui-idle` waits). This proposal decides which dispatch moves to Orca agents, judged only by observability and session isolation - no hard cost metrics.

Orca is a personal tool: framework code never depends on the Orca CLI; orchestrate keeps the `.worktrees/` convention for its own integration worktree.

## Goals and non-goals

- **Goals**: work visible on Orca cards while it runs; each dispatched agent gets a fresh context window.
- **Non-goals**: cost-per-task measurement; review flow with PR-linked worktrees; episodic recall via Orca session search; scheduled automations; absorbing the parked `background-curate` backlog item.

## Decisions

### 1. Dispatch boundary (map ticket 3)

**Move to Orca agents**: implement and parallel-task calls (own Orca worktree per task; fix calls continue in the same Orca worktree via `terminal send`, keeping the commit chain); proposal writing; plan writing (launched via `agent launch` inside the item worktree, so the plan lands on the item branch without a copy step).

**Keep as in-session subagents**: S-tier fact gathering, plan review (findings feed one revise call), code/doc review (triage needs coordinator context), verify (verifier-only). **HITL steps stay in the main session.**

Two independent thinkers (`glm-5p3`, `claude-sonnet-5-5`) converged on this split.

### 2. Briefs and the return path (map ticket 4)

One-shot brief at launch (`worktree create --prompt` for implement, `agent launch` for plan/proposal): short prompt pointing at files already on disk (item, proposal, rulings, plan task) plus a **mandated machine-readable final report line** (red evidence, test pass/fail, sha or path). No prose retelling of settled context.

Results return as **artifacts**: `Task <N>: done <sha>` appended to the plan (resume check unchanged), proposal/plan files, commits - plus exactly one `terminal read --screen` per agent to collect the final report line. Continuing work = a new brief via `terminal send`. The coordinator verifies for real by running tests inside the Orca worktree; exit codes are the truth (verifier-only holds).

The agent updates its card comment at checkpoints (implementing, done, blocker) for the human; the coordinator monitors mechanically via `tui-idle` and `worktree ps`.

### 3. Curate mechanical stages (map tickets 2, 3)

prep, extract (per batch) and draft run via `agent launch` in the main checkout, writing directly to the bank's `.cache/curate/<run>/` - normal curate behaviour, no `--out` flag needed. Apply and every user-facing step stay in the main session.

### 4. Agent CLI and models

Dispatch agents run **opencode** (user order 2026-11-06): `--agent opencode`, models per the orchestrate bands - S `glm-5p3-flash`, M sonnet pool (e.g. `claude-sonnet-5-5`), L `glm-5p3` - passed via `--model` at launch.

## Evidence

- **Implementer spike**: a real red-green task via Orca completed clean in 1m32s ($0.20, 45.9k tokens); one-shot self-contained brief sufficed; the mandated report line made the screen read reliable.
- **Curate spike**: exposed that prep writes a fixed bank run dir (`bin/feature/curate/prep.mjs:90`) - irrelevant in production ops (agents may write the run dir), relevant only to throwaway isolation.
- **Context-parity spike**: subagent and Orca session load an identical full inject (~15 blocks, 28.7k tokens at session start). Independence from Orca is conversation-history isolation, not information isolation. Real differences: return path (tool result vs screen), and fresh Orca sessions lack the Lumen work context - Lumen-backed models are blocked until it is set (picker, one ticket ID, then resend the prompt).

## Rejected

- **Orchestration mailbox for result return**: artifact plus one screen read already covers a single-coordinator loop; a mailbox adds state without a coordination need.
- **`--out` flag for curate prep**: unnecessary once production agents may write the bank run dir; revisit only if throwaway isolation becomes a recurring need.

## What would change this

- Review calls regularly exceed ~10 minutes → move review dispatch to Orca for card observability.
- Lumen work-context automation for new sessions lands → the manual setup step in decision 4 disappears.

## Changes to ship (if approved)

1. `agent-skills/orchestrate/SKILL.md` step 3: implement/fix dispatch via Orca (brief template gains the final-report-line requirement); step 4 verify runs in the Orca worktree; steps 1, 2, 5-7 unchanged.
2. `agent-skills/curate/`: mechanical-stage dispatch guidance per decision 3; apply flow unchanged.
