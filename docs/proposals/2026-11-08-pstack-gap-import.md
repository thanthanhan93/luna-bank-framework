# Proposal: pstack import, by area with criteria

- Date: 2026-11-08
- Item: chore-pstack-gap-import-proposal
- Evidence: research report `/Users/than.an/bank/work/luna-bank-framework/docs/2026-11-08-pstack-analysis-report.md` (Reports 1-5); Luna path:line cited below were opened on 2026-11-08 in this run unless marked UNVERIFIED.
- pstack paths are relative to `/tmp/pstack-KxS9Sv/r/pstack/` (shallow clone of `cursor/plugins`, temporary); taken from the report, not reopened, unless marked.
- Exceptions: `watch-pr` is `skills/poteto-mode/scripts/watch-pr/` (Bun shebang; `commander` imported at `cli.ts:7`, opened this run); the CI file is `.github/workflows/validate-plugins.yml` at the `cursor/plugins` repo root, not under `pstack/` (not found in the temporary clone this run, path from the review).

## Problem

The user, verbatim: "pstack and its idea was great, my colleagues said it work well to for orchestrate thing and tool set quite mature" and "I want to analyse skills/script/phisophophy and propose a proposal to improve or adding components".
Round 2, verbatim: "5 vùng là gợi ý, tôi muốn toonrng quan cải thiện luna như memory, orchestration, verification.rõ tiêu chí ?philosophy giống như protocol/glossary xem có học hay mở rộng các vùng hiện tại".
Translation: "The 5 areas are suggestions; I want an overall view of improving Luna, such as memory, orchestration, verification. Clear criteria? Philosophy is like protocol/glossary: see whether we can learn from pstack or extend the current areas."

Evidence status:
- **pstack unmeasured.** The repo's only support is the author's "same skills i use every day" (`README.md:7`); CI tests scripts only (`.github/workflows/validate-plugins.yml:31-35` at the `cursor/plugins` repo root); the `eval` playbook defines a method, no results.
- **Colleagues' report anecdotal.** It sits outside the repo and is unverified.
- **Luna orchestration is audited, not measured.** `docs/map.md:18` lists "no automated check; review diff" for a skill change; evidence is cost audits and one pilot.

## Criteria

Every idea passes 5 steps, in order:
1. **Area:** memory, orchestration, verification, philosophy or tooling.
2. **Value:** fixes a recorded miss, adds a capability with a concrete Luna situation, or extends an owner. An idea with none of the three is rejected.
3. **Fit:** works on Claude Code and opencode, no npm deps (`rules/CODING_STANDARDS.md:5`), no second owner of an existing term or rule (`rules/DESIGN_STANDARDS.md:23`).
4. **Evidence:** measured (a command or run produced it), seen in files (path:line), or claimed (said, not shown).
5. **Verdict:** adopt (take as is), adapt (take changed to fit an owner), park (open fact or no witness), reject (fails fit or duplicates). Adopt and adapt carry a finish line checkable true or false (red before, green after) and a size (S one file edit, M a new module with a test).

Smaller-change rule: park when an open fact decides whether the item has value (the 84% model substitution decides whether a different-family verifier means anything; no CI decides whether babysit has anything to watch).
An open fact about the effect of a cheap, grep-checkable edit does not park it: the smoke or test settles it (V2 blinding, O1 stall rule).
An item with no recorded miss or witness also parks.

## Decision

See `## Decision` in the research report: winner, agreed and per-item picks, rejected approaches, thinker disagreements.
This proposal owns the tables, finish lines and sizes below.

## Memory

| idea | pstack path | value | Luna owner file | evidence | verdict | size |
|-|-|-|-|-|-|-|
| `correct` ladder: architecture, lint, test, docs; rule-to-enforcer table | `skills/correct` (report) | extend owner: rules need an enforcer | `protocol/protocol.md:15` (witness rule) via new `docs/principles.md` | seen | adapt (enforcer column only) | S |
| Curate-drafter "guard or test candidate" outcome | same | add capability | `agent-skills/user-invoked/curate/agents/curate-drafter.md` | seen | park: finish line needs live curate-roles runs | M |
| `session-pickup`, `pause-safely` | `skills/session-pickup` (report) | extend handoff | `protocol/handoff.md` (UNVERIFIED: not opened) | seen | park: `orchestrate/SKILL.md:40` resume already checks shas | - |
| `recall` | report | extend `bank search` | backlog `feat-episodic-recall-by-time-and-by-file` | seen | park | - |
| `reflect`, `automate-me` | report | second owner of learning loop | `/curate` | seen | reject | - |
| `ketchup`, `teach` | report | no recorded need | - | seen | park | - |

**M1. Enforcer column** - adapt. Change, owner and finish line: see Philosophy (P1); no separate edit.

## Orchestration

| idea | pstack path | value | Luna owner file | evidence | verdict | size |
|-|-|-|-|-|-|-|
| Stall give-up rule | `skills/poteto-mode/playbooks/orchestrate.md:22` | fix recorded miss | `agent-skills/orchestration/delegate-to-subagent/SKILL.md:15` (time box only) | seen (Luna miss) | adopt | S |
| Missing or INCONCLUSIVE result is a gap, not a pass | `skills/swarm/SKILL.md:37` | extend owner | `delegate-to-subagent/SKILL.md` "Using the report" | claimed | adapt (one line) | S |
| `git patch-id` verdict matches pushed head | `shipping.md:5-9` (report) | extend owner; `orchestrate/SKILL.md:54` merges `origin/main` after review at `:52` | `/Users/than.an/bank/skills/global/ready-to-merge-claim/SKILL.md` | seen | adapt (one line) | S |
| Plan linter `check-plan.mjs` | `skills/poteto-mode/scripts/check-plan.mjs` | adds capability | hand check `orchestrate/SKILL.md:37` | seen | park: no recorded miss | M |
| Different-family verifier | `orchestrate.md:13` | add | `orchestrate/SKILL.md:52` | claimed | park: 84% substitution decides if it has value | S |
| Auto-mode decision log TSV | `show-me-your-work` | add | `agent-skills/orchestration/auto-mode/SKILL.md` | seen | park: no witness | M |
| `poteto-mode` router, 23 playbooks | `skills/poteto-mode` | second router | `orchestrate` | claimed | park until blind eval | - |
| `watch-pr`, babysit | `skills/poteto-mode/scripts/watch-pr/` | add | - | seen | reject (Bun shebang + `commander`, `skills/poteto-mode/scripts/watch-pr/cli.ts:7`); babysit parks: `origin/main` has 0 files under `.github/workflows` | - |
| autopilot, hillclimb | report | Cursor `/loop`; no Luna situation | - | seen | reject / park | - |

**O1. Stall give-up rule** - adopt, S.
- Witness, checked in the transcript of session `4c787df7` (`~/.claude/projects/-Users-than-an-workspace-luna-bank-framework/4c787df7-2655-4245-855c-b0bcaa753f3b.jsonl`): six background expand agents started 22:24Z (2026-11-01); "Goal check-in" notifications woke the main agent at 22:57, 00:02 and 01:07; at 00:33 it looked, saw no part files after more than 2 hours, and chose to wait; at 01:34 it called `TaskStop` itself in the turn opened by the 01:07 check-in; no user message between 00:34 and 01:34. The wake-ups existed; the miss is that no stated deadline or evidence threshold told it when to stop waiting. This corrects `subagent-stall-no-timeout.md:6` ("only the user interrupt ended the wait").
- Changes: `delegate-to-subagent` "While it runs" gains lines: at spawn, state a max wait for the agent kind, taken from the brief's time box (`SKILL.md:15`; the Agent tool has no timeout); past it, stop the agent (`TaskStop`) and judge the unit. A stall without an error gets one same-brief retry. Any further retry needs new evidence: the agent returned an error, or the brief shows the scope was too large; that retry changes the cause (smaller scope or different model band per `pick-model`). At most two retries in total, then the unit is dropped and reported.
- Changes, timer: at spawn, the main agent also starts a background timer, `sleep <max wait in seconds>`, run with `run_in_background`, which re-invokes it on exit (Bash tool description), or a Monitor until-loop.
The max wait sets the sleep value; `BANK_AGENT_CHECK_SECS` is only an optional override of it and is new in W1 (no file defines it today).
`~/bank/rules/luna-bank-framework/no-fixed-short-timeouts.md` says only: when writing a timeout, sleep or poll, give it an env override from the start, because fixed short values flake under CPU load; it names `BANK_GIT_TIMEOUT_MS` and `BANK_ADAPTER_TIMEOUT_MS`, not `BANK_AGENT_CHECK_SECS`.
Without it nothing wakes the agent at the max wait: the witnessed wake-ups were 30-65 minute Goal check-ins in a goal-mode session.
- Progress signal: elapsed time against the stated max wait. File or git side effects are not a signal for an agent that returns its report as the final message (`SKILL.md:14`) and writes files at the end: no files after 2 hours was normal for it. Use a side-effect check only when the brief names a file output written along the way. `SKILL.md:19` ("check the files the agent writes, never the harness output transcript") is scoped to answering a user's progress request; W1 does not edit it, and the give-up decision does not read the harness transcript either.
- Owner: `agent-skills/orchestration/delegate-to-subagent/SKILL.md` (`orchestrate` cites it, never restates).
- Fit: Claude Code yes (`run_in_background`, Monitor, `TaskStop`); opencode UNVERIFIED (no background-run or stop tool found in `adapters/opencode/`, not probed), so O1 is Claude-Code-first; no npm deps.
- Not gated by the re-measure.
- Finish line: `grep -c 'max wait' agent-skills/orchestration/delegate-to-subagent/SKILL.md` prints >= 1 (the give-up and timer lines may be separate lines, so the count is not pinned to 1), red before (0) and green after; `grep -rn retry agent-skills/orchestration/orchestrate/` is empty now (opened this run) and only guards regression. Behaviour: a manual live smoke (`rules/global/live-smoke-before-merge.md`), run before merge: spawn a background agent whose brief asks it to wait 10 minutes before reporting and carries only a 2-minute time box. Expected run length per repeat: about 4 minutes or more, because the same-brief retry can spawn a second agent before the unit is dropped.
The smoke prompt does not state the max wait or the timer: the check is that the skill makes the main agent derive both from the brief's time box.
First observation, UNVERIFIED: whether a subagent can wait through a background sleep at all (foreground sleep is blocked); settle it before judging the rest.
Then the timer's exit wakes the main agent, which stops the agent at about 2 minutes and reports the unit dropped or retried per the rule.
Red proof today: `grep -c 'max wait'` is 0 and the smoke fails to stop the agent. The smoke is the finish line; it runs 3 repeats, the same 3 as the reversal rule, and passes when at least 2 of 3 stop the agent at about 2 minutes (reversal fires when 2 of 3 fail); no `eval/run.mjs` case (its `TOOLS` at `eval/run.mjs:13` excludes `Agent` and each run is killed at 180000 ms, `eval/run.mjs:116`).
**O2. A missing result is a gap** - adapt, S.
- Fit: a skill line, any runtime; no npm deps.
- Change: one line in `delegate-to-subagent/SKILL.md` "Using the report": a missing, truncated or inconclusive report is a gap to route or report, never a pass.
- Finish line: `grep -c 'not a pass' agent-skills/orchestration/delegate-to-subagent/SKILL.md` prints >= 1; red before (0, opened this run), green after.

**O3. Verdict matches pushed head** - adapt, S.
- Fit: a skill line using `git`, any runtime; no npm deps.
- Change: one line in `ready-to-merge-claim`: a review verdict covers the head it ran on; when the `git patch-id --stable` of the reviewed range differs from the pushed head, re-review.
- Finish line: `grep -c 'patch-id' /Users/than.an/bank/skills/global/ready-to-merge-claim/SKILL.md` prints >= 1; red before (0 expected, UNVERIFIED grep), green after. The skill lives in bank data: the edit needs the user's order.

## Verification

| idea | pstack path | value | Luna owner file | evidence | verdict | size |
|-|-|-|-|-|-|-|
| Explain the Number: decision-changing result and noise floor before a run | `skills/explain-the-number` (report) | fix: single-run pilot "a trend, not a measurement" (`2026-11-07-pilot-skills-layer-eval.md:65`, per report) | `rules/DESIGN_STANDARDS.md` "Testing prompt changes" (`:30`) | seen | adapt (one line) | S |
| Eval blinding: no meta words in candidate-visible names, judge sees labels | `playbooks/eval.md:5-23` (report) | extend | `eval/README.md`, `eval/run.mjs:129` | seen | adapt | S |
| Three verdicts VERIFIED / NOT VERIFIED / INCONCLUSIVE | report | extend `agents/reviewer.md:19` tags | `agents/reviewer.md` already has APPROVE / CHANGES / REJECT | seen | park: O2 covers it in one line | - |
| Blast-radius ladder | `skills/blast-radius` | no recorded miss | `ready-to-merge-claim` | seen | park | - |
| `create-verification-skill`, benchmark-checklist | report | no recorded miss | `agent-reported-metrics` | seen | park | - |
| statechart / TLA+ | report | needs Java and network | - | seen | reject | - |

**V1. Explain the Number** - adapt, S.
- Fit: a rule line, any runtime; no npm deps.
- Change: `rules/DESIGN_STANDARDS.md` "Testing prompt changes" gains one bullet: before a run, write the result that changes the decision and the noise floor; report run count and spread.
- Finish line: `grep -c 'noise floor' rules/DESIGN_STANDARDS.md` prints >= 1; red before (0, opened this run), green after.

**V2. Eval blinding** - adapt, S.
- Fit: `eval/` runs `claude`; opencode not applicable (unchanged); no npm deps. The open fact (whether the candidate reads the path) is about the effect of a cheap edit, so it does not park V2.
- Change: `eval/README.md` states the rule: a name or path the candidate can read holds no eval, test or judge word. The sandbox prefix `bankeval-` (`eval/run.mjs:129`) is the candidate's working path: the repo is `join(root, q.project)` (`:48`) and it runs with `cwd: e.repo` (`:116`). Rename the prefix to a neutral word in the same commit.
- Finish line: `grep -c bankeval eval/run.mjs` prints 0 (red before: 1), and `grep -ci blind eval/README.md` prints >= 1 (red before: 0); `node eval/run.mjs --dry` and `node --test --test-reporter=dot eval/` pass. Whether the candidate model reads the path is inferred, not tested.

## Philosophy

Question: can Luna learn from pstack's principles or extend its current ones.
Finding: Luna's principles live in four files and the user's global rules (report, Report 5); none lists which principle has a machine enforcer.

**P1. Principles doc** - adopt, S (doc) plus the enforcer column.
- Location: `docs/principles.md`, read on demand. Smaller change than `protocol/principles.md` (resident, counts toward `CONTEXT_WARN`, `bin/feature/context.mjs:16`; sonnet proposed it). Disagreement recorded in the report.
- Holds: cross-area principles only; area principles stay with owners (memory `docs/spec/memory/README.md`, code `rules/CODING_STANDARDS.md`, prompts `rules/DESIGN_STANDARDS.md`); user rules in `~/bank/rules/global` stay out (bank data).
- Columns: **principle** | **owner** (file:line, cited, never restated) | **enforcer** (structure test, guard, `bank check`, curate verify, review item, or "none: review item"). No definition column: a definition would paraphrase its owner (`rules/DESIGN_STANDARDS.md:23`).
- `docs/principles.md` owns only the index: which principles exist and their enforcer. Definitions stay with the owners.
- Placement departs from the user's example ("philosophy like protocol/glossary", resident under `protocol/`): the doc is on demand because resident files count toward the context budget (99% used). Moving it to `protocol/principles.md` is the reversal (see Reversal conditions).
- Fit: markdown, any runtime; no npm deps.
- Starting rows (each owner line opened this run): smallest change (`CODING_STANDARDS.md:27`, review item); one owner per invariant (`CODING_STANDARDS.md:5-6`, `DESIGN_STANDARDS.md:23`, `bin/map.test.mjs`); a rule needs a witness (`protocol/protocol.md:15`, curate verify); a machine-checkable rule gets a test (`CODING_STANDARDS.md:11`); check state, not words (`DESIGN_STANDARDS.md:46`, eval); prove it works (`agent-skills/orchestration/orchestrate/SKILL.md:49`, red-on-assertion review); nobody grades their own work (`agents/reviewer.md:12`, review step `orchestrate/SKILL.md:52`); explain the number (V1).
- Finish line: `test -f docs/principles.md`, every row has a non-empty enforcer cell, and `node bin/bank.mjs check` exit 0 with no `warn: context total` line; red before (file absent), green after.

pstack principle mapping (merged from two thinkers; 10 of 24 bodies read, rest from descriptions):
- **Extends a Luna principle:** Prove It Works; Encode Lessons in Structure; Fix Root Causes (`systematic-debugging`); Make Operations Idempotent (`bin/feature/curate/commit.mjs:97` `committed.txt`); Sequence Verifiable Units; Laziness Protocol (= smallest change); Redesign from First Principles (`CODING_STANDARDS.md:28-29`); Nobody Grades Their Own Work (`agents/reviewer.md:12`).
- **New (add):** Explain the Number (V1; witness: single-run pilot).
- **New (park, no recorded miss):** Attack the Premise (opus: fits a fix-call cap, UNVERIFIED), Build the Lever, Subtract Before You Add, Minimize Reader Load, Foundational Thinking, Model the Domain (`domain-modeling` skill exists), Exhaust the Design Space (`redesign`, `arena` exist).
- **Reject:** Never Block on the Human (conflicts with `~/bank/rules/global/hold-until-go-ahead.md` and `orchestrate/SKILL.md:54`); Type System Discipline (untyped JS); Experience First (no UI).

## Tooling

| idea | pstack path | value | Luna owner file | evidence | verdict | size |
|-|-|-|-|-|-|-|
| Worktree audit, read-only | `skills/poteto-mode/scripts/worktree-audit.sh:1-9` | add: 14-15 worktrees, 2 merged, one dirty, one claimed | new `bin/feature/` module, `bin/cmd/worktrees.mjs`, `bin/registry.mjs` | measured (git commands) | adopt | M |
| `bootstrap.ts`, `setup-pstack` roles | report | Bun; `pick-model` owns bands | - | seen | reject | - |
| Plan linter | see Orchestration | - | - | - | park | M |

**T1. `bank worktrees`** - adopt, M.
- Changes: new read-only command (working name `bank worktrees`), dependency-free Node under `bin/feature/` with a thin wrapper `bin/cmd/worktrees.mjs` (`{needsBank, stdin, run}` descriptor like `bin/cmd/recent.mjs`; cmd calls one feature, `bin/map.test.mjs` structure[cmd-thin] and layer rules), listing each worktree with: commit-ahead count vs `origin/main`, merged state (`merge-base --is-ancestor` both directions per `rules/global/branch-compare-both-directions.md`), uncommitted count (`git status --porcelain`), claim state (`bank backlog` claim file), PR state via `gh` when present. Never deletes.
- Claim reading: claim state is read through `bin/entity/backlog.mjs`, never by a direct read of `.claim` files (`rules/CODING_STANDARDS.md:8`: a stored format is read through its owner). Claim files carry extra `checkout:` / `linked:` lines; `ownerOf` (`bin/entity/backlog.mjs:67`) reads line 1 only and `claimedBy` (`:75-79`) uses it (wl-core-1107 is merged into origin/main). T1 calls `claimedBy`/`ownerOf`; no new lookup.
- Worktree reading: T1 lists worktrees through `worktrees()` (`bin/infra/git.mjs:23`), not a second `git worktree list` parse (`rules/CODING_STANDARDS.md:8`).
- Fit: dependency-free Node, `git` and optional `gh`; runtime-independent (a bank CLI command).
- Owner: `bin/feature/` (new file with test), registered in `bin/registry.mjs` (an entry loading `./cmd/worktrees.mjs`, as `recent` does at line 20) and listed in `docs/map.md` (`bin/map.test.mjs:55-56` fails when a registered command or `bin/cmd/` file is missing there).
- Witness: 15 non-main worktrees on 2026-11-08, 14 when re-counted 2026-11-08 (`git worktree list`), 2 merged: one dirty, one still claimed, so neither is safely removable; this is why T1 reports state rather than deleting; extra: `log/2026-10-26-1215-curate-simplify-run.md:30` ("Leftover worktree .worktrees/drafter-frontmatter-1025 awaits user agreement to remove", under `/Users/than.an/bank/work/luna-bank-framework/`).
- Finish line: a unit test builds a fixture repo in a temp dir (one merged worktree, one ahead, one dirty, one with a bank `.claim` file holding its branch, one with a `.claim` file that also has `checkout:` and `linked:` lines) and asserts each is reported as merged, ahead, dirty, claimed, and that the multi-line claim file is reported as claimed; PR state comes from `gh`, which a fixture cannot reach, so the test covers it only as "unknown when `gh` is absent"; it passes in `node --test --test-reporter=dot bin/ adapters/ tools/`; `git worktree list` in the fixture is identical before and after. Does not depend on this repo's worktree state.
- Do not port `watch-pr` (Bun, `commander`; `rules/CODING_STANDARDS.md:5-6`) or `statechart` (needs Java and network).
- Fit: macOS behaviour of the pstack shell script is UNVERIFIED; the port is Node and does not run it.

## Installed pstack skills

Source: `~/.agents/.skill-lock.json`; six `principle-*` skills are installed and linked in `~/.claude/skills/` (opened this run): `prove-it-works`, `fix-root-causes`, `guard-the-context-window`, `laziness-protocol`, `redesign-from-first-principles`, `encode-lessons-in-structure`.
Each `principle-*` skill whose principle already has a Luna owner (for example `rules/CODING_STANDARDS.md:27` for smallest change) is a second owner (`rules/DESIGN_STANDARDS.md:23`): drop it. The basis is the existing owner, not `docs/principles.md`, which holds only the index. Dropping removes the link and skill by the user; not executed by this proposal.
- **Drop (existing owner):** `principle-prove-it-works`, `principle-laziness-protocol`, `principle-encode-lessons-in-structure`, `principle-redesign-from-first-principles` (each has an owner cited in P1 or extends one).
- **Keep until an owner exists:** `principle-fix-root-causes` (owner is `systematic-debugging`; add an index row or drop), `principle-guard-the-context-window` (no Luna row: context budget lives in `bin/feature/context.mjs:16`).
- **Other pstack skills (`how`, `why`, `arena`, `teach`, `technical-writing`, `architect`, `reflect`):** decisions of the earlier round stand: drop `architect` and `reflect`; keep the rest. Usage count was 0 of 834 bank logs by slash or Skill-call form (script `/Users/than.an/bank/work/luna-bank-framework/docs/2026-11-08-pstack-uptake-count.sh`); transcripts not counted.

## Follow-up backlog items (not created)

- `chore`: "Stall give-up rule" - Intent: O1 finish line true and the live smoke passes in 2 of 3 repeats.
- `chore`: "Gap-not-pass and patch-id lines" - Intent: O2 and O3 finish lines true.
- `chore`: "Explain the Number and eval blinding" - Intent: V1 and V2 finish lines true.
- `feat`: "Principles doc with enforcer column" - Intent: P1 finish line true; installed `principle-*` drops listed for the user.
- `feat`: "bank worktrees audit command" - Intent: T1 finish line true, test green, `docs/map.md` lists it.
- `chore`: "Correct stall note" - Intent: a log `CORRECTS` line that the main agent's own `TaskStop` at 01:34Z ended the wait in session `4c787df7`, not the user (note `~/bank/knowledge/global/subagent-stall-no-timeout.md:6`); bank data, needs the user's order.
- `chore`: "Measure cause of model substitution" - Intent: cause of the 84% non-requested model serving and a quality comparison; unblocks the different-family verifier.
- `chore`: "Curate-drafter guard or test outcome" - Intent: a curate-roles fixture with a machine-checkable lesson gets a "guard or test candidate" outcome in 2 of 3 runs.
- `chore`: "Blind eval of poteto-mode routing" - Intent: run the method on 3 or more Luna tasks and record finish-line pass rate against `orchestrate`; settle the `poteto-mode` install path first (UNVERIFIED).

## Unverified / open

- Whether the 2026-11-04 audit findings (84% substitution, re-reads) still hold after guard and tool-cap work.
- pstack principle bodies for 14 of 24; `check-plan.mjs`, `watch-pr`, `poteto-mode` routing never run.
- Whether the candidate model reads the `bankeval-` path (V2).
- Whether a subagent can wait through a background sleep (O1).
- Colleagues' "works well": unmeasured.
- Handoff template (`protocol/handoff.md`) not opened; session-pickup parked on `orchestrate/SKILL.md:40` alone.

## Reversal conditions

- Live smoke shows the main agent ignoring the max wait or timer in 2 of 3 repeats: drop O1's rule and reopen.
- `chore-re-measure-subagent-management` or a later run shows stalls are gone: O1 drops to park.
- A resident principle would have prevented a recorded miss: move the doc to `protocol/principles.md` (sonnet's location).
- The doc grows rows without a non-empty enforcer: shrink it to the enforcer column only.
- A blind eval shows the `poteto-mode` router beating `orchestrate` on finish-line pass rate: reopen router and playbooks.
- The repo gains CI or PRs get review threads: babysit moves from park to adapt.
- The user wants reversible work to proceed unasked: "Never block on the human" reopens (today it conflicts with `hold-until-go-ahead`).
- Cause of model substitution found with a measurable quality loss: reopen the different-family verifier.
