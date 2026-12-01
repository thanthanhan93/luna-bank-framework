# Session audit criteria (for evaluating automated task sessions)

Status: agreed direction, thresholds from the Oct 30-31 overnight audit
(`~/bank/docs/luna-bank-framework/reports/2026-10-31-overnight-session-audit.md`), to be
recalibrated as audits accumulate. Backlog:
`work/luna-bank-framework/backlog/discuss-session-audit-findings-orchestrate-cost-patterns-fla.md`.

Each criterion must have a measurable signal with a witness (transcript
evidence or a telemetry event, fix candidate #8 in the findings note). An
audit pass flags a session per criterion; flags are facts, not verdicts.

## Outcome criteria (what the run delivered)

1. **Effectiveness / spec adherence** - code follows the agreed skeleton; the
   plan's task list, Files lists and design rules are not drifted from.
   Signals: files touched outside the brief's Files list; design-rule
   violations (layering, one-owner) introduced; rework after merge.
2. **Rework ratio** - how much code was written and rewritten before it stuck.
   Signals: implementer spawns / plan task count (baseline: 1.0; overnight
   worst: 66 spawns for 14 tasks = 4.7x); same file edited in N+1 distinct
   fix rounds; tasks added or dropped mid-run.
3. **Review convergence** - findings shrink round over round; reviewer is
   consistent. Signals: findings count per round (should be monotone
   decreasing); repeat finding (same finding text in 2+ rounds); verdict
   flips (APPROVE -> CHANGES -> APPROVE); round cost vs finding size (a
   nit-only round costing a full critic run is a flag).
4. **Cost per unit of outcome** - spend per PR / per task / per phase.
   Signals: tokens per phase (plan / implement / review / fix); duplicate
   calls (same tool+args twice); full-suite runs; agent count by role vs
   plan size (overnight baseline: critic avg 1.61M/run, implementer 1.05M).

### Phase outcome layer (per orchestrate phase, feeds C1-C4)

Each orchestrate phase has its own outcome definition and witness; the
session-level criteria above are the composition. The severity x round
matrix decides which phase a finding belongs to:

- **Plan outcome** - the plan survives implementation without redesign.
  Signals: plan defects found downstream (Files-list misses, stale
  templates, vacuous test regexes, wrong premises); a HIGH finding
  (module-level rework) in review round >= 2 is a plan defect - the plan
  missed a design constraint. HIGH findings belong in round 1 or the plan
  phase pays.
- **Implement outcome (first-pass yield)** - tasks done right the first
  time. Signals: % tasks accepted without a fix round; new failures
  introduced by the implementer (witness: suite went red on a file outside
  the task's list).
- **Review outcome (critic quality)** - the verdict predicts
  merge-cleanliness. Signals: LOW/NIT findings in late rounds are reviewer
  false alarms that stall the loop; repeat findings across rounds are
  reviewer inconsistency; APPROVE without verification runs is unwitnessed.
- **Fix outcome** - a fix round lands without new findings or new
  failures. Signals: fix -> new finding chains; the same file re-fixed in
  2+ rounds; flake fixes that only patch one instance of a pattern.
- **Debate/design outcome** - the proposal reaches merge without redesign.
  Signals: redesign rounds after implementation started; approval status
  overstated beyond the user's actual decision.

Composition: C2 = implement + fix outcomes summed; C3 = the severity x
round trajectory; C4 = tokens per phase against these quality flags; C1 =
plan + implement spec adherence.

## Process criteria (how the run behaved)

5. **End-state** - the session stops closed, not mid-flight. Signals:
   background agents pending at end; review round without verdict; resume
   point exists (stub or log tail) when the session died on work.
6. **Verification honesty** - every "done" claim has a witness. Signals:
   implemented/done claims without a following test run, live smoke or
   command output; discarded evidence (smoke agent stopped before its report
   was read); log state diverging from transcript state (log says "awaiting
   approval", transcript shows round 4 running).
7. **Knowledge capture** - the run leaves the bank richer, per protocol.
   Signals: log exists and is fresh at end (not stale by hours); Lessons
   listed for every user correction and self-discovered root cause; bank
   notes touched when code/docs they describe changed.
8. **Escalation discipline** - decisions that belong to the user are not
   self-approved in unattended mode. Signals: scope/design changes made
   without a decision record; merges or transitions done without explicit
   gating; in attended mode, interruptions the user had to make (an interrupt
   is a missed escalation).

9. **Nesting discipline** - subagents of subagents obey the same rules as
   depth-1 agents. Signals: agent type x spawnDepth (critics at depth >= 2
   are a flag unless the brief justifies it); brief drift (the depth-2 brief
   diverges from the plan intent that spawned it - the telephone effect);
   result routing (the depth-1 parent references the child's result);
   lifecycle propagation (no depth-2 agents left unfinished after their
   parent ended cleanly); model inheritance (`model: null` at depth >= 1
   inherits the ancestor model silently). Mechanical requirement: cost and
   rework numbers are always bucketed by spawnDepth - meta.json records
   depth and (at least in some sessions) `parentAgentId`, but parent linkage
   is not uniform, so telemetry (fix #8) must record it always.
   Overnight evidence: 34 depth-2 agents across 7 sessions, including 24
   depth-2 critics in d84f29 and one `model: null` critic in bd67f8.

## Audit pass order

Cheapest first: (C4) cost counts from meta.json/usage -> (C2)(C3) round
trajectories from agent descriptions, briefs and critic verdicts, attributed
to phases via the severity x round matrix -> (C1)(C6)(C7)(C8) semantic checks
on claims, logs and decision points -> (C5) end-state from the session tail.
Flag with criterion number + witness (session id, tool call, file:line); no
flag without evidence.
