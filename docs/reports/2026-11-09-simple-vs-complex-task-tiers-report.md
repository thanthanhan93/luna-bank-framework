# Simple vs complex task tiers in auto-mode and orchestrate

Goal (user): "auto-mode vẫn gọi orchestrate với cả task đơn giản; orchestrate vẫn gọi L model để plan; task đơn giản thì ko cần review plan; session cost đội lên"; "define task nào đơn giản task nào phức tạp và flow cho task đơn giản và task phức tạp"; wants the best solution, not the smallest change.

## Facts

- `agent-skills/orchestration/auto-mode/SKILL.md:15` skips the orchestrate Entry gate, so every goal enters orchestrate, including settled edits (gate 4).
- A task can pay for proposal M + proposal reviewer L (auto-mode Idea phase step 4) + planner M + plan reviewer L (orchestrate step 2) before any code.
- Cost tracks main-thread Opus turns, about $0.06-0.07 per turn, 52-82% of session cost; critic agents $0.4-1.4 per session (`docs/reports/2026-10-22-session-cost-analysis.md:9-10`, :54). Report is from Oct 22; not re-measured.
- Plan review caught real `[high]` defects on large plans: PR #343 (65 files) 6 high incl. a non-working runner command (`log/2026-11-08-0923-background-curate-cli-neutral.md:8-13`); audit `docs/2026-10-31-overnight-session-audit.md:255-258,292`.
- Task-size cap already defined: one behaviour + test, at most 2 non-test files (`orchestrate/SKILL.md:38`); "plan declined" path already exists (`orchestrate/SKILL.md:39`).
- Not established: role cost split of recent sessions (researcher found no matching sessions, `tools/session-analysis/session-analysis.mjs` prices from the router DB); plan-review outcomes on small plans (7 plans with 2-3 task headings, all UNKNOWN).

## Thinker results

Both thinkers (M and L) rank the same approach first: judgment tier with checkable conditions plus escalation.
M: simple = one defined behaviour, at most 2 non-test files, no contract/data/security/design change, no dependency between calls; unverifiable condition means complex.
L: simple = no open design choice, every brief writable now from opened `file:line` (at most 5 tool calls), at most 3 implementer calls or one docs/skill topic, no shared contract (`docs/spec/`, `protocol/`, ADR, CLI argument shape, multi-CLI adapters/hooks). L adds escalation: design blocker, fix needs a file outside the brief, or a second fix call. L: definition lives in orchestrate step 2; auto-mode cites it.
Rejected by both: script-only size scoring (file count unknown before planning; kept as a post-hoc step 4 check), dropping plan review for all tasks (loses the large-plan defects above). L: cutting main turns is a separate problem.
Disagreement: M caps at 2 non-test files, L at 3 implementer calls. Taken: L's four conditions, which include M's 2-file cap per call through the existing task-size cap.
Research that could flip ("no plan review for simple") returned all UNKNOWN: does not flip.

## Decision

Winner: two tiers decided by the main session at orchestrate step 2.
- **Simple** (all four hold): no open design choice; every brief writable now from opened `file:line` in at most 5 tool calls; at most 3 implementer calls under the task-size cap, or one docs/skill topic; no shared contract.
- **Complex**: any condition fails or cannot be verified.
- **Simple flow**: no proposal, no planner, no plan review; main writes briefs (`implementer-brief`), implementer S (M if uncertain), step 4 verify, diff review (`code-review` for code, one M `reviewer` for docs/skills), one fix round, PR.
- **Escalation** simple to complex: implementer reports a design blocker, a fix needs a file outside the brief, or a second fix call; plan from what was learned, keep commits.
- **Complex flow**: as today.
- **Auto-mode**: stops skipping the gate; it cites orchestrate's definition and runs Idea phase step 4 proposal and its L review only for complex.
Rejected: script-only classifier (scores a guess); no plan review for any task (large plans show real `[high]` defects); main-turn cuts only (different problem, separate item).
Open: re-measure role cost split and small-plan review outcomes after the change.
