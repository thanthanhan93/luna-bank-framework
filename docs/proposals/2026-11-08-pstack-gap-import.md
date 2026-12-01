# Proposal: pstack import, by area with criteria

- Date: 2026-11-08
- Item: chore-pstack-gap-import-proposal
- Evidence: research report `/Users/than.an/bank/docs/luna-bank-framework/reports/2026-11-08-pstack-analysis-report.md` (Reports 1-5); Luna path:line cited below were opened on 2026-11-08 in this run unless marked UNVERIFIED.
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

Scope of the smaller-change rule below: the per-area small edits only. `## Redesign` ranks options by goal fit and never parks one for being larger or for an open fact (user, 2026-11-08).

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
| `git patch-id` verdict matches pushed head | `shipping.md:5-9` (report) | extend owner; `orchestrate/SKILL.md:55` merges `origin/main` after review at `:52` | `/Users/than.an/bank/skills/global/ready-to-merge-claim/SKILL.md` | seen | adapt (one line) | S |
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
| Explain the Number: decision-changing result and noise floor before a run | `skills/explain-the-number` (report) | fix: single-run pilot "a trend, not a measurement" (`~/bank/docs/luna-bank-framework/reports/2026-11-07-pilot-skills-layer-eval.md:65`, per report) | `rules/DESIGN_STANDARDS.md` "Testing prompt changes" (`:30`) | seen | adapt (one line) | S |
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

## Redesign

Round 3, user verbatim: "Tôi muốn lấy ý tưởng, redesign hoặc mở rộng Luna từ pstack, không chỉ sửa nhỏ" and "các ý tưởng reject hay park đều đáng xem xét, tôi muốn mở rộng proposal để có nhiều option".
Translation: take ideas, redesign or extend Luna from pstack, not only small fixes; the rejected and parked ideas are worth considering; widen the proposal to many options.
This section ranks every big idea by goal fit, including the ones rejected or parked above; smaller ideas folded into an option or not ranked are listed under "Not ranked" with the reason.
The user picks which become backlog items (wayfinder map `docs/wayfinder/pstack-redesign/map.md`, ticket "Pick which options become backlog items").

Sources:
- pstack pieces read in full this round: `docs/wayfinder/pstack-redesign/research/01-fanout-skills.md`, `docs/wayfinder/pstack-redesign/research/02-playbooks-principles.md`.
- Scores: two `thinker` agents (sonnet, opus), each briefed with the user's goal and the rubric below, not with a recommendation; disagreements stay visible. Per-goal scores: `docs/wayfinder/pstack-redesign/research/03-thinker-scores.md`.
- Every score is judgement; nothing is measured. The trial column exists to measure.

### Rubric

Each option is scored 0-3 per goal by each thinker; the sum column adds both (max 30).
- **Quality:** fewer defects and wrong claims reach the user.
- **Attention:** less user attention per finished task.
- **Learning compounds:** a lesson becomes a check that holds without recall.
- **Cost:** tokens and wall-clock flat or lower (3 = lower).
- **Knowable:** we can measure whether it worked.

### Ranking

Size: S one file, M a module or skill with a test, L several PRs.
Earlier verdict: the verdict this proposal gave before this round (`-` = not assessed).

| # | Option | sonnet | opus | sum | size | earlier verdict |
|-|-|-|-|-|-|-|
| R5 | Lessons become checks (`correct` ladder) | 11 | 12 | 23 | L | adapt (enforcer column only); drafter outcome parked |
| R4 | Unattended-run contract: exit predicate, keep-or-revert, decision log | 10 | 10 | 20 | M-L | reject / park |
| R20 | Hillclimb a Luna metric | 11 | 9 | 20 | M | reject / park |
| R8 | Three-valued verdict, a missing proof is a gap | 12 | 7 | 19 | S | O2 one line |
| R2 | Independent verifier on the final head, keyed by `git patch-id` | 9 | 9 | 18 | M | park |
| R10 | Blinded eval as the gate for skill and prompt changes | 10 | 8 | 18 | L | V2 naming only |
| R21 | Build the lever (script after the first hand unit) | 9 | 8 | 17 | S | park |
| R22 | Crash-and-rerun test for curate commit and sync | 8 | 8 | 16 | M | - |
| R6 | Per-repo verification skill | 8 | 7 | 15 | M | park |
| R13 | Prose constraint becomes enforcement or is deleted (no-comments on rule text) | 7 | 8 | 15 | S per pass | - |
| R9 | Interrogate: a finding counts only if a run reproduces it | 5 | 9 | 14 | M | - |
| R16 | Verify inherited claims on session pickup | 7 | 7 | 14 | M | park |
| R1 | Router + playbooks per task type | 6 | 7 | 13 | L | park until blind eval |
| R11 | Never block on the human for reversible work | 6 | 6 | 12 | S | reject |
| R17 | Principles index naming the principle each decision used | 7 | 5 | 12 | S | P1 adopt (index) |
| R3 | PR lifecycle: babysit + Node `watch-pr` | 5 | 6 | 11 | M-L | reject / park |
| R12 | Model-check a Luna state machine (Node property test) | 6 | 5 | 11 | M | reject (TLA+) |
| R14 | Numbered style lint for prompts (unslop) | 5 | 6 | 11 | M | - |
| R7 | Arena replaces the two-thinker Option choice | 4 | 6 | 10 | M | - |
| R15 | Reflect in-session beside curate | 5 | 5 | 10 | M | reject |
| R18 | Fail-closed external writes (Benny) | 5 | 3 | 8 | M | - |
| R19 | Help router that hands the user a prompt | 3 | 2 | 5 | S | - |

Both thinkers have R5, R4, R20, R2 and R10 in their top 8.
Disagreements, kept visible:
- **R8:** sonnet ranks it first (no token cost, closes the silent-pass path); opus scores it 7 because O2 already covers the one-line form.
- **R9:** opus 9, citing witnessed false review findings; sonnet 5 because docs reviews rarely get a repro step today.
- **R7:** opus scores it 6 but still puts it in its top 8 by judgement: the smaller-change tie-break in `agent-skills/orchestration/auto-mode/SKILL.md:28` is a fresh recorded miss (this proposal parked every big idea through it); sonnet 4, because arena fits artifact drafts, not approach choice.

### Three redesign tracks

Both thinkers combine the top options into larger designs; the tracks below merge their groupings.
Each track can start with its cheapest trial; the options inside it stand alone too.

**Track A: lessons become checks** (R5, R13, R17, R21; outlet R10).
- Today: curate drafter outputs rule, learned skill or skip (`agent-skills/user-invoked/curate/agents/curate-drafter.md:36`); guards are written only on user order (`protocol/protocol.md` Guards); 26 global and 14 project rules, enforcement unknown for most (`ls ~/bank/rules/global | wc -l` → 26, `ls ~/bank/rules/luna-bank-framework | wc -l` → 14).
- Change: the drafter gains a fourth outcome, "check candidate" (guard, test, lint or eval case), whose check must fail on the lesson's witness; the user approves it as with guards today; the principles index (P1) gains an enforcer column filled from it; a rule line with no enforcer and no witness is encoded or proposed for deletion (R13); a fix that repeats by hand becomes a script (R21).
- Collides with: `protocol.md` "rules and guards change on user order" (kept: curate proposes, user approves); guard fixture format `protocol/guard.md:84-86` (reused, no new format).
- Serves: learning compounds and attention; shrinks resident context (budget at `bin/feature/context.mjs:16`).

**Track B: verified ship** (R2, R8, R9, R22; R3 conflict half).
- Today: review runs at `orchestrate/SKILL.md:52`, then step 6 merges `origin/main` (`:55`) with no re-review; `reviewer.md` verdicts are APPROVE / CHANGES / REJECT, and no agent or skill uses INCONCLUSIVE (`rg INCONCLUSIVE agents agent-skills` → 0 hits).
- Change: a non-author verifier gives a three-valued verdict on the head that ships, recorded with its `git patch-id`; a changed patch-id voids it; a review finding counts only with a `cmd→result` repro; a missing or unprovable result is a gap, never a pass; after a PR opens, a conflict check runs on it.
- Witnesses: PR #329 is conflicting with `main` now (`gh-axi pr view 329` → `merge_state: dirty`); `bin/feature/curate/commit.mjs:139-170` stamps logs before sync and its own comment says sync exits 0 on a failed commit (R22's target).
- Cross-family verifier: open while the cause of the 84% model substitution is unknown; the verifier role holds without it.

**Track C: measured loops** (R4, R20, R10; candidates R1, R7).
- Today: auto-mode's Done section stops after more than 3 fix calls (`auto-mode/SKILL.md:53`) and keeps no per-step log; `eval/run.mjs` has `--repeat` (`:19`) and `eval/curate-roles/cases.mjs` holds 13 cases, but no skill change is gated on them (`docs/map.md:18`).
- Change: an unattended run states a checkable exit predicate, keeps or reverts each step by it, and appends a decision row (ts, phase, decision, why, evidence pointer, result) audited against the transcript at the end; a skill or prompt change passes a repeated, blinded eval before merge; one Luna metric (curate drafter wrong rejections, 19 of 69 per the 2026-11-02 report; or search hit rate) is hill-climbed as the first user of the loop.
- Larger variants: playbooks per task type inside `orchestrate` (R1; one router, not a second owner), arena for option choice (R7).
- Collides with: `eval/run.mjs` allows no `Agent` tool and kills runs at 180000 ms (`:116`), so orchestration cases need a new harness.

### Option details

Each option: Luna situation, fit cost, one trial and the result that kills it.
Witnesses marked UNVERIFIED come from a thinker's log grep, not re-opened.

- **R5 Lessons become checks.** Situation: drafter outputs rule, skill or skip only (`curate-drafter.md:36`). Fit: no npm deps; both runtimes (guards run through hooks and adapters). Trial: classify the 26 global rules by "a machine can check it", then write `check.mjs` plus a fire and a pass fixture from the witness of the top 3. Kill: fewer than 3 rules checkable.
- **R4 Unattended-run contract.** Situation: no per-step log; the review overrun of 6 bursts against a 2-round cap (cost audit `:90-95`). Fit: Claude Code background runs; opencode loop support UNVERIFIED. Trial: one auto-mode run on a fixture goal with a failing test as predicate and a decision log, then a script compares rows with the transcript. Kill: zero unlogged decisions and the log adds nothing the final report missed.
- **R20 Hillclimb a Luna metric.** Situation: 28% drafter wrong rejections; `eval/search.mjs`, `eval/curate-roles/` exist. Fit: reuses harnesses. Trial: 5 attempts on one drafter prompt over the 13 curate-roles cases with `--repeat 3`, logging each in a decision table. Kill: no accepted change beats the run-to-run spread.
- **R8 Three-valued verdict.** Situation: no INCONCLUSIVE anywhere. Fit: prose in `delegate-to-subagent` and `reviewer.md`. Trial: read 20 past subagent reports and count missing-proof items carried into a decision. Kill: 0.
- **R2 Independent verifier keyed by patch-id.** Situation: review before the step-6 merge (`orchestrate/SKILL.md:52,55`). Fit: git only. Trial: compare `git patch-id --stable` at the reviewed sha with the merged head for the last 20 PRs (reconstruct the reviewed sha from plan `done` lines where recorded). Kill: differs on 0 of 20.
- **R10 Blinded eval gate.** Situation: `docs/map.md:18` "no automated check" for skills. Fit: needs `claude` CLI; opencode not applicable. Trial: revert one past fixed protocol bug and run `node eval/run.mjs --repeat 3` on the touched cases, old vs new text. Kill: old and new pass at the same rate.
- **R21 Build the lever.** Situation: 3 subagents re-read one file 74-135 times (cost audit `:60-76`). Fit: an index row plus a reviewer item. Trial: audit 10 sessions for hand steps repeated 3+ times. Kill: fewer than 2.
- **R22 Crash-and-rerun test.** Situation: `commit.mjs:139-170` crash window. Fit: `node --test` with a temp bank. Trial: stop `curate commit` after each step, rerun, diff the end state. Kill: every end state matches.
- **R6 Per-repo verification skill.** Situation: Luna's own verify column exists (`docs/map.md`); value is for other repos. Fit: a learned skill per project. Trial: generate one for a JET repo. Kill: its commands match that repo's CLAUDE.md.
- **R13 Prose constraint becomes enforcement or is deleted.** Situation: resident context budget. Fit: proposes only; rules change on user order. Trial: run it over `orchestrate/SKILL.md`. Kill: fewer than 2 lines encodable.
- **R9 Interrogate.** Situation: false review findings (pilot miscount, per Report 3; others UNVERIFIED). Fit: reviewer red-team stance plus a repro step. Trial: rerun the repro of every finding in the last 5 review rounds. Kill: at least 90% true and already carried a `cmd→result`.
- **R16 Verify inherited claims on pickup.** Situation: resume checks only plan shas (`orchestrate/SKILL.md:40`). Fit: `protocol/handoff.md` (not opened). Trial: check each claim in 5 handoff Notes against the repo. Kill: none stale.
- **R1 Router + playbooks.** Situation: one loop for every task type in `orchestrate`. Fit: playbooks inside `orchestrate` avoid a second owner (`rules/DESIGN_STANDARDS.md:23`). Trial: score 10 past log `Failures:` by "would a typed playbook step have caught it". Kill: fewer than 3.
- **R11 Never block on the human.** Situation: misses both ways, waiting needlessly and acting unasked (UNVERIFIED counts). Fit: changes the user's rule `hold-until-go-ahead`; auto-mode already lifts it per run. Trial: count 30 days of "why did you wait" vs "why did you act without asking" corrections. Kill: the second at least as frequent.
- **R17 Principles index naming the principle.** Situation: principles in four owner files (Report 5). Fit: on-demand doc (P1). Trial: joins R5's trial. Kill: as R5.
- **R3 PR lifecycle.** Situation: no `.github/workflows` on `origin/main` (0 files); PR #329 conflicting. Fit: Node + `gh`, no Bun. Trial: log the mergeable state of open PRs daily for a week. Kill: no conflict that the step-6 merge does not already catch.
- **R12 Model-check a state machine.** Situation: item status derived in `bin/entity/backlog.mjs`. Fit: Node property test, no TLA+. Trial: 200 random sequences over claim, PR open, merge, sync, worktree remove. Kill: no invariant breaks.
- **R14 Numbered style lint.** Situation: compression that weakened rules (UNVERIFIED). Fit: a `bank check` lint risks a second owner of the writing standard (`rules/DESIGN_STANDARDS.md`). Trial: lint 3 rules over `agent-skills/`. Kill: fewer than 5 hits.
- **R7 Arena for option choice.** Situation: the smaller-change tie-break (`auto-mode/SKILL.md:28`). Fit: `arena` skill installed; more agents per choice. Trial: rerun 3 past option choices the user overrode, with the rubric hidden from candidates. Kill: same pick on all 3.
- **R15 Reflect in-session.** Situation: none found. Fit: second owner beside `/curate`. Trial: run on 2 already-curated transcripts. Kill: its lessons are a subset of curate's.
- **R18 Fail-closed external writes.** Situation: `bank sync` once committed another session's staged files (log `2026-11-02-0528-guard-engine-plan.md`, UNVERIFIED content). Fit: preflight in `sync`. Trial: a preflight warning for staged paths not written by this session, for 2 weeks. Kill: never fires.
- **R19 Help router.** Situation: none. Trial: 5 "how do I" questions. Kill: `find-skills` answers all 5.

### Not ranked

Earlier rejected or parked ideas that are not separate options, with where each went; any can be promoted to an option on the user's word.
- **Plan linter `check-plan.mjs`:** a check on plan files; folded into R5 (a plan rule becomes a lint) and R1 (playbook plans). Earlier parked for "no recorded miss", the rule this round drops.
- **`recall`:** episodic recall; owned by backlog item `feat-episodic-recall-by-time-and-by-file` (PR 329), so not a second option here.
- **Blast-radius ladder, benchmark-checklist:** verification steps; folded into R2 (verifier checklist) and R20 (noise floor, repeated runs).
- **`bootstrap.ts`, `setup-pstack` model roles:** Bun installer and model roles; `pick-model` owns bands, no design idea beyond it.
- **`ketchup`, `teach`:** read-only catch-up and explainer; no Luna situation found; candidates for R19's trial.
- **`automate-me`:** mines transcripts into a personal mode skill; the curate pipeline owns this, see R15.
- **Principles Subtract Before You Add, Foundational Thinking, Model the Domain, Type System Discipline, Experience First:** code-design principles; rows for the P1 index (R17), each kept only with an enforcer per Track A.

### Reversal conditions (redesign)

- R5's trial finds fewer than 3 checkable rules: Track A shrinks to the index; Track B leads.
- R2's trial finds patch-id equal on 20 of 20 and R9's finds 90% of findings true with a repro: Track B shrinks to R8 and R22.
- R10's trial does not separate old from new text: Track C loses its gate and keeps R4 and R20.
- The 84% substitution cause is found and model families collapse: drop the cross-family parts of R2 and R7.

## Installed pstack skills

Source: `~/.agents/.skill-lock.json`; six `principle-*` skills are installed and linked in `~/.claude/skills/` (opened this run): `prove-it-works`, `fix-root-causes`, `guard-the-context-window`, `laziness-protocol`, `redesign-from-first-principles`, `encode-lessons-in-structure`.
Each `principle-*` skill whose principle already has a Luna owner (for example `rules/CODING_STANDARDS.md:27` for smallest change) is a second owner (`rules/DESIGN_STANDARDS.md:23`): drop it. The basis is the existing owner, not `docs/principles.md`, which holds only the index. Dropping removes the link and skill by the user; not executed by this proposal.
- **Drop (existing owner):** `principle-prove-it-works`, `principle-laziness-protocol`, `principle-encode-lessons-in-structure`, `principle-redesign-from-first-principles` (each has an owner cited in P1 or extends one).
- **Keep until an owner exists:** `principle-fix-root-causes` (owner is `systematic-debugging`; add an index row or drop), `principle-guard-the-context-window` (no Luna row: context budget lives in `bin/feature/context.mjs:16`).
- **Other pstack skills (`how`, `why`, `arena`, `teach`, `technical-writing`, `architect`, `reflect`):** decisions of the earlier round stand: drop `architect` and `reflect`; keep the rest. Usage count was 0 of 834 bank logs by slash or Skill-call form (script `/Users/than.an/bank/docs/luna-bank-framework/reports/2026-11-08-pstack-uptake-count.sh`); transcripts not counted.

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
