# Proposal: pstack gap import

- Date: 2026-11-08
- Item: chore-pstack-gap-import-proposal
- Evidence: research report `/Users/than.an/bank/work/luna-bank-framework/docs/2026-11-08-pstack-analysis-report.md` (pstack repo, pstack principles, Luna current system); every path:line below was opened on 2026-11-08 unless marked UNVERIFIED.
- pstack clone paths are relative to `/tmp/pstack-KxS9Sv/r/pstack/` (shallow clone of `cursor/plugins`, temporary).

## Problem

The user: "pstack and its idea was great, my colleagues said it work well to orchestrate thing and tool set quite mature. I want to analyse skills/script/philosophy and propose a proposal to improve or adding components: workflow/orchestration, skills, framework, script, define our idea or philosophy."

Evidence status:
- **pstack claims are anecdotal.** The repo's only support is the author's "same skills i use every day" (`README.md:7`); CI tests scripts only (`.github/workflows/validate-plugins.yml:30-34`, per report); the `eval` playbook defines a method but no results were found. The colleagues' report is outside the repo and unverified.
- **Luna orchestration is audited, not measured.** `docs/map.md:18` says a skill change has "no automated check; review diff". The evidence is cost audits and one pilot.
- Consequence: import an idea only when a recorded Luna miss shows the gap. An idea without a witness is parked.

## Decision

Option B: targeted gap import. Each imported idea targets one recorded Luna miss and has a finish line checkable true or false.
It is gated on `chore-re-measure-subagent-management` (due about 2026-11-12): items that depend on cost or stall figures ship only after that result.

Rejected:
- **A, broad port.** pstack has no measured results; about half of it is Cursor-only or overlaps `orchestrate`; `watch-pr` uses Bun plus `commander`, against the no-npm-deps rule (`rules/CODING_STANDARDS.md:5-6`); 13 pstack skills were already installed on 2026-10-16 (`~/.agents/.skill-lock.json`) and, per the user's log count, appear in only 1-3 of 870 bank logs (UNVERIFIED by this run).
- **C, philosophy only.** Adds no capability and restates owners that exist.
- **D, measure first only.** Delays the PR; folded into B as the gate above.

## Evidence

Strength: **witnessed** = recorded Luna miss opened this run; **partial** = related record, cause unknown; **none** = no Luna record.

| pstack idea | pstack path:line | Luna witness | Strength |
|---|---|---|---|
| Stall policy: two retries by cause, then drop the unit | `skills/poteto-mode/playbooks/orchestrate.md:21` (Supervision, "Stop or replace a worker that stalls") | `~/bank/knowledge/global/subagent-stall-no-timeout.md:6-7` (about 3 hours stalled, no timeout); Luna only gives a time box, `agent-skills/orchestration/delegate-to-subagent/SKILL.md:15` | witnessed |
| Result missing its SHAs or method is respawned once, then recorded as a gap, not a pass | `skills/swarm/SKILL.md:35` (Phase C) | same stall note; no Luna rule for a missing or partial report beyond the tool-cap line, `delegate-to-subagent/SKILL.md:23` | partial |
| A finding survives only when a run reproduces it | `skills/interrogate/SKILL.md:5,17-19` | false reviewer finding "estimates sum to 24, header says 29", real sum 29: `~/bank/work/luna-bank-framework/docs/2026-11-07-pilot-skills-layer-eval.md:40-41`; 6 bursts / 25 critics: `2026-11-04-orchestrate-subagent-cost-audit.md:93-95` | witnessed (false finding); partial (cost) |
| Read-only worktree classifier | `skills/poteto-mode/scripts/worktree-audit.sh:1-9` | 15 worktrees besides main on 2026-11-08; 2 are ancestors of `origin/main` (`memory-systems-html-1104`, `work-layer-impl-1107`), measured by `git merge-base --is-ancestor`; `rules/global/open-with-current-state.md` cleanup line | witnessed |
| Kickoff names the evidence of done | `orchestrate.md:19` | already covered: `implementer-brief/SKILL.md:6,14` (behaviour, test, full-suite exit code); bank note `~/bank/knowledge/global/cursor-pstack-orchestrate-playbook.md:6` | none (covered) |
| Plan linter | `skills/poteto-mode/scripts/check-plan.mjs:5-35` (per report; not reopened) | none: orchestrate step 2 plan check is done by the coordinator (`orchestrate/SKILL.md:37`); no miss recorded | none |
| Verifier on a different model family | `orchestrate.md:25` ("different model family") | `2026-11-04-orchestrate-subagent-cost-audit.md:26-28` (per report: 84% of requests served by a non-requested model, cause unknown); family cannot be checked | partial |
| Claims labelled measured / inferred / guess | `skills/poteto-mode/SKILL.md:114` | `agent-skills` already: `delegate-to-subagent/SKILL.md:13,27`, `agents/reviewer.md:18-19` (`observed` / `inferred` tags) and learned skill `agent-reported-metrics` | none (covered) |
| Bug-fix: failing repro commit lands before the fix | `playbooks/bug-fix.md:13` (step 5) | `tdd` skill: "Red before green" (`~/.agents/skills/tdd/SKILL.md:36`); orchestrate step 4 requires red-on-assertion evidence (`orchestrate/SKILL.md:49`) | none (covered at test level; commit order not required) |
| Independent verification: "nobody grades their own work" | `orchestrate.md:25`, `README` per report | Luna reviewer is already a separate agent (`agents/reviewer.md:12`); the witnessed miss is the reviewer being wrong, not self-grading | none |
| Never block on the human | `skills/poteto-mode/SKILL.md:80` (index line), `:90` | conflicts with `rules/global/hold-until-go-ahead.md` and `orchestrate/SKILL.md:54` | rejected |

## Components

### Workflow / orchestration

**W1. Stall and missing-report policy** - status: import now.
- Changes: `delegate-to-subagent` "While it runs" gains lines: a stalled or looping agent is judged by its file or git side effects; retry at most twice, each by cause (smaller scope, same brief, different model band per `pick-model`), then drop the unit and report it; a report missing what its brief required is re-requested once, then recorded as a gap, never as a pass.
- Owner: `agent-skills/orchestration/delegate-to-subagent/SKILL.md` (`orchestrate` cites it, never restates).
- Witness: `subagent-stall-no-timeout.md:6-7`.
- Finish line: the two rules appear once in `delegate-to-subagent/SKILL.md` and `grep -rn "retry" agent-skills/orchestration/orchestrate/` finds no copy; a session eval or hand probe where a brief's required field is absent shows the gap recorded, not passed (UNVERIFIED until run, rung "Session eval" in `rules/DESIGN_STANDARDS.md:40`).

**W2. Blocking findings must reproduce** - status: import now, subject to owner check.
- Changes: one line where triage is defined: a reviewer finding is blocking only when it carries a `cmd→result` or `file:line` that the coordinator re-opens and sees fail; otherwise it goes to the PR body as UNVERIFIED.
- Owner: `orchestrate/SKILL.md:53` (triage owner, "You triage each finding"). `agents/reviewer.md:19` already tags unverifiable claims UNVERIFIED, so the gap is the coordinator's triage, not the reviewer.
- Witness: `2026-11-07-pilot-skills-layer-eval.md:40-41` (one of 5 blocking findings false).
- Finish line: `orchestrate/SKILL.md` step 5 states the re-open condition; replay of the pilot's false finding through the new text leaves it non-blocking (UNVERIFIED until run).
- Does not touch the 2-round cap (`orchestrate/SKILL.md:53`); the 25-critic burst audit says the briefs were not read (`cost-audit:178`, per report), so cap enforcement is out of scope here.

**W3. Done-evidence at kickoff** - status: reject. `implementer-brief/SKILL.md:6,14` already requires behaviour, test and full-suite exit code; cite note `cursor-pstack-orchestrate-playbook.md:6`.

**W4. Different-family verifier** - status: park until a witness exists. Needs the cause of the 84% model substitution (`chore-re-measure-subagent-management`); until then a family claim cannot be checked.

**W5. Playbook per task type (bug-fix, feature, ...)** - status: park. Repro-first at test level is owned by `tdd` (`~/.agents/skills/tdd/SKILL.md:36`) and `orchestrate/SKILL.md:49`; only commit order is new, and no miss records it. Revisit when a bug fix ships without a red test in history.

### Skills

**S1. Owner per overlapping pstack skill** - status: import now (decision, no new file). See "Installed pstack skills" below.

### Framework

**F1. Claim labelling and distinct-family checks** - status: park. Labelling is covered (`reviewer.md:18-19`, `delegate-to-subagent/SKILL.md:13`); family check is W4.

### Scripts

**C1. Worktree audit as `bank` subcommand** - status: import now.
- Changes: new read-only command (working name `bank worktrees`), dependency-free Node under `bin/feature/`, listing each worktree with: commit-ahead count vs `origin/main`, merged state (`merge-base --is-ancestor` both directions per `rules/global/branch-compare-both-directions.md`), uncommitted count (`git status --porcelain`), claim state (`bank backlog` claim file), PR state via `gh` when present. Never deletes.
- Owner: `bin/feature/` (new file with test), registered in `bin/registry.mjs` and listed in `docs/map.md`.
- Witness: 15 non-main worktrees on 2026-11-08, 2 merged and removable.
- Finish line: `node bin/bank.mjs worktrees` on this repo prints the 2 merged worktrees above as merged and the dirty ones as dirty; the unit test passes in `node --test --test-reporter=dot bin/ adapters/ tools/`; `git worktree list` is identical before and after.
- Do not port `watch-pr` (Bun, `commander`; `rules/CODING_STANDARDS.md:5-6`) or `statechart` (needs Java and network).

**C2. Plan linter (`check-plan.mjs` style)** - status: park. No recorded plan-check miss; coordinator check at `orchestrate/SKILL.md:37` has no witness of failing.

### Philosophy

Owners (cite, never restate):
- `docs/spec/memory/README.md:9-17`: git files are truth; layer = folder = load mode; do not store what the repo shows.
- `protocol/protocol.md:15`: a rule needs a witness (recorded miss or user order).
- `rules/DESIGN_STANDARDS.md:23,26-27,45-46`: one owner per term; add a sentence only if it changes what the reader does; write the failing question first; check state, not words.
- `rules/CODING_STANDARDS.md:5-6,11`: no npm deps; one owner per invariant; machine-checkable rule gets a structure test.

Stances Luna lacks, each with its witness:
1. **A coordinator acts on a finding only after re-opening its evidence.** Witness: `pilot-skills-layer-eval.md:40-41`. Owner: W2's line in `orchestrate/SKILL.md`; no separate philosophy text.
2. **A missing result is a recorded gap, never a pass.** Witness: `subagent-stall-no-timeout.md:6-7`. Owner: W1's line in `delegate-to-subagent/SKILL.md`.

No other stance is adopted: both live in skills, so the philosophy docs gain nothing. Each stance has a witness; none is stated twice.

Rejected:
- **Never block on the human** (`poteto-mode/SKILL.md:90` region): conflicts with `rules/global/hold-until-go-ahead.md` and the ask-before gates in `orchestrate/SKILL.md:54`.
- **Nobody grades their own work:** no witness; Luna's reviewer is already a separate agent (`agents/reviewer.md:12`).
- **"Go deep first" / "the best spec is code" (`README.md:5,271`):** no witness; conflicts with Luna's proposal-then-plan flow (`orchestrate/SKILL.md:35`).
- **24 principle skills as a resident index:** `rules/DESIGN_STANDARDS.md:27` and the context budget (`rules/DESIGN_STANDARDS.md:28`); Luna's rules need a witness each (`protocol/protocol.md:15`).

## Installed pstack skills

Source of the 13: `~/.agents/.skill-lock.json` (all `cursor/plugins`, installed 2026-10-16 to 2026-10-18). Luna's own skill lists: `agent-skills/`, `~/bank/skills/global/`.
Default: keep a skill only when it has a Luna owner decision below; usage count (1-3 of 870 logs) is the user's figure, UNVERIFIED by this run.

| Skill | Overlaps | Decision |
|---|---|---|
| `how`, `why` | none in Luna's own skills | keep; `luna-bank:researcher` is the spawned counterpart, `how`/`why` stay the invoker owners |
| `arena`, `architect` | learned skill `redesign`, agent `luna-bank:thinker` | drop `architect`; keep `arena` for "N candidates, graft" which `redesign` and `thinker` do not do; owner of option-space opening stays `redesign` |
| `reflect` | `retro` (installed), `clean-rules`, `/curate` | drop `reflect`; owner of lessons into rules is `/curate` (`protocol/protocol.md:15`) |
| `teach`, `technical-writing` | `writing-for-agents` covers agent docs only | keep both; no Luna owner for human-facing writing |
| 6 `principle-*` (`prove-it-works`, `fix-root-causes`, `guard-the-context-window`, `laziness-protocol`, `redesign-from-first-principles`, `encode-lessons-in-structure`) | `redesign`, `guard-test-first`, guards, `check-cases-before-narrowing` | drop `redesign-from-first-principles` (owner `redesign`); the other 5 keep until the usage count is measured |

Dropping means removing the skill from `~/.agents/skills` by the user; no repo edit. Not executed by this proposal.

## Backlog items to create

Follow-ups; none created by this proposal.
- `chore`: "Stall and missing-report policy" - Intent: `delegate-to-subagent/SKILL.md` holds the W1 rules once; no copy in `orchestrate/`.
- `chore`: "Blocking findings re-opened before fix call" - Intent: `orchestrate/SKILL.md` step 5 states the re-open condition; the pilot's false finding replays non-blocking.
- `feat`: "bank worktrees audit command" - Intent: C1 finish line true, test green, `docs/map.md` lists it.
- `chore`: "Measure installed pstack skill usage" - Intent: a script counts invocations of the 13 skills across bank logs and reports per skill; decides keep or drop of the 5 `principle-*` left.
- `chore`: "Apply installed-skill keep/drop" - Intent: user-approved drops removed; `~/.claude/skills` has no dangling links.

## Unverified / open

- Whether the 2026-11-04 audit findings (84% model substitution, re-reads) still hold after guard and tool-cap work (report, UNVERIFIED).
- Whether W1 changes agent behaviour: needs a session eval before merge (`rules/DESIGN_STANDARDS.md:40`).
- Whether W2's owner is `orchestrate` step 5 alone or also `code-review` skill (not opened this run).
- `check-plan.mjs` and `watch-pr` contents beyond the report's reading; pstack `poteto-mode` routing was never run.
- The 1-3 of 870 log count for installed pstack skills.
- The pilot's blind-judge outcome (report: not read).

## Reversal conditions

- `chore-re-measure-subagent-management` shows the stall or model-substitution problem gone: drop W1's retry rule; keep the gap-not-pass line only if a missing report recurs.
- The re-measure shows a non-requested model serves most requests with measurable quality loss: reopen W4.
- A blind eval of `poteto-mode` routing (pstack `eval` playbook method, `playbooks/eval.md:5-23` per report) on 3 or more Luna tasks beats `orchestrate` on finish-line pass rate: reopen the broad port (option A) for the routing layer.
