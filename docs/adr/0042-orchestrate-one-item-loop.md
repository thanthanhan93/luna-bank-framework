# 0042: Orchestrate: one item per run, tiered planning, auto as a mode

- **Status:** accepted; superseded by pstack `poteto-mode`, `pstack/bank.md`, `pstack/orca.md`, `pstack/models.md` and `docs/adr/0045-orchestrator-picks-per-unit-effort.md` (the orchestrate skill family was archived in commit 9fc571ed; behaviour: `docs/spec/orchestrate/README.md`).
  Merged proposals: `docs/proposals/2026-10-24-orchestrate-briefs.md`, `docs/proposals/2026-10-25-orchestrate-one-item.md`, `docs/proposals/2026-11-01-orchestrate-audit-fixes-options.md`, `docs/proposals/2026-11-06-orca-dispatch.md`, `docs/proposals/2026-11-07-level-1-plan-definition.md`, `docs/proposals/2026-11-05-subagent-management.md`, `docs/proposals/2026-11-06-judgment-based-agent-roles.md`, `docs/proposals/2026-11-10-agent-isolation-hook.md`, `docs/proposals/2026-11-07-group-framework-skills.md`, `docs/proposals/2026-11-08-pstack-gap-import.md` (merged = accepted, ADR 0039 "Proposal status").
  Settled by the owner on 2026-11-14 (`docs/spec/orchestrate/README.md:103,317`): `docs/proposals/2026-11-09-task-tiers-in-orchestrate.md`, `docs/proposals/2026-11-08-auto-mode-override-block.md`.
  Bank decision record: `~/bank/docs/luna-bank-framework/reports/2026-11-12-merge-orchestrate-auto-report.md` (auto as an arg).
- **Date:** 2026-11-14
- **Behaviour:** `docs/spec/orchestrate/README.md` owns steps, caps, models and failure paths; this ADR holds only why.

## Context
- Implementer errors came from briefs, not models: self-contradicting briefs, no related findings, no edge cases, an earlier report ignored (`docs/proposals/2026-10-24-orchestrate-briefs.md:7-12`).
- One run took 3 items; shared files on one branch, parallel calls in one worktree reading half-done files, and batch verify let a commit carry 2 failing tests (`docs/proposals/2026-10-25-orchestrate-one-item.md:8-13`).
- Every goal paid for proposal, proposal review, planner and plan review before code, while plan review on large plans caught real `[high]` defects (`docs/proposals/2026-11-09-task-tiers-in-orchestrate.md:10-13`).
- In 27 unattended runs about 20 turns ended on a question, because about 11 loaded texts tell the agent to ask or wait (`docs/proposals/2026-11-08-auto-mode-override-block.md:10-12`).
- This ADR covers one item only; the multi-task coordinator spec was removed by the owner on 2026-11-23.

## Decisions
- **One item, one worktree, one PR:** a run handles one backlog item; its worktree is the PR branch and the place tasks merge (`docs/proposals/2026-10-25-orchestrate-one-item.md:21-23`).
  - Rejected: multi-item runs: a draft grew inconsistent with the rules and the user agreed to drop it (`docs/proposals/2026-10-25-orchestrate-one-item.md:33`); revisit if users often need several items (`:37`).
  - Rejected: a separate `<item>-integration` branch (`docs/proposals/2026-10-25-orchestrate-one-item.md:22`): rationale not recorded.
- **Sequential calls share a worktree, parallel tasks get their own:** calls within a task run in dependency order in one worktree; disjoint independent tasks run in parallel worktrees merged back into the item worktree (`docs/proposals/2026-10-24-orchestrate-briefs.md:17`, `docs/proposals/2026-10-25-orchestrate-one-item.md:23,27`).
  - Rejected: parallel calls in one worktree: agents read each other's half-done files (`docs/proposals/2026-10-25-orchestrate-one-item.md:34`).
- **Verify after every call, before the next:** each implement or fix call, or each merged parallel batch, is checked before the next (`docs/proposals/2026-10-25-orchestrate-one-item.md:24`).
  - Rejected options: rationale not recorded beyond the failing-commit evidence (`docs/proposals/2026-10-25-orchestrate-one-item.md:12`).
- **The brief carries decisions verbatim and points to sources by line range; one skill owns its content:** a report's deviation touching a later call is pasted into that brief; an implementer stops only on a concrete blocker named with `file:line` (`docs/proposals/2026-10-24-orchestrate-briefs.md:15-16,19`, `docs/proposals/2026-10-25-orchestrate-one-item.md:25`, `docs/proposals/2026-11-07-group-framework-skills.md:35`).
  - Rejected: the pre-edit block (list consumers and edge cases, stop before editing): a haiku stopped to ask whether to continue (`docs/proposals/2026-10-25-orchestrate-one-item.md:17,25`).
  - Rejected: brief content split over several skills: one topic spread over several files: "The orchestration flow spreads one topic over several files" (`docs/proposals/2026-11-07-group-framework-skills.md:10`).
- **Main triages review findings:** blocking findings get a fix call, the rest go to the PR body or backlog (`docs/proposals/2026-10-24-orchestrate-briefs.md:18`).
  - Rejected for now: a severity-threshold stop: low value at current scope; step 5 already blocks on a reviewer `[high]`, a `code-review` hard Standards violation or any Spec finding, and caps rounds (`prompts/archive/agent-skills/orchestration/orchestrate/SKILL.md:156`; `docs/proposals/2026-11-01-orchestrate-audit-fixes-options.md:40`).
- **Claims are quoted from real output:** the PR body and final report quote each pass/fail or count as command and result; the reviewer names the test command (`docs/proposals/2026-11-01-orchestrate-audit-fixes-options.md:33-35`).
  - Rejected for now, each with its reason at `docs/proposals/2026-11-01-orchestrate-audit-fixes-options.md:38-44`: stacked-PR sync direction, worktree path rule, general-purpose agent cap, push allowlist (seen once; the allowlist also widens security surface), PreCompact and log fixes (class not seen), telemetry (a direction, not decided), docs-fix merge (class already improved).
- **Two tiers decided by the main session:** a simple item skips proposal, planner and plan review and escalates to complex on stated signals; a complex item keeps the full planning path (`docs/proposals/2026-11-09-task-tiers-in-orchestrate.md:16-28`).
  - Rejected: a script-only classifier: it scores a guess (decision record `~/bank/docs/luna-bank-framework/reports/2026-11-09-simple-vs-complex-task-tiers-report.md:32`; file count is unknown before planning, `:19`).
  - Rejected: no plan review for any task: large plans show real `[high]` defects (`~/bank/docs/luna-bank-framework/reports/2026-11-09-simple-vs-complex-task-tiers-report.md:32`).
  - Rejected: main-turn cuts only: a different problem, separate item (same line).
- **A large plan is a level-1 plan of slices, each planned and reviewed on its own:** the definition lives in `writing-plans` "Large plans" and orchestrate follows `prompts/archive/agent-skills/orchestration/orchestrate/references/planning.md` (`docs/proposals/2026-11-07-level-1-plan-definition.md:6,34-40`).
  - Rejected options and reasons: `docs/proposals/2026-11-07-level-1-plan-definition.md:60-70` (among them a dedicated level-1 reviewer agent: fixing the review brief is enough, `:69`).
- **A settled edit skips item, planner and plan review:** when the conversation has already fixed what to change and where, the run edits directly and opens the PR; the entry gate refuses everything else (`prompts/archive/agent-skills/orchestration/orchestrate/SKILL.md:20-30`; `docs/proposals/2026-11-09-task-tiers-in-orchestrate.md:30`; `docs/proposals/2026-11-07-work-layer-rework.md:72`).
  - Rejected options: rationale not recorded.
- **Auto mode runs an idea phase for an answer or an undecided change, and picks the option by two thinkers:** a goal with no checkable finish line goes through the idea phase and skips the gate; Option choice replaces the user's decision (`prompts/archive/agent-skills/orchestration/orchestrate/references/auto.md:7-12`; `docs/spec/orchestrate/README.md` Terms "Option choice"; `docs/proposals/2026-11-09-task-tiers-in-orchestrate.md:30`).
  - Rejected options: rationale not recorded.
- **A plan found by `Plan:` and not written in this run gets one reviewer before split, unless the item's notes say who reviewed it** (owner, `docs/spec/orchestrate/README.md:99`; `prompts/archive/agent-skills/orchestration/orchestrate/SKILL.md:74`).
  - Rejected options: rationale not recorded.
- **Review verdicts are re-checked against the pushed head:** the check lives in orchestrate, not in a bank skill; the step 6 `git patch-id --stable` check (owner, `docs/spec/orchestrate/README.md:229,241`; `prompts/archive/agent-skills/orchestration/orchestrate/SKILL.md:163`).
  - Rejected: placing the check in the bank skill `ready-to-merge-claim` (`docs/proposals/2026-11-08-pstack-gap-import.md:90`): rationale not recorded.
- **A missing or truncated subagent report is a gap, never a pass:** it is routed or reported, not counted as done (owner, `docs/spec/orchestrate/README.md:221`; `prompts/archive/agent-skills/orchestration/delegate-to-subagent/SKILL.md:29`).
  - Rejected options: rationale not recorded.
- **Judgment picks the agent role:** `reviewer` gives artifact verdicts, `thinker` picks approaches, and code still goes through `code-review` (`docs/proposals/2026-11-06-judgment-based-agent-roles.md:12-16,60`).
  - Rejected: one critic with review and thinker modes: outputs collide and an artifact-first reader anchors on its own solutions (`docs/proposals/2026-11-06-judgment-based-agent-roles.md:64`).
  - Rejected: separate plan-review and code-review agents: same judgment and verdict (`:65`).
- **Subagent limits are enforced by guards and agent files, not prompt numbers:** each agent file owns its report, a guard caps tool calls per subagent, and no subagent spawns another (`docs/proposals/2026-11-05-subagent-management.md:19-35`).
  - Rejected options and reasons: `docs/proposals/2026-11-05-subagent-management.md:71-76` (among them a budget number in the prompt: no measured gain, `:72`).
- **A hook strips `isolation` from spawns briefed into an item worktree** (`docs/proposals/2026-11-10-agent-isolation-hook.md:18-27`).
  - Rejected: strip always: removes throwaway-probe isolation (`:34`); instruction only: does not hold on models that fill optional fields (`:35-36`); an SDK or adapter fix: the miss is Claude Code tool-call shape (`:37`).
- **Orca dispatch lives in its own skill and replaces only implement, fix, plan and proposal calls; subagents stay the default** (`docs/proposals/2026-11-06-orca-dispatch.md:14-17`).
  - Rejected: editing orchestrate to dispatch via Orca: puts Orca commands into every user's default path (`docs/proposals/2026-11-06-orca-dispatch.md:152`).
  - Rejected: all calls including review to Orca: triage needs the review text whole in the coordinator's context (`:153`).
  - Other rejected return paths and reasons: `docs/proposals/2026-11-06-orca-dispatch.md:150-151,154`.
- **Auto is an arg of orchestrate, not a second skill:** one loop runs attended or unattended (merge report `:6,13`; `prompts/archive/agent-skills/orchestration/orchestrate/SKILL.md:15`).
  - Rejected: a permanent `/auto-mode` alias: keeps a second trigger surface (merge report `:20`); `$ARGUMENTS`: opencode lacks it for skills (`:21`); reverting to two skills over the lost frontmatter block: behavioural guards cover it (`:22`).
- **Auto mode overrides ask-and-wait text with one injected block, not per-text exceptions** (`docs/proposals/2026-11-08-auto-mode-override-block.md:16-20`).
  - Rejected: per-text exceptions: 11 open texts and every author must remember (decision record `~/bank/docs/luna-bank-framework/reports/2026-11-08-auto-mode-override-mechanism-report.md:95`); a prompt-submit reminder alone: it does not fire mid-run (`:96`); a Stop gate now: Claude-only, needs a classifier with false positives (`:97-98`).

## Superseded
- The pre-edit block of `docs/proposals/2026-10-24-orchestrate-briefs.md:15`: replaced by the one-line blocker rule (`docs/proposals/2026-10-25-orchestrate-one-item.md:5,25`).
- "Merged into the integration branch" (`docs/proposals/2026-10-24-orchestrate-briefs.md:17`): the item worktree is the integration (`docs/proposals/2026-10-25-orchestrate-one-item.md:22`).
- "Main commits, subagents never" (`docs/proposals/2026-10-25-orchestrate-one-item.md:24`): implementers commit their own call and main merges (`prompts/archive/agent-skills/orchestration/orchestrate/SKILL.md:142`, `prompts/agents/implementer.md:31`).
- Fixes 3 and 11 "rejected for now" (`docs/proposals/2026-11-01-orchestrate-audit-fixes-options.md:41`): the owner settled a reviewer for found plans (`docs/spec/orchestrate/README.md:99`).
- Auto mode entered by the words "auto mode" (merge report `:7,16`): only the typed arg enters it (`prompts/archive/agent-skills/orchestration/orchestrate/SKILL.md:3,15`).
- Override cadence in `docs/proposals/2026-11-08-auto-mode-override-block.md:16`: the owner kept the live guard's value (`docs/proposals/2026-11-08-auto-mode-override-block.md:41`).
