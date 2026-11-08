# Research: pstack fan-out, prose and automation skills

- Date: 2026-11-08. Researcher: `luna-bank:researcher` (sonnet), read only, nothing run.
- Source: shallow clone of `cursor/plugins` at `/tmp/pstack-KxS9Sv/r/pstack` (temporary); paths below are relative to it.
- Spot-checked by main this run: `swarm/SKILL.md:37`, `arena/SKILL.md:16,28,32`, `figure-it-out/SKILL.md:42`, `reproduce-and-fix-issues/SKILL.md:163-170`.
  `unslop/SKILL.md` over-compression rule: the agent cited `:61`; main found rule 32 "Mannered prose" at `:61`, so the line number of the over-compression rule is UNVERIFIED.

ANSWER: All files are prompt-only markdown (no Bun/npm), tied to Cursor features to varying degrees, none with measured results.
The most portable ideas are the arena base-plus-graft procedure, the benny fail-closed safety contract with a trusted-marker handoff, the "twice through real UI, baseline vs patched" proof rule, and the single-writer coordinator rule.

## swarm (`skills/swarm/SKILL.md`)
- Mechanism: 4 phases Frame, Fan out, Aggregate, Report (:13-16).
  Frame fixes the done predicate, shape (slices, race, or mixed), and race rule `first pass|rank all|best-of` before spawning (:20-21).
  Workers are `generalPurpose` cloud background agents, spawned in one message (:27); briefs stand alone and return `PASS|ISSUES|BLOCKED` with evidence (:31).
  Aggregate drops a result lacking the SHAs and method its brief names, respawns once, and after a second miss records a gap that is not a pass (:37).
  One chat report: table, issue one-liners, gaps, race rule (:41). A dropped worker means N-1 and a note (:33). No state written to files.
- Needs: Cursor Task with `environment: "cloud"`, `cloud_base_branch` (:27-29); `pstack-models.mdc` model line (:22); poteto-mode (:22).
- Idea (inferred): a missing required slice or a result without proof is a gap, never a pass; the selection rule is declared before workers run.
- Evidence: none.

## arena (`skills/arena/SKILL.md`)
- Mechanism: 6 phases Frame, Fan out, Cross-judge, Pick, Graft, Verify (:9).
  Frame derives a 3-6 criterion rubric candidates never see (:16). Runners: at least 2 from the `arena runners` model line, with a family fallback (:17); each in its own worktree or `/tmp/arena-<slug>/candidate-<n>/` (:18).
  Candidates return the artifact plus a rationale naming rejected alternatives (:22).
  One readonly judge from a different model family than the parent scores per criterion and recommends a base; skipped if none available (:28).
  The parent reads all candidates end to end and scores per criterion; disagreement with the judge means bias or an ambiguous rubric (:32).
  Base choice favours extensibility and the smaller API (:34). Graft takes 1-2 things per loser, folded in by hand (:38).
  Convergence: ship the consensus, no graft; wild divergence: Phase A under-specified, re-run (:40). Verify failure goes back to Frame or Graft (:44).
  Output: one artifact plus a synthesis note (base, judge verdict, grafts with source, rejects, verification) (:48).
- Needs: Cursor Task `model` slugs, background runs, `pstack-models.mdc` (:17,:28).
- Idea (inferred): candidates see only the task, the grader holds the rubric; a cross-family judge runs beside the parent's own scoring and divergence is a rubric or frame bug, not something to average.
- Evidence: none.

## figure-it-out (`skills/figure-it-out/SKILL.md`)
- Frame (:15-23): falsifiable done predicate, quantified scope, rigor level as gates and artifacts, one checkpoint for a multi-hour run.
- Design (:25-34): atomic landable units, riskiest first; verification harness with a pre-change baseline built before the work; one-way-door decisions through `architect` (arena); parallelism only across seams, one worktree per worker; the phase list is what the human reviews.
- Loop (:36-42): each unit is a hypothesis, smallest change, measurement on the real artifact, keep or revert; delegated work paired with a judge; a gamed gate resets and hardens the contract; verdicts `VERIFIED|NOT VERIFIED|INCONCLUSIVE`, inconclusive is not a pass (:42).
- Audit trail via show-me-your-work, committed to the PR (:46); final check against the Phase A predicate; recurring corrections encoded as a lint or script (:50).
- Idea (inferred): the deliverable is the workflow itself, a reviewable phase list plus a row-per-step decision log; three-valued verdicts keep negatives visible.
- Evidence: none.

## no-comments + comment-sicko (`skills/no-comments/SKILL.md`, `agents/comment-sicko.md`)
- The skill spawns `comment-sicko` over the scope or the diff against `main` (:15-19); sicko deletes comments and reports only (comment-sicko.md:30-32).
  Keeps are an exhaustive list: legal, foreign constraints, prettier-ignore, public API docs, issue/RFC links (:14-20); doubt means delete (:22).
  A surprise in our own code is deleted and the symbol flagged `MUST KILL` for rename, extract or retype (:17); `IMPORTANT` comments trigger a `/how` or `/why` probe (:26).
- The parent audits (no-comments:20): rejects code edits, scope escapes, misstated reasons; reruns a rejected report once, a second rejection fails the run.
  Constraint comments get an offered lint/type/test encoding: approved, encode then delete; not approved, delete and report open (:23).
- Idea (inferred): a comment is a bug report on the code; the adversarial deleter cannot write code and is audited; prose constraints become enforcement or are dropped.
- Evidence: none.

## unslop (`skills/unslop/SKILL.md`)
- Single-agent rewrite against numbered pattern rules 3-33 with stable ids so other skills can cite them (:13); groups content, language, style, artifacts, filler, jargon, plain speech.
  Notable: em-dash ban (:31), banned metaphor nouns (:52), "say what it does, not how it feels" (:56), a rule against over-compressed symbol-speak (line UNVERIFIED, see header). Meaning and tone preserved (:9).
- Idea (inferred): a style lint as numbered, citable rules, two-sided (also pushes back on over-compression).
- Evidence: none.

## poteto-help (`skills/poteto-help/SKILL.md`, `references/prompting.md`, `references/recipes.md`)
- A router: for a help question it answers and hands over a prompt, it does not run the work (:9); work goes to poteto-mode (:11); unclear need gets one multiple-choice question (:17-23).
  Diagnoses environment state (missing model rule, no verify skill) (:25-29); skill-picker table with close-call disambiguation (:84-123); symptom-to-fix table (:159-170); reads the routed file before quoting it (:13).
- Prompting guide: state the goal and a pass/fail check, not the how (prompting.md:3-17); restate the problem before acting, prototype before planning (:21,:28-31); pre-answer stop points before stepping away (:38-45); steer by principle name (:47-51).
- Idea (inferred): a help skill that routes and hands the user a prompt instead of spending a run; diagnosis from filesystem state.
- Evidence: none.

## benny (`automations/benny/`)
- Packaging: dormant pack merged into `.cursor/automations/benny/`, user config kept outside the pack, install is a merge that never deletes (FOR_AGENTS:59-65; setup-benny:21-30); shared skills verified from a fresh agent (setup-benny:48-63); no automation until the user asks (FOR_AGENTS:83); 7 thread-safety checks before enabling (setup-benny:256-266).
- Triage (`triage-issue-reports/SKILL.md`): stops with no writes when config is missing (:11); freezes source coordinates (:30-42); traces cause via `how`/`why`, facts apart from hypotheses (:69-81); classifies (:83-91); tracker adapter contract with compensation (:112-140); dedupe levels (:158-163); ticket only if 7 conditions hold (:173-181); one reply ending with a `[benny:...]` marker, verified, cancelled on failure (:200-228).
- Repro (`reproduce-and-fix-issues/SKILL.md`): accepts a verdict only from the configured triage identity with exactly one marker (:58-78); stops if someone is fixing it (:84-95); switches to verify mode on an existing PR (:97-103); requires a 7-capability control adapter or `Blocked` (:126-142); reproduce = the symptom twice through real UI with a reset between plus a read-only state check (:163-181); read-only media reviewer confirms the evidence (:194-196); fix gate of 7 conditions (:226-238); workers read-only, only the coordinator posts (:17-22,:244-256); proof = same path twice on the patched build with before/after evidence (:269-282); draft PR only, never merge (:291).
  `references/verify-existing-fix.md`: statuses Confirmed, Insufficient fix, Inconclusive; no baseline means no claim (:47,:63-89).
- Ideas (inferred): fail-closed coordinates with preflight and post-verify on every external write; handoff by a strictly parsed marker from a trusted identity; two repros plus baseline-vs-patched; single writer, credential-free workers; pack separate from user config; "no baseline, no claim".
- Needs: Cursor Automations, Slack, a tracker adapter, an app control skill. No Bun/npm found.
- Evidence: none.

UNVERIFIED: referenced skills not read (poteto-mode, architect, interrogate, show-me-your-work, principle-*); production use; benny templates and `configuration.example.yaml`.
