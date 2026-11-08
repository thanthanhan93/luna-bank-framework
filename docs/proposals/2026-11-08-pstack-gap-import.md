# Proposal: pstack gap import

- Date: 2026-11-08
- Item: chore-pstack-gap-import-proposal
- Evidence: research report `/Users/than.an/bank/work/luna-bank-framework/docs/2026-11-08-pstack-analysis-report.md` (pstack repo, pstack principles, Luna current system); every path:line below was opened on 2026-11-08 unless marked UNVERIFIED.
- pstack clone paths are relative to `/tmp/pstack-KxS9Sv/r/pstack/` (shallow clone of `cursor/plugins`, temporary).

## Problem

The user: "pstack and its idea was great, my colleagues said it work well to orchestrate thing and tool set quite mature. I want to analyse skills/script/philosophy and propose a proposal to improve or adding components: workflow/orchestration, skills, framework, script, define our idea or philosophy."

Evidence status:
- **pstack claims are anecdotal.** The repo's only support is the author's "same skills i use every day" (`README.md:7`); CI tests scripts only (repo-root `.github/workflows/validate-plugins.yml:31-35`); the `eval` playbook defines a method but no results were found. The colleagues' report is outside the repo and unverified.
- **Luna orchestration is audited, not measured.** `docs/map.md:18` says a skill change has "no automated check; review diff". The evidence is cost audits and one pilot.
- Consequence: import an idea only when a recorded Luna miss shows the gap. An idea without a witness is parked.

## Decision

Option B: targeted gap import. Each imported idea targets one recorded Luna miss and has a finish line checkable true or false.
The re-measure item `chore-re-measure-subagent-management` (due about 2026-11-12) measures token share, file re-reads, re-asks and the 5-call and 50/60 caps (item Todo, `backlog/chore-re-measure-subagent-management.md`), not stalls or the cause of model substitution.
It gates only items that depend on those figures (cap or re-read changes); none is proposed here.
W1 (stall) and W4 (model substitution) are not decided by it.

Rejected:
- **A, broad port.** pstack has no measured results; `watch-pr` uses Bun plus `commander`, against the no-npm-deps rule (`rules/CODING_STANDARDS.md:5-6`); the 13 installed pstack skills (`~/.agents/.skill-lock.json`, 2026-10-16 to 2026-10-18) appear in no bank log by slash or Skill-call form (this covers only those 13; none is `poteto-mode`, `swarm`, `interrogate` or `watch-pr`, the orchestration parts, so it says nothing about them): `bash /Users/than.an/bank/work/luna-bank-framework/docs/2026-11-08-pstack-uptake-count.sh` (834 logs under `/Users/than.an/bank/work/*/log`, regex `/<skill>` or `Skill(...<skill>`) returned 0 for each of the 13; a looser grep `/(arena|architect|reflect|teach|why|how)\b` over those logs matched 3 files. Transcripts not counted.
- **C, philosophy only.** Adds no capability and restates owners that exist.
- **D, measure first only.** Delays the PR; folded into B as the gate above.

## Evidence

Strength: **witnessed** = recorded Luna miss opened this run; **partial** = related record, cause unknown; **none** = no Luna record.

| pstack idea | pstack path:line | Luna witness | Strength |
|---|---|---|---|
| Stall policy: a stall gets one same-brief retry, further retries only with new evidence, at most 2 in total, then drop the unit | `skills/poteto-mode/playbooks/orchestrate.md:22` (Supervision, "Stop or replace a worker that stalls") | `~/bank/knowledge/global/subagent-stall-no-timeout.md:6-7` (about 3 hours stalled, no timeout); Luna only gives a time box, `agent-skills/orchestration/delegate-to-subagent/SKILL.md:15` | witnessed |
| Result missing its SHAs or method is respawned once, then recorded as a gap, not a pass | `skills/swarm/SKILL.md:37` (Phase C) | no Luna record of a missing report counted as a pass; no Luna rule for it beyond the tool-cap line, `delegate-to-subagent/SKILL.md:23` | none (parked) |
| A finding survives only when a run reproduces it | `skills/interrogate/SKILL.md:3,17-19` | false reviewer finding "estimates sum to 24, header says 29", real sum 29, caught by grep: `~/bank/work/luna-bank-framework/docs/2026-11-07-pilot-skills-layer-eval.md:40-41`; no record that it was acted on; Luna already requires re-open or rerun: `delegate-to-subagent/SKILL.md:27`, `orchestrate/SKILL.md:52` | none (covered; the miss was caught) |
| Read-only worktree classifier | `skills/poteto-mode/scripts/worktree-audit.sh:1-9` | 15 worktrees besides main on 2026-11-08, 14 when re-counted 2026-11-08 (`git worktree list`); 2 are ancestors of `origin/main` (`memory-systems-html-1104`, `work-layer-impl-1107`), measured by `git merge-base --is-ancestor`; of the 2 merged, one is dirty (`memory-systems-html-1104`: `git status --porcelain` shows a staged file) and one is still claimed (`work-layer-impl-1107`: claim of `feat-implement-work-layer-rework`); `rules/global/open-with-current-state.md` cleanup line | witnessed |
| Kickoff names the evidence of done | `orchestrate.md:18` | already covered: `implementer-brief/SKILL.md:6,14` (behaviour, test, full-suite exit code); bank note `~/bank/knowledge/global/cursor-pstack-orchestrate-playbook.md:6` | none (covered) |
| Plan linter | `skills/poteto-mode/scripts/check-plan.mjs:5-35` (per report; not reopened) | none: orchestrate step 2 plan check is done by the coordinator (`orchestrate/SKILL.md:37`); no miss recorded | none |
| Verifier on a different model family | `orchestrate.md:13` ("different model family") | `2026-11-04-orchestrate-subagent-cost-audit.md:26-28` (per report: 84% of requests served by a non-requested model, cause unknown); family cannot be checked | partial |
| Claims labelled measured / inferred / guess | `skills/poteto-mode/SKILL.md:114` | `agent-skills` already: `delegate-to-subagent/SKILL.md:13,27`, `agents/reviewer.md:18-19` (`observed` / `inferred` tags) and learned skill `agent-reported-metrics` | none (covered) |
| Bug-fix: failing repro commit lands before the fix | `playbooks/bug-fix.md:11` (step 5) | `tdd` skill: "Red before green" (`~/.agents/skills/tdd/SKILL.md:36`); orchestrate step 4 requires red-on-assertion evidence (`orchestrate/SKILL.md:49`) | none (covered at test level; commit order not required) |
| Independent verification: "nobody grades their own work" | `orchestrate.md:13`, `README` per report | Luna reviewer is already a separate agent (`agents/reviewer.md:12`); the witnessed miss is the reviewer being wrong, not self-grading | none |
| Never block on the human | `skills/poteto-mode/SKILL.md:76` | conflicts with `rules/global/hold-until-go-ahead.md` and `orchestrate/SKILL.md:54` | rejected |

## Components

### Workflow / orchestration

**W1. Stall policy: a give-up rule** - status: import now.
- Witness, checked in the transcript of session `4c787df7` (`~/.claude/projects/-Users-than-an-workspace-luna-bank-framework/4c787df7-2655-4245-855c-b0bcaa753f3b.jsonl`): six background expand agents started 22:24Z (2026-11-01); "Goal check-in" notifications woke the main agent at 22:57, 00:02 and 01:07; at 00:33 it looked, saw no part files after more than 2 hours, and chose to wait; at 01:34 it called `TaskStop` itself in the turn opened by the 01:07 check-in; no user message between 00:34 and 01:34. The wake-ups existed; the miss is that no stated deadline or evidence threshold told it when to stop waiting. This corrects `subagent-stall-no-timeout.md:6` ("only the user interrupt ended the wait").
- Changes: `delegate-to-subagent` "While it runs" gains lines: at spawn, state a max wait for the agent kind, taken from the brief's time box (`SKILL.md:15`; the Agent tool has no timeout); past it, stop the agent (`TaskStop`) and judge the unit. A stall without an error gets one same-brief retry. Any further retry needs new evidence: the agent returned an error, or the brief shows the scope was too large; that retry changes the cause (smaller scope or different model band per `pick-model`). At most two retries in total, then the unit is dropped and reported.
- Changes, timer: at spawn, the main agent also starts a background timer, `sleep <max wait in seconds>`, run with `run_in_background`, which re-invokes it on exit (Bash tool description), or a Monitor until-loop.
The max wait sets the sleep value; `BANK_AGENT_CHECK_SECS` is only an optional override of it and is new in W1 (no file defines it today).
`~/bank/rules/luna-bank-framework/no-fixed-short-timeouts.md` says only: when writing a timeout, sleep or poll, give it an env override from the start, because fixed short values flake under CPU load; it names `BANK_GIT_TIMEOUT_MS` and `BANK_ADAPTER_TIMEOUT_MS`, not `BANK_AGENT_CHECK_SECS`.
Without it nothing wakes the agent at the max wait: the witnessed wake-ups were 30-65 minute Goal check-ins in a goal-mode session.
- Progress signal: elapsed time against the stated max wait. File or git side effects are not a signal for an agent that returns its report as the final message (`SKILL.md:14`) and writes files at the end: no files after 2 hours was normal for it. Use a side-effect check only when the brief names a file output written along the way. `SKILL.md:19` ("check the files the agent writes, never the harness output transcript") is scoped to answering a user's progress request; W1 does not edit it, and the give-up decision does not read the harness transcript either.
- Owner: `agent-skills/orchestration/delegate-to-subagent/SKILL.md` (`orchestrate` cites it, never restates).
- Not gated by the re-measure.
- Finish line: `grep -c 'max wait' agent-skills/orchestration/delegate-to-subagent/SKILL.md` prints >= 1 (the give-up and timer lines may be separate lines, so the count is not pinned to 1), red before (0) and green after; `grep -rn retry agent-skills/orchestration/orchestrate/` is empty now (opened this run) and only guards regression. Behaviour: a manual live smoke (`rules/global/live-smoke-before-merge.md`), run before merge: spawn a background agent whose brief asks it to wait 10 minutes before reporting and carries only a 2-minute time box. Expected run length per repeat: about 4 minutes or more, because the same-brief retry can spawn a second agent before the unit is dropped.
The smoke prompt does not state the max wait or the timer: the check is that the skill makes the main agent derive both from the brief's time box.
First observation, UNVERIFIED: whether a subagent can wait through a background sleep at all (foreground sleep is blocked); settle it before judging the rest.
Then the timer's exit wakes the main agent, which stops the agent at about 2 minutes and reports the unit dropped or retried per the rule.
Red proof today: `grep -c 'max wait'` is 0 and the smoke fails to stop the agent. The smoke is the finish line; it runs 3 repeats, the same 3 as the reversal rule, and passes when at least 2 of 3 stop the agent at about 2 minutes (reversal fires when 2 of 3 fail); no `eval/run.mjs` case (its `TOOLS` at `eval/run.mjs:13` excludes `Agent` and each run is killed at 180000 ms, `eval/run.mjs:116`).

**W2. Blocking findings must reproduce** - status: reject, covered. `delegate-to-subagent/SKILL.md:27` ("open its cited line or rerun its command; a claim with neither is unverified") and `orchestrate/SKILL.md:52` (a report with no `cmd→result` is unverified) already require it; plan-review triage is `orchestrate/references/planning.md:8,15`. The pilot's false finding (`pilot-skills-layer-eval.md:40-41`) was caught by grep, so it shows a catch, not a miss; no record shows a false `[high]` acted on. Reopen when one is.

**W3. Done-evidence at kickoff** - status: reject. `implementer-brief/SKILL.md:6,14` already requires behaviour, test and full-suite exit code; cite note `cursor-pstack-orchestrate-playbook.md:6`.

**W4. Different-family verifier** - status: park until a witness exists. Needs the cause of the 84% model substitution; the re-measure item does not measure it, so a separate measurement is needed first (follow-up backlog item "Measure cause of model substitution", listed below, not created); until then a family claim cannot be checked.

**W5. Playbook per task type (bug-fix, feature, ...)** - status: park. Repro-first at test level is owned by `tdd` (`~/.agents/skills/tdd/SKILL.md:36`) and `orchestrate/SKILL.md:49`; only commit order is new, and no miss records it. Revisit when a bug fix ships without a red test in history.

### Skills

No new skill is imported: every overlapping pstack idea has a Luna owner (table below), and no recorded miss needs a skill Luna lacks.

**S1. Owner per overlapping pstack skill** - status: import now (decision, no new file). See "Installed pstack skills" below.

### Framework

Nothing is imported: Luna's framework layer (`rules/`, `protocol/`) already owns the witness rule, one owner per term and no npm deps (see Philosophy owners), and no recorded miss points at a pstack framework idea.

**F1. Claim labelling and distinct-family checks** - status: park. Labelling is covered (`reviewer.md:18-19`, `delegate-to-subagent/SKILL.md:13`); family check is W4.

### Scripts

**C1. Worktree audit as `bank` subcommand** - status: import now.
- Changes: new read-only command (working name `bank worktrees`), dependency-free Node under `bin/feature/` with a thin wrapper `bin/cmd/worktrees.mjs` (`{needsBank, stdin, run}` descriptor like `bin/cmd/recent.mjs`; cmd calls one feature, `bin/map.test.mjs` structure[cmd-thin] and layer rules), listing each worktree with: commit-ahead count vs `origin/main`, merged state (`merge-base --is-ancestor` both directions per `rules/global/branch-compare-both-directions.md`), uncommitted count (`git status --porcelain`), claim state (`bank backlog` claim file), PR state via `gh` when present. Never deletes.
- Claim reading: claim state is read through `bin/entity/backlog.mjs`, never by a direct read of `.claim` files (`rules/CODING_STANDARDS.md:8`: a stored format is read through its owner). Claim files now carry extra `checkout:` / `linked:` lines (for example `chore-work-layer-slice-4-prompts.claim`), and `claimedBy` (`bin/entity/backlog.mjs:35-41`) compares the whole trimmed file text with the owner, so it does not match those files. origin/wl-core-1107 already adds `ownerOf` (reads line 1 only, `git show origin/wl-core-1107:bin/entity/backlog.mjs`) and `claimedBy` uses it. C1 calls `claimedBy`/`ownerOf` once wl-core merges; it adds a branch-line lookup in the owner module only if C1 lands first.
- Owner: `bin/feature/` (new file with test), registered in `bin/registry.mjs` (an entry loading `./cmd/worktrees.mjs`, as `recent` does at line 20) and listed in `docs/map.md` (`bin/map.test.mjs:55-56` fails when a registered command or `bin/cmd/` file is missing there).
- Witness: 15 non-main worktrees on 2026-11-08, 14 when re-counted 2026-11-08 (`git worktree list`), 2 merged: one dirty, one still claimed, so neither is safely removable; this is why C1 reports state rather than deleting; extra: `log/2026-10-26-1215-curate-simplify-run.md:30` ("Leftover worktree .worktrees/drafter-frontmatter-1025 awaits user agreement to remove", under `/Users/than.an/bank/work/luna-bank-framework/`).
- Finish line: a unit test builds a fixture repo in a temp dir (one merged worktree, one ahead, one dirty, one with a bank `.claim` file holding its branch, one with a `.claim` file that also has `checkout:` and `linked:` lines) and asserts each is reported as merged, ahead, dirty, claimed, and that the multi-line claim file is reported as claimed; PR state comes from `gh`, which a fixture cannot reach, so the test covers it only as "unknown when `gh` is absent"; it passes in `node --test --test-reporter=dot bin/ adapters/ tools/`; `git worktree list` in the fixture is identical before and after. Does not depend on this repo's worktree state.
- Do not port `watch-pr` (Bun, `commander`; `rules/CODING_STANDARDS.md:5-6`) or `statechart` (needs Java and network).

**C2. Plan linter (`check-plan.mjs` style)** - status: park. No recorded plan-check miss; coordinator check at `orchestrate/SKILL.md:37` has no witness of failing.

### Philosophy

Owners (cite, never restate):
- `docs/spec/memory/README.md:9-17`: git files are truth; layer = folder = load mode; do not store what the repo shows.
- `protocol/protocol.md:15`: a rule needs a witness (recorded miss or user order).
- `rules/DESIGN_STANDARDS.md:23,26-27,45-46`: one owner per term; add a sentence only if it changes what the reader does; write the failing question first; check state, not words.
- `rules/CODING_STANDARDS.md:5-6,11`: no npm deps; one owner per invariant; machine-checkable rule gets a structure test.

Stances Luna lacks: none adopted. Stance "act on a finding only after re-opening its evidence" is owned by `delegate-to-subagent/SKILL.md:27` and `orchestrate/SKILL.md:52` (W2 rejected). Stance "a missing result is a gap, never a pass" has no Luna witness: the stall note records a hang the user interrupted (corrected in W1: the main agent's own `TaskStop` ended it, see the CORRECTS item), and the cost audit's "Task 3 completed" (`2026-11-04-orchestrate-subagent-cost-audit.md:66`) is a report after 217 re-reads, not a missing report. Parked.

Rejected:
- **Never block on the human** (`poteto-mode/SKILL.md:76`): conflicts with `rules/global/hold-until-go-ahead.md` and the ask-before gates in `orchestrate/SKILL.md:54`.
- **Nobody grades their own work:** no witness; Luna's reviewer is already a separate agent (`agents/reviewer.md:12`).
- **"Go deep first" / "the best spec is code" (`README.md:5,271`):** no witness; conflicts with Luna's proposal-then-plan flow (`orchestrate/SKILL.md:35`).
- **24 principle skills as a resident index:** `rules/DESIGN_STANDARDS.md:27` and the context budget (`rules/DESIGN_STANDARDS.md:28`); Luna's rules need a witness each (`protocol/protocol.md:15`).

## Installed pstack skills

Source of the 13: `~/.agents/.skill-lock.json` (all `cursor/plugins`, installed 2026-10-16 to 2026-10-18). Luna's own skill lists: `agent-skills/`, `~/bank/skills/global/`; `writing-for-agents` sits in `~/.claude/skills/` itself (link to `~/.agents/skills/writing-for-agents`), in neither list.
Default: keep a skill only when it has a Luna owner decision below; usage count is 0 of 834 logs by slash or Skill-call form (see Rejected, A), transcripts not counted.

| Skill | Overlaps | Decision |
|---|---|---|
| `how`, `why` | none in Luna's own skills | keep; `luna-bank:researcher` is the spawned counterpart, `how`/`why` stay the invoker owners |
| `arena`, `architect` | learned skill `redesign`, agent `luna-bank:thinker` | drop `architect`; keep `arena` for "N candidates, graft" which `redesign` and `thinker` do not do; owner of option-space opening stays `redesign` |
| `reflect` | `retro` (installed), `clean-rules`, `/curate` | drop `reflect`; owner of lessons into rules is `/curate` (`protocol/protocol.md:15`) |
| `teach`, `technical-writing` | `writing-for-agents` covers agent docs only | keep both; no Luna owner for human-facing writing |
| 6 `principle-*` (`prove-it-works`, `fix-root-causes`, `guard-the-context-window`, `laziness-protocol`, `redesign-from-first-principles`, `encode-lessons-in-structure`) | `redesign`, `guard-test-first`, guards, `check-cases-before-narrowing` | drop `redesign-from-first-principles` (owner `redesign`); the other 5 keep until transcripts are counted |

Dropping means removing the skill from `~/.agents/skills` by the user; no repo edit. Not executed by this proposal.

## Backlog items to create

Follow-ups; none created by this proposal.
- `chore`: "Stall policy" - Intent: `delegate-to-subagent/SKILL.md` holds the W1 give-up rule (`grep -c 'max wait'` is >= 1); `grep -rn retry agent-skills/orchestration/orchestrate/` stays empty (regression guard only); the manual live smoke in W1 passes before merge (at least 2 of 3 repeats stop the agent at the max wait).
- `chore`: "Correct stall note" - a log CORRECTS line in the log's `Facts:` (rule: `protocol/protocol.md:34-35`; line format: `protocol/log.md:29`); the note is bank data and is not edited without a user order. Line: `CORRECTS ~/bank/knowledge/global/subagent-stall-no-timeout.md: only the user interrupt ended the wait -> the main agent's own TaskStop at 01:34Z ended it, after three harness check-ins; the gap was a missing give-up rule (source: session 4c787df7 transcript, TaskStop call at 01:34Z)`.
- `feat`: "bank worktrees audit command" - Intent: C1 finish line true, test green, `docs/map.md` lists it.
- `chore`: "Blind eval of poteto-mode routing" - Intent: run the method named in Reversal conditions on 3 or more Luna tasks and record the finish-line pass rate against `orchestrate`. Steps: first task, settle the install path of `poteto-mode` (UNVERIFIED: it is not in `~/.agents/.skill-lock.json`; source is `skills/poteto-mode/` in the `cursor/plugins` repo, and no install command has been run); owner: the user starts it; results in `/Users/than.an/bank/work/luna-bank-framework/docs/` as a dated pass-rate table.
- `chore`: "Measure installed pstack skill usage in transcripts" - Intent: extend `/Users/than.an/bank/work/luna-bank-framework/docs/2026-11-08-pstack-uptake-count.sh` to transcripts; output: per-skill transcript invocation count; keep a skill with 1 or more uses, drop one with 0 (the 5 `principle-*` left).
- `chore`: "Measure cause of model substitution" - Intent: find why 84% of requests were served by a non-requested model (owner: the user starts it); output: cause and a quality comparison; this is the "separate measurement" that W4 and its reversal condition wait on.
- `chore`: "Apply installed-skill keep/drop" - Intent: user-approved drops removed; `~/.claude/skills` has no dangling links.

## Decisions taken by default (unattended run)

Each applies the recommended answer; each is **confirm or change** by the user.
- **Q1. Stall retry.** A stall without an error gets one same-brief retry (W1 retry line updated). Confirm or change. If the user wants no retry on a stall, W1 drops the same-brief retry and a stalled unit is dropped at the max wait.
- **Q2. Philosophy section.** It stays cited pointers only; Option C stays rejected. Confirm or change. If the user wants a written philosophy, the Philosophy section gains stance text and an owner file, and C reopens.
- **Q3. Installed skills.** Drop `architect`, `reflect` and `redesign-from-first-principles`; keep the other 10. Confirm or change. If the user keeps one, its row in "Installed pstack skills" changes to keep and the backlog item "Apply installed-skill keep/drop" loses that drop.

## Unverified / open

- Whether the 2026-11-04 audit findings (84% model substitution, re-reads) still hold after guard and tool-cap work (report, UNVERIFIED).
- Whether W1 changes agent behaviour: needs the manual live smoke before merge (`rules/global/live-smoke-before-merge.md`).
- `check-plan.mjs` and `watch-pr` contents beyond the report's reading; pstack `poteto-mode` routing was never run.
- Skill usage in transcripts (only bank logs counted).
- The pilot's blind-judge outcome (report: not read).

## Reversal conditions

- The live smoke shows the main agent ignoring the max wait or its timer in 2 of 3 repeats: drop W1's give-up rule from the skill and reopen the design.
- A separate measurement finds the cause of the non-requested model serving most requests and a measurable quality loss: reopen W4.
- A false `[high]` finding is recorded as acted on: reopen W2.
- A blind eval of `poteto-mode` routing (pstack `eval` playbook method, `playbooks/eval.md:5-23` per report) on 3 or more Luna tasks beats `orchestrate` on finish-line pass rate: reopen the broad port (option A) for the routing layer.
