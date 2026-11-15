# pstack analysis: research reports

Goal: analyse pstack skills/scripts/philosophy; propose improvements to Luna (workflow/orchestration, skills, framework, scripts, philosophy).

## Report 1: pstack repo (skills, scripts, orchestration)

ANSWER: pstack v0.15.36 is a prompt-only workflow plugin by Lauren Tan ("poteto") for Cursor, with a Claude Code adapter. It holds 54 skills, 2 agents, 23 playbooks, 3 script suites and a dormant Slack-bug automation pack. It has no hooks and no commands. One skill, `poteto-mode`, routes each task to a playbook, and the playbooks spawn subagents. I found no measured evidence that it works.

FINDINGS:
- **Inventory** - observed, `find` over the clone.
  - **Plugin manifests:** `pstack/.cursor-plugin/plugin.json:29-30` registers `./skills/` and `./agents/`. `pstack/plugin.json` is a second manifest. `pstack/hooks/` and `pstack/commands/` do not exist.
  - **Agents:** `agents/poteto-agent.md:1-9` is the delegate wrapper. It forces a read of `poteto-mode/SKILL.md` before any work. `agents/comment-sicko.md:1-32` is a read-only comment reviewer that reports `MUST KILL` flags.
  - **Skills (54), 4 groups:** the router is `poteto-mode`.
    - **Principles:** 24 `principle-*` leaf skills, each 9-34 lines.
    - **Fan-out and design:** `swarm`, `arena`, `interrogate`, `architect`, `figure-it-out`.
    - **Understanding and context:** `how`, `why`, `teach`, `recall`, `ketchup`, `ketchup-video`, `blast-radius`.
    - **Verification, tooling and style:**
      - `tdd`, `benchmark-checklist`, `no-comments`, `show-me-your-work`, `statechart`
      - `create-`/`maintain-verification-skill`, `create-`/`maintain-formal-verification-skill`
      - `reflect`, `correct`, `automate-me`, `setup-pstack`, `poteto-help`
      - `sharpen`, `bro`, `in-your-own-words`, `unslop`, `technical-writing`, `typescript-best-practices`, `make-bot-ui`
  - **Playbooks (23)** - `skills/poteto-mode/playbooks/*.md`, listed at `README.md:68-92`: investigation, bug-fix, perf-issue, hillclimb, runtime/trace-forensics, feature, refactoring, prototype, visual-parity, authoring-a-skill, eval, babysit, shipping, autonomous-run, orchestrate, autopilot-full, autopilot-stack, session-pickup, pause-safely, multi-phase-plan, worktree-cleanup, opening-a-pr.
  - **Benny pack:** `automations/benny/` holds 3 skills (triage-issue-reports, reproduce-and-fix-issues, setup-benny), templates and `FOR_AGENTS.md`. It is dormant, not registered as slash skills, Cursor-automations only (`README.md:285-287`).
  - **Docs:** `docs/guide/01..10` and `docs/harness/claude-code.md`.
- **Skill triggers** - observed.
  - Most skills set `disable-model-invocation: true` (`poteto-mode/SKILL.md:4`, `swarm`, `arena`, `interrogate`, `architect`, `how`, `why`, `tdd`, the principles), so they run only when invoked by name or routed by `poteto-mode`.
  - `setup-pstack` does not set it.
  - `README.md:47-49` says the user picks `/poteto-mode` at the start of a task.
- **Router (`poteto-mode`)** - observed, `SKILL.md:13-37,122-150`.
  - The first message restates the goal and the smallest expected change.
  - Triggers map to skills: `how` for nontrivial change, `architect` for code crossing a function boundary, `swarm` or `arena` for fan-out, `interrogate` for contested design, `unslop` for prose, `no-comments` before review, `benchmark-checklist` for numbers, the Babysit and Shipping playbooks for PRs.
  - It copies the matched playbook's steps verbatim into a todolist (`:124`).
  - Unmatched work goes to `figure-it-out`. Program-scale work goes to `orchestrate` (`:126`).
- **Orchestration model** - observed.
  - **Coordinator:** the chat that receives `/poteto-mode` owns the playbook, todos and every spawn. Delegates are `poteto-agent` and never run the playbook (`SKILL.md:94`).
  - **Spawn defaults:** background, file pointers, explicit model per role. Defaults are `grok-4.7-xhigh-fast` for code and `claude-opus-5-5-xhigh` for judgment (`:96`).
  - **Fresh vs resumed agents:** a fresh agent is the default. Resume only when state is costly to move (`:102`).
  - **Review of delegate work:** the coordinator reviews the diff and writes its own summary (`:100`). A second opinion is the same prompt on a different model.
  - **Model roles:** `/setup-pstack` writes per-role models to `~/.cursor/rules/pstack-models.mdc` (`setup-pstack/SKILL.md:6-40`). Claude Code maps this to `~/.claude/rules/pstack-models.md`, and non-Claude slugs fall back to the session model (`docs/harness/claude-code.md`).
  - **Orchestrate topology:** one owner per PR is the only writer of its branch. A fresh worker per task. A sub-coordinator only when one area has many workers, with a maximum of 3 levels and about 10 workers in flight. A verifier on a different model family per PR. Start with one unit before fanning out (`orchestrate.md:7-14`).
  - **Orchestrate supervision:** each kickoff names the evidence that proves the work is done. The coordinator reads the diff, not the summary. A stalled worker gets two retries by cause, then the unit is dropped (`:16-23`).
  - **State:** the todolist; a TSV decision log (`show-me-your-work`); a plan file with checkboxes validated by `check-plan.mjs`; `notes.md` plus a store in `orchestrate.md:5`; the PR itself.
  - **Autopilot-full:** owners build in parallel off trunk. A swarm that did not write the code verifies once at the code-ready head. A fresh verifier covers each later head. Green CI alone never authorizes a merge. An hourly `/loop` audits agents by their side effects (`autopilot-full.md:3-22`).
  - **Shipping:** one verifier per PR. Only the contiguous verified run from the root lands. `git patch-id` checks that a verdict still matches the head. Land bottom-up (`shipping.md:5-9`).
  - **Babysit:** four modes (`drive`, `background`, `threads-only`, `check`). Order is conflicts, then review threads, then CI. One CI retry only. Bugbot is triaged skeptically. It never merges (`babysit.md:7-21`).
  - **Failure handling:** `swarm` proceeds with N-1 after a dropout. A result missing its SHAs or method is respawned once, then recorded as a gap, not a pass (`swarm/SKILL.md:33-37`). Verdicts are VERIFIED, NOT VERIFIED or INCONCLUSIVE, and inconclusive is not a pass (`figure-it-out/SKILL.md:Phase C`).
- **Fan-out skills** - observed.
  - **`swarm`:** frame, fan out, aggregate, report. Workers are `generalPurpose`, cloud, background. Each reports `PASS`, `ISSUES` or `BLOCKED` with evidence (`swarm/SKILL.md:13-41`).
  - **`arena`:** frame with a 3-6 criterion rubric, fan out, cross-judge by a different model family, pick a base, graft, verify. Output is one artifact plus a synthesis note (`arena/SKILL.md:9-48`).
  - **`interrogate`:** reuses arena's runners. Adversaries must prove each finding by a run. Only findings that reproduce survive. It reports and does not fix (`interrogate/SKILL.md:7-31`).
  - **`architect`:** ground with `how` (plus `why` if redefining ownership), then `arena` with at least 2 structurally distinct candidates screened against `design-red-flags.md`. The human checkpoint is opt-in. The sketch is the contract, and a pattern of friction means scrapping it (`architect/SKILL.md:11-75`).
- **Understanding and learning skills** - observed.
  - **`how`:** read-only explorers on 2-4 angles, then one explainer. A simple question skips the explorers (`how/SKILL.md:13-40`).
  - **`why`:** discovers MCPs at run time and spawns one investigator per evidence category. A synthesizer follows `references/epistemics.md` (`why/SKILL.md`).
  - **`reflect`:** three reviewers (judgment, tooling, divergent), then a synthesizer. Output is Accepted/Rejected/Backlog. The user must approve before any edit and nothing is pushed (`reflect/SKILL.md:25-60`).
  - **`correct`:** group repeat mistakes into classes, then fix each at the highest level that works: architecture, types/lint/CI, tests, docs last. Keep a table pairing each rule with its enforcer (`correct/SKILL.md:12-32`).
  - **`show-me-your-work`:** a 6-column TSV log (ts, phase, decision, why, evidence, result) (`SKILL.md:6-40`).
- **Core playbooks** - observed.
  - **feature:** `how`, `architect`, a four-item throughput checkpoint, delegate, verify on the real surface, small ordered commits, then `interrogate` if contested (`feature.md:1-18`).
  - **bug-fix:** reproduce on the real surface, binary-search the cause, delegate the fix, verify on the same surface. The failing repro commit lands before the fix. "Belt-and-suspenders" changes without runtime evidence do not ship (`bug-fix.md:5-13`).
  - **autonomous-run:** a checkable exit predicate; the smallest change per iteration is kept only if the predicate advanced; log a row per iteration; a plateau is not a stop (`autonomous-run.md:5-11`).
  - **eval:** blinded candidates with a sanitized prompt and no meta words. A blinded judge on a different family. The tool-call chain is verified from transcripts (`eval.md:5-23`).
- **Scripts** - observed (`skills/poteto-mode/scripts/`, `skills/show-me-your-work/scripts/`, `skills/statechart/scripts/`).
  - **`watch-pr/`:**
    - TypeScript on Bun using `commander` (`package.json`). Entry is `watch-pr/watch-pr` (6 lines).
    - It polls GitHub through `gh` and returns a verdict and exit code. `types.ts` defines WAITING, ADVANCE, RETRY, STATUS, READY, COMPLETE and TIMEOUT, plus BLOCKER with exit codes 2, 3, 4, 6 and 7 (merge-conflicts, review-threads, failing-checks, merge-gate, status-query).
    - It has single, stack and queued-stack modes. Output is JSON, or `--pretty`.
    - It is the largest script (`policy.ts` 842 lines, `github.ts` 726) and has 4 test files.
  - **`bootstrap.ts`:** runs `bun install --frozen-lockfile` once, keyed by a hash of `package.json` and `bun.lock`, then re-execs (`:17-62`).
  - **`check-plan.mjs`:** a Node linter for `multi-phase-plan` files. It checks required sub-blocks, "Ten lanes" text, the verification-rule sentence and the perf items. It has a test file (`check-plan.mjs:5-35`).
  - **`worktree-audit.sh`:** a read-only classifier of git worktrees by size, merge state, uncommitted work and PR state. It never deletes (`:1-9`).
  - **`log.sh`:** appends a TSV row to the `show-me-your-work` decision log. It strips tabs and newlines and prefixes a `'` to cells starting with `= + - @` so spreadsheets do not execute them (`log.sh:19-41`).
  - **`statechart/`:** a TypeScript pipeline. It runs a TLA+ model through TLC (the model checker), then draws a Mermaid statechart. It marks states that break a rule and gives the shortest path to each (`statechart/SKILL.md:12-22`). TLC and Java install via mise on first run and need the network. It has a corpus, a differential test, a config fuzz test and a Java oracle under `scripts/test/`.
- **Philosophy** - observed.
  - **Stated thesis:** "if you want to go fast, go deep first", write less code of higher quality, and trust parallel agents because each one is rigorous (`README.md:5-9`).
  - **No planning skills:** "the best spec is code" (`README.md:271`).
  - **Nobody grades their own work:** verification is independent, on a different model or family (`orchestrate.md:13`, `autopilot-full.md:3`, `arena` Phase C).
  - **Evidence over summary:** "Every claim carries its evidence or its label: measured, inferred, or guess" (`poteto-mode/SKILL.md:114`). Prove against the real artifact (`principle-prove-it-works`).
  - **Reversible work proceeds:** `principle-never-block-on-the-human`. "No is an acceptable answer" (`SKILL.md:90`).
  - **Encode structurally:** build lints and scripts, not more text (`principle-encode-lessons-in-structure`, `correct`).
  - **24 principles in 5 groups** (core, architecture, verification, delegation, meta). The inline index is at `poteto-mode/SKILL.md:39-80` and the leaf files are loaded on demand.
- **Evidence it works** - observed, limited.
  - **Claims:** the README's only support is the author's first-person claim "same skills i use every day" (`README.md:7`).
  - **Tests:** the CI workflow `validate-plugins.yml:30-34` runs a plugin schema check, a generated-tree check and `node --test pstack/skills/*/scripts/test/*.test.ts`. That covers scripts only, not skill behavior.
  - **Eval method:** the `eval` playbook defines a blinded method. I found no results of its use in the files I read.
  - **Cost:** I did not find benchmark or cost data.
  - **Colleague reports:** your colleagues' reports are outside the repo.
  - **Churn:** the version is 0.15.36.

UNVERIFIED:
- Whether `poteto-mode` routes tasks as described when run. I read only the prompts and ran none.
- Whether the `watch-pr` and `statechart` scripts work. I ran nothing and read only parts of the source.
- The contents of skills I only read the description of: `blast-radius`, `ketchup-video`, `recall`, `teach`, `sharpen`, `make-bot-ui`, `poteto-help`, the verification-skill generators, and the remaining 15 playbooks.
- The Benny skill bodies and `docs/guide/*` beyond what I grepped.
- Whether the 3-level and 10-worker limits and the model defaults were ever tuned from data. The files state them without data.
- The Cursor-only features (`/loop`, Cursor cloud agents, `cursor-team-kit` skills, bugbot) cannot run in Claude Code. `docs/harness/claude-code.md` says such steps are skipped with a note.

SOURCES: temp clone `/tmp/pstack.4NkvtB/repo/pstack` (shallow clone of `cursor/plugins`; nothing executed). Full file listing is in `/tmp/pstack-list.txt`. Files opened: `README.md`, both `plugin.json` files, `agents/*.md`, `skills/poteto-mode/SKILL.md`, playbooks (feature, bug-fix, babysit, shipping, orchestrate, autopilot-full, autonomous-run, eval, multi-phase-plan head), the SKILL.md of swarm, arena, interrogate, architect, how, why, reflect, correct, figure-it-out, show-me-your-work, statechart (head) and setup-pstack, three principle skills, `scripts/bootstrap.ts`, `check-plan.mjs` (head), `worktree-audit.sh` (head), `watch-pr/cli.ts` (head), `watch-pr/types.ts` (grep), `log.sh`, `docs/harness/claude-code.md`, `.github/workflows/validate-plugins.yml`, `automations/benny/README.md`.

## Report 2: pstack principles (article unfetchable, repo substitute)

ANSWER: The artifact could not be fetched. The substitute is the pstack repo, which states 24 named principles plus a "go deep first" stance. The artifact's own wording and order are unverified.

FINDINGS (all from substitutes, `/tmp/pstack-KxS9Sv/r/pstack/` = clone of https://github.com/cursor/plugins/tree/main/pstack):
- **Artifact fetch failed** - WebFetch returned only "Claude Artifact" and a user-generated-content notice, no principles text (JS shell) - observed. The `x.com/poteto/article/...` fallback returned HTTP 402 - observed. The principles below are therefore not in artifact order or wording.
- **Stance** - README:5 "if you want to go fast, go deep first."; README:7 "pstack helps you write less, but higher quality code."; README:9 "pstack gives you fearless parallelism." - observed.
- **How principles work** - `docs/guide/08-principles.md:3,5`: 24 principles, each a separate skill. `/poteto-mode` reads their index and names each applied principle plus the decision it changed (`skills/poteto-mode/SKILL.md:15`). "You use their names to steer." - observed.
- **Core (decide how much to build)** - SKILL.md:45-54: Laziness Protocol ("Bias to deletion and the smallest change that solves the problem"); Foundational Thinking (types first); Redesign from First Principles; Attack the Premise; Subtract Before You Add; Minimize Reader Load; Outcome-Oriented Execution; Experience First ("user delight over implementation convenience"); Exhaust the Design Space (2-3 prototypes); Build the Lever ("The tool is the artifact a reviewer reruns") - observed.
- **Architecture (where state and validation live)** - SKILL.md:58-63: Model the Domain; Boundary Discipline; Type System Discipline ("Make illegal states unrepresentable"); Make Operations Idempotent; Migrate Callers Then Delete Legacy APIs; Separate Before Serializing Shared State - observed.
- **Verification (what counts as proof)** - SKILL.md:67-71: Prove It Works ("not a proxy or 'it compiles'"); Fix Root Causes; Sequence Work into Verifiable Units; Test Behavior, Not Implementation; Explain the Number - observed.
- **Delegation and meta** - SKILL.md:75-80: Guard the Context Window; Never Block on the Human ("Proceed, present the result"); Encode Lessons in Structure ("same instruction a second time" becomes a lint, check or script) - observed.
- **Other stated stances** - SKILL.md:90 "No is an acceptable answer... candor over sycophancy"; SKILL.md:114 "Every claim carries its evidence or its label... Measured, inferred, or guess"; SKILL.md:100 "You own every subagent's work" - observed.
- **Workflow** - `docs/guide/02-poteto-mode.md:3,9-26` and README:98-102: prompt (goal, done check, proof wanted, known facts, constraints) → `/poteto-mode` restates the goal → reads the Principles section → matches 1 of 23 playbooks, copies its steps verbatim into the todo list (skips shown as `skip: <reason>`) → routes to skills (how, architect, swarm/arena, interrogate, tdd, benchmark-checklist) with subagents on role-assigned models → verify against the real artifact → opening-a-PR playbook ends every playbook → unslopped reply. For long or overnight runs, `figure-it-out` plus a `show-me-your-work` TSV decision log (07-overnight.md:60) - observed.
- **Measured results** - None. `grep` of README and guide found no benchmark or outcome figures. The only number is "40%" in a sample prompt (`10-recipes-and-pitfalls.md:98`), which is illustrative. Colleagues' "works well" is not documented. - observed.

UNVERIFIED: the artifact's wording, order and any quotes or results unique to it. daily.dev reports "21 principles" against the repo's 24; I did not open that page. The `x.com/poteto/status/2059870196559700428` post that adds Build the Lever appeared only in the search snippet.

SOURCES: https://claude.ai/artifact/JNBnuspjGxGw3vW1k9sMiY (empty shell); https://x.com/poteto/article/2058975157503570132 (402); /tmp/pstack-KxS9Sv/r/pstack/{README.md, docs/guide/02,06,07,08,10, skills/poteto-mode/SKILL.md}; WebSearch "pstack cursor plugins principles poteto".

## Report 3: Luna current system

ANSWER: Luna is a Node CLI plus hooks that load a markdown "bank" (git repo) into each session. Its workflow layer is a skill-driven orchestrator that delegates edits to subagents and gates them on tests and review. The strongest evidence is for the bank mechanics, which are covered by unit tests, an eval and `bank check`. The orchestration evidence is audits, one pilot and a smoke, with no measured success rate.

FINDINGS:
- **Inventory, orchestration skills** (observed: `ls agent-skills/*/`, `docs/map.md:73`) - `orchestrate` (coordinator loop), `auto-mode` (unattended idea-to-PR), `writing-plans` (plans), `implementer-brief`, `delegate-to-subagent`, `pick-model` (band table), `pr` (PR body). All under `/Users/than.an/workspace/luna-bank-framework/agent-skills/orchestration/`. `~/.claude/skills/{auto-mode,orchestrate}` are symlinks into the repo. `wayfinder` and `grilling` link to `~/.agents/skills/` and are not in the repo (`ls -l`). Wayfinder charts a decision-ticket map on the issue tracker (`wayfinder/SKILL.md:6-8`). Grilling is a round-based interview over a design tree (`grilling/SKILL.md:6-8`).
- **Inventory, user-invoked skills** (observed: `ls`) - `curate`, `log`, `handoff`, `overview`, `map`, `changelog`, `clean-rules`, `define-concept`, `session-analysis`, `warm-up`. `curate` has 3 agents (extractor, writer, drafter). Bank-side learned skills (16 in `~/bank/skills/global`): `settle-decision`, `redesign`, `ready-to-merge-claim`, `guard-test-first` and others.
- **Inventory, agents** (observed: `agents/*.md`) - `implementer` (edits only the files its brief lists, TDD, commits), `reviewer`, `thinker` (approach choice), `researcher` (read-only facts). Claude Code reaches them as `luna-bank:<name>`.
- **Inventory, CLI, hooks, adapters** (observed: `docs/map.md:25-52,149-164`) - `bank` commands: `check, context, backlog, curate, recent, search, sync, skills-sync, setup, uninstall, ui, log-stub, log-sweep, log-close, guard, context-check, git-guard`. Hook events: SessionStart, UserPromptSubmit, Stop, PreToolUse, PostToolUse, PreCompact, SubagentStart, SessionEnd (`hooks/hooks.json`). Adapters for opencode and pi. 4 global guards in `~/bank/guards/global`: `pull-main`, `tool-call-inject`, `tool-cap-warn`, `tool-cap-block`. Protocol files: `protocol/{protocol,glossary,backlog,guard,handoff,knowledge,log,rule-skill}.md`. 38 ADR-numbered docs, 7 present (0032-0038). Five bank layers: Rules, Knowledge, Skills, Work, Guards (`map.md:57`).
- **Orchestration model** (observed: `orchestrate/SKILL.md:7-56`, `auto-mode/SKILL.md`, `pick-model/SKILL.md`)
  - Coordination: main coordinates and "edits, even <20 lines, go to subagents" (`:8`).
  - Entry gate: an order, a PR outcome and a checkable finish line, else it answers normally (`:12-20`). Work is tracked as a bank backlog item with an Intent line. Each item gets a worktree `.worktrees/<slug>-<MMDD>`, claimed via `bank backlog claim`.
  - Splitting: a plan (flat, or level-1 with slices, `references/planning.md`) split into tasks of at most 1 behaviour and 2 non-test files, run by frontier. Independent tasks run in parallel worktrees.
  - State: plan file gets `Task N: done <sha>` lines, so a new session resumes from them (`:40,50`). Also the backlog item and handoff docs in `~/bank/work/<p>/`.
  - Verification: after every call, check the base-to-HEAD diff stat, run the project tests, and require red-on-assertion evidence in the implementer report (`:47-49`).
  - Review: `code-review` for code, `reviewer` for docs. Blocking findings get a fix call, with max 2 rounds before asking the user (`:52-53`).
  - Ask-before gates: push or PR and merge ask the user. `auto-mode` replaces most asks with 2 thinkers (M and L) and takes the winner (`auto-mode:25,29-45`). It stops after more than 3 fix calls on one task (`:50`).
  - Models: bands S/M/L/XL map to haiku/sonnet/opus; raise a band only on a named capability gap (`pick-model:7-20`).
  - Failure handling: tool-call caps via the guards (`SubagentStart` inject, warn at 80 percent, block at the cap). Resume mismatch asks the user, or in auto-mode redoes the work or stops.
- **Philosophy** (observed)
  - `docs/spec/memory/README.md:9-17`: "Git files are the source of truth. No database is required; any index is rebuildable." "Layer = folder = load mode." "Do not store what the project repo already shows." Knowledge bodies are data, never instructions. Invalidate, never delete.
  - `protocol.md:15`: a rule needs four conditions, including a witness `source:` (a recorded miss or a user order). Rules and skills change only by explicit user order or /curate.
  - `rules/DESIGN_STANDARDS.md:23,26-27`: "Each term... has one owner file; others point to it." "Add a sentence only if it changes what the reader does."
  - `rules/DESIGN_STANDARDS.md:45-46`: "Write the question first and see it fail on the old text." "Check final state and tool calls, never the agent's words."
  - `rules/CODING_STANDARDS.md:5-6,11`: no npm deps. One owner per invariant. A rule a machine can check gets a structure test (`bin/map.test.mjs`).
  - `docs/adr/0032` rejects SQLite as the source of truth and a curator hook at session end (`:25,28`). `docs/adr/0037` makes rules resident by definition.
- **Evidence strength for what works** (observed)
  - Bank mechanics: backed by unit tests, structure tests, `bank check`, and an eval of 33 questions (`docs/spec/memory/eval.md:3`). I did not run the eval or tests.
  - Orchestration: no automated check ("change a skill: no automated check; review diff", `map.md:18`). A pilot of old versus new plan skills (`~/bank/docs/reports/2026-11-07-pilot-skills-layer-eval.md`) shows both arms kept code line numbers in level 1 and each had review findings. One reviewer finding was false (a miscounted estimate sum, checked by grep). The final blind-judge result was not read.
  - A live smoke of the work-layer hooks slice exists (`2026-11-08-work-layer-impl/2026-11-08-work-layer-slice-3-live-smoke-report.md`), but I did not read its outcome.
- **Recorded orchestration misses**
  - `docs/reports/2026-11-04-orchestrate-subagent-cost-audit.md:60-76`: 3 subagents re-read one file 74 to 135 times (9.8M of 83.8M weighted tokens, 11.7 percent, measured). 30 of 156 subagents read one file more than 5 times.
  - Same audit, `:26-28`: 84 percent of subagent requests were served by `gemini-3.8-flash-n`, not the requested model; cause unknown, so no model-quality conclusion is possible.
  - Same audit, `:90-95`: the user ordered review "until no high/medium" and got 6 review bursts, 25 critics and 6.3M weighted tokens. The skill's cap is 2 rounds. Briefs were not read in that audit (`:178`).
  - `docs/reports/2026-11-01-orchestrate-planner-output-cap-report.md:1-14`: a planner died at the 32000 output-token cap after about 44 minutes (the report's own figure, not re-measured), with no plan written. A skeleton-then-expand workaround worked. The report's proposed skill edit was not checked here.
  - Bank notes via `bank search`: `knowledge/global/subagent-stall-no-timeout.md` (requests stalled about 3 hours, no timeout) and `claude-code-subagent-limit-20.md` (35 parallel extractors failed at a limit of 20). I read only the search summaries.
  - `docs/reports/2026-11-07-jev-system-one-refit.md:8-14`: verdict "Not yet", because no site has a measured miss rate or cost pain. This is a classifier report, not an orchestration miss.
  - Open backlog item `chore-re-measure-subagent-management` (from `bank backlog list`).
  - Also not checked: a bank note `knowledge/global/cursor-pstack-orchestrate-playbook.md` appeared in search results. It may hold pstack facts, and I did not open it.

UNVERIFIED: whether the cost-audit findings (written 2026-11-04) still hold after the later guard and tool-cap work (2026-11-05 to 07). The content of `2026-11-07-memory-system-ideas`, which I did not find under that name (closest: `docs/reports/2026-11-04-memory-systems-mechanics-report.md`, `docs/reports/2026-11-07-episodic-recall-ideas-report.md`, neither opened). Outcome of the pilot's blind judge and of the slice-3 smoke. `rules/` and `docs/spec/memory/` beyond the README were skimmed only.

SOURCES: `/Users/than.an/workspace/luna-bank-framework/{docs/map.md, agent-skills/orchestration/{orchestrate,auto-mode,pick-model}/SKILL.md, agent-skills/orchestration/orchestrate/references/planning.md, agents/implementer.md, protocol/protocol.md, rules/{DESIGN,CODING}_STANDARDS.md, docs/spec/memory/{README,eval,guards}.md, docs/adr/0032-memory-bank.md, docs/reports/2026-11-07-jev-system-one-refit.md}`; `~/bank/guards/global/*/GUARD.md`; `~/bank/work/luna-bank-framework/docs/{2026-11-04-orchestrate-subagent-cost-audit,2026-11-01-orchestrate-planner-output-cap-report,2026-11-07-pilot-skills-layer-eval,2026-11-08-work-layer-slice-3-live-smoke-report}.md`; `~/.agents/skills/{wayfinder,grilling}/SKILL.md`; `bank search` output.

Round 2 (2026-11-08): user widened the goal to an overall view of improving Luna (memory, orchestration, verification, others); philosophy like protocol/glossary.

## Report 4: pstack mapped to Luna areas (memory, orchestration, verification)

ANSWER: pstack covers all three areas, almost entirely as markdown skills and playbooks run by prompt. Its only runnable code is helper scripts. I found no measured effectiveness data anywhere in the files I opened; every effectiveness statement is a claim in prose or the guide. This reads only the pieces you listed, and it does not repeat the earlier report.

FINDINGS (paths under `/tmp/pstack-KxS9Sv/r/pstack/skills/`, abbreviated `S/`; evidence is `seen in files` for every row because nothing is measured)

**Memory** (columns: component | path:line | mechanism | state | runs in Claude Code | deps)
- `recall` | `S/recall/SKILL.md:13-35` | Fans cheap subagents over chat transcripts, runs the `why` investigators over issues, PRs, chat and error tracking, and checks live state with `git`/`gh`. The brief has ≤5 capsule bullets, status-tagged threads, ≤5 problems and one next move. | Reads `~/.cursor/projects/<slug>/agent-transcripts/*.jsonl` (`:15`); writes nothing. | partial: workflow is portable, transcript path is Cursor-only | none
- `session-pickup` | `S/poteto-mode/playbooks/session-pickup.md:5-9` | Reads the prior trail (transcript, cloud-agent URL or branch) and treats it as authoritative. It diffs done against pending, routes to a playbook, and checks inherited claims on the real artifact. | transcript, git, todos | partial: Cursor transcript path and cloud-agent URL | none
- `pause-safely` | `S/poteto-mode/playbooks/pause-safely.md:3-8` | Stops at a safe boundary and commits a `wip:` commit. It writes a resume note to `/tmp/<slug>-resume.md`, or points at the decision log. Explicit trigger only. | git commit plus a temp file | yes (git and a file) | none
- `reflect` | `S/reflect/SKILL.md:13-69` | Three reviewers (judgment, tooling, divergent) read the active transcript. A synthesizer returns Accepted / Rejected / Backlog. Structural fixes move to Backlog. Nothing is applied without approval. | `.cursor/skills/` or `~/.cursor/skills/` copies; backlog goes to a tracker | partial: Cursor transcript path, Cursor `Task` tool and `pstack-models.mdc` model lines (`:21-29`), hands skill edits to Cursor's `create-skill` | none
- `correct` | `S/correct/SKILL.md:12-32` | Groups mistakes from commits, reverts and review comments into classes (a class needs 2 occurrences). Fixes each at the highest level that works: architecture, then types/lint, then test, then docs. Each check must fail on a real past mistake. | A rule-to-enforcer table in the agent instruction file | yes (repo-only, no Cursor calls) | none
- `automate-me` | `docs/guide/09-make-it-yours.md:13-21` | Mines your transcripts for repeated preferences and writes a personal mode skill. It can be re-run to update from history since the last edit. I did not open the skill file itself. | a mode skill | partial (transcripts) | none
- `ketchup` | `S/ketchup/SKILL.md:9-43` | Read-only catch-up on what changed in this chat since the user's last message. It lists the action items only the user can take, each with a pick and a risk. | none | yes (no Cursor-specific calls seen) | none
- `teach` | `S/teach/SKILL.md:7-21` | Runs `how` and `why` in parallel, then explains in plain language with a diagram series. Understanding only, no changes. | none | yes | none

**Orchestration**
- `multi-phase-plan` | `S/poteto-mode/playbooks/multi-phase-plan.md:3-153` | The plan is the deliverable. It is a checklist skeleton with one section per PR, each box tied to evidence. It names an execution playbook, a dependency graph, file boundaries, a review gate, and an hourly `/loop 1h` audit tick. The operator gives the go (`:34`). | A plan file under the agent store's `docs/`; `check-plan.mjs` checks it (`:10`) | partial: `/loop`, `poteto-agent` subagent type, `cursor-team-kit` control skills, cloud VMs | Node script (`check-plan.mjs`); the tools package uses Bun (`scripts/package.json`) |
- `autopilot-stack` | `S/poteto-mode/playbooks/autopilot-stack.md:5-6` | Autopilot-full without the merge. Stops at verified and hands over. A PR stacks only on a PR it builds on. Autopilot-full was not on my list; its mechanism comes from `docs/guide/07-overnight.md`. Its description there: one owner per PR from build to merge, a fresh verifier swarm checks the code-ready head, and no owner merges on its own verdict. | PR branches | partial (Cursor `/loop`, agents) | none |
- `opening-a-pr` | `S/poteto-mode/playbooks/opening-a-pr.md:5-32` | Works from a worktree and uses small ordered commits. PR sections: Why, What changed, Scope, Tradeoffs, Blast Radius, Verification. Opens PRs ready, never draft, and uses `gh` or `origin pr`. Babysit starts only after the whole stack exists. | git and GitHub | partial: `/deslop` and `/no-comments` come from `cursor-team-kit`, plus the built-in PR tool | none |
- `worktree-cleanup` | `S/poteto-mode/playbooks/worktree-cleanup.md:3-12` | Runs `worktree-audit.sh`, which is read-only and buckets each worktree. It cross-checks against pinned and active chats. `wip:N` pauses for a human before deletion. | git, disk | partial: chat-pinning check is Cursor-specific | bash |
- `hillclimb` | `S/poteto-mode/playbooks/hillclimb.md:3-21` | One change, one measurement, keep or revert, with a frozen harness. Attempts go to subagents. Decisions go in a gitignored `decision.tsv`. It pivots on a plateau. | `decision.tsv`, git commits | partial: default model `grok-4.7-xhigh-fast`, Cursor subagents | none |
- Unattended runs | `docs/guide/07-overnight.md:7-60` | The loop is: check finish condition, make the smallest change, verify, commit or discard, log. The contract has a goal, finish condition, permissions and an escape hatch. Cursor Projects hold a coordinator, and the dormant `automations/benny` pack handles Slack issue reports. | `decisions.tsv` | Cursor-only: `/loop`, Projects, cloud subagents | none |

**Verification**
- `show-me-your-work` | `S/show-me-your-work/SKILL.md:9-82` | Append-only TSV log with columns ts, phase, decision, why, evidence, result. At the end it audits rows against the transcript. A subagent on a different model family reviews the trail, and the reply ends with an "Attention" section. | `decisions.tsv` or `.audit/<slug>.tsv`; `scripts/log.sh` (bash) | partial: transcript path; the cross-model reviewer needs a second model family | bash |
- `blast-radius` | `S/blast-radius/SKILL.md:19-50` | Finds the one fact the change is safe because of and proves it by running real code. Confidence ladder: said so, line cited, walked through, ran it, reproduced in the app. Unproven facts are labelled so. | a script and the writeup | yes | none |
- `benchmark-checklist` | `S/benchmark-checklist/SKILL.md:14-39` | Seven questions: limiter, tuning, physical limits, errors, reproduction (≥5 alternating runs, median and range), end-to-end relevance, did-it-happen. Verdicts: faster / slower / none / inconclusive. | a notes file | yes | none |
- `create-verification-skill` | `S/create-verification-skill/SKILL.md:9-44` | Interviews the repo and writes `.cursor/skills/verify-<app>/` with Launch, Doctor, Drive, Evidence, Cleanup and Helpers sections plus a `features/` map. It must run once end to end before handoff. | project-local skill dir | partial: writes under `.cursor/skills/`; the guide names `control-ui` and `control-cli` from `cursor-team-kit` | none |
- `maintain-verification-skill` | `S/maintain-verification-skill/SKILL.md:14-39` | One read-only subagent per feature file, then a mandatory live pass. Outcome is clean, changed (one PR) or blocked. It never edits product code. | PR of map fixes | partial (same `.cursor` path, subagents) | none |
- `create-formal-verification-skill` | `S/create-formal-verification-skill/SKILL.md:11-43` | Picks a target property from the code and chooses a tool (TLA+ by default for ordering bugs). The property must fail on a broken variant. It records code coverage with a sync commit, and the generated skill must catch a scratch break. | project-local skill | partial: writes project-local skill; the TLA+ runner is `statechart` | TLA+/TLC; Java and TLC installed via mise on first run (`S/statechart/SKILL.md:21`) |
- `statechart` | `S/statechart/SKILL.md:16-21` | Runs TLC on a TLA+ spec and draws a Mermaid chart with the shortest path to each rule violation. | `--out DIR` (`tlc.out`, chart) | likely yes, but the CLI is TypeScript and the runtime is unstated; unconfirmed | Java, mise, network; TypeScript with fast-check |
- Playbooks in this area | `S/poteto-mode/playbooks/refactoring.md:7-12`, `perf-issue.md:3-25` | `refactoring` pins behavior with a characterization test first and proves equivalence on the real artifact. `perf-issue` takes a baseline trace, applies the seven performance mantras in order, vets numbers with `benchmark-checklist`, and parses artifacts into sqlite. | trace artifacts | partial | none |
- Shipping verification | `multi-phase-plan.md:13,65-66` | A PR counts as verified only when its unit, live and perf boxes are all checked. Ten live lanes run on cloud VMs at the PR head, one lane against trunk. A full swarm runs once per code-ready head, and the judging agent is never the author. | screenshots in `/tmp/swarm-<pr>/` | Cursor-only: cloud VMs, `control-*` skills | none |
- Eval | `docs/guide/09-make-it-yours.md:90` | The Eval playbook uses blind candidates on sanitized tasks to avoid the observer effect. I did not open `eval.md`. | outputs | partial | none |

**Other / fits no area**
- Prompt-quality and design-exploration tools: `sharpen` (`S/sharpen/SKILL.md:7-15`) asks four deepening questions, then rewrites the prompt. `prototype` (`S/poteto-mode/playbooks/prototype.md:3-14`) builds throwaway variants behind one switcher to settle a design decision. `investigation` (`S/poteto-mode/playbooks/investigation.md:5-12`) is read-only and routes through `how` and `why`. `trace-forensics` (`S/poteto-mode/playbooks/trace-forensics.md:5-13`) dumps an artifact into sqlite and maps the hot frame to source. I name this area "Design and discovery" (a new area). It includes `authoring-a-skill` (`:5-10`) and `poteto-help` (`S/poteto-help/SKILL.md:7-25`), which is a router with a setup branch. `S/poteto-help/SKILL.md` reads as a help router, not a component of any area.
- Steering vocabulary: the `principle-*` skills (24 named skills, `docs/guide/08-principles.md`) are used mid-task and cited by the playbooks. They fit no single area. I opened only their citations, not the skill bodies.

UNVERIFIED
- Whether any component was tested or measured: I found only unit tests for statechart (`S/statechart/scripts/test/*.test.ts`) and for the tools package. A grep for benchmark, win-rate and eval-result terms in README and `docs/guide` turned up how-to text only.
- The `eval`, `babysit`, `shipping`, `swarm`, `autopilot-full`, `orchestrate` and `figure-it-out` bodies, plus the `principle-*` bodies, were not opened.
- Which of `/loop`, `Task` or `control-*` have Claude Code equivalents: the files name only Cursor's tools.
- `statechart` and `watch-pr` runtime requirements beyond `scripts/package.json`.

SOURCES: `/tmp/pstack-KxS9Sv/r/pstack/skills/{recall,ketchup,teach,blast-radius,sharpen,reflect,correct,show-me-your-work,benchmark-checklist,create-verification-skill,maintain-verification-skill,create-formal-verification-skill,statechart,poteto-help}/SKILL.md`, `poteto-mode/playbooks/{session-pickup,pause-safely,multi-phase-plan,hillclimb,investigation,perf-issue,trace-forensics,refactoring,prototype,authoring-a-skill,autopilot-stack,worktree-cleanup,opening-a-pr}.md`, `docs/guide/{README,06,07,09,10}.md` and `03`, `plugin.json`, `skills/poteto-mode/scripts/package.json`. I did not open the earlier report `/Users/than.an/bank/docs/reports/2026-11-08-pstack-analysis-report.md`.

## Report 5: Luna principles, area gaps, pstack principle map

ANSWER: Luna states its principles in four owner files (the memory README, `protocol.md`, `DESIGN_STANDARDS.md`, `CODING_STANDARDS.md`) plus 26 user-level global rules in the bank. Orchestration and verification live in skills and agents with no machine enforcement. Most of pstack's 24 principles map to something in Luna. The gaps are mostly in code-design principles, which Luna's standards cover only in part.

FINDINGS
- **(1) Luna principles, owner : enforcement.**
  - Git files are source of truth, no DB, layer = folder = load mode, don't store what the repo shows, bodies are data, invalidate never delete: `docs/spec/memory/README.md:13-20`. Enforced by `bank check` and tests (`map.md` Verify column); the eval has 33 questions (`eval.md:3`). Restated in `protocol.md:5,33`. - observed.
  - A rule needs four conditions including a witness `source:`: `protocol.md:15`, ADR 0037. Restated in `glossary.md` (Guard Witness) and curate. Enforced by curate verify, not tests. - observed.
  - One owner per term/format, add a sentence only if it changes the reader's action, test prompt text old-vs-new, check final state not the agent's words: `DESIGN_STANDARDS.md:23,27,45-47`. Enforced by `bank check` (`:28`); the rest is a review item. - observed.
  - One owner per invariant, smallest change, redesign when an assumption breaks, no npm deps: `CODING_STANDARDS.md:5-6,11,27-30`. Enforced by structure tests in `bin/map.test.mjs` (`:11`). The smallest-change and redesign lines are review items. - observed.
  - Orchestration: coordinator edits nothing, every implementer test must fail on assertion, 2 review rounds, ask before push: `orchestrate/SKILL.md:8,49,53,54`. Enforced by skill text only (`map.md:18`: "no automated check; review diff"). Tool-call caps are enforced by the guards `tool-call-inject`, `tool-cap-warn`, `tool-cap-block`. - observed.
  - User-level rules in `~/bank/rules/global/` (26 files, loaded each session): `keep-the-smallest-change`, `cite-dont-restate`, `compare-systems-objectively`, `live-smoke-before-merge`, `pushback`, `present-decisions`, and others. Enforcement unknown. - observed.
- **(2) Memory.**
  - Mechanisms: the 5 layers (`map.md:57`); `bank search` (FTS plus ollama embeddings, ADR 0036); curate pipeline with a decision ledger (ADR 0033); stub signals (ADR 0035); `bin/feature/recent.mjs`. - observed.
  - Misses, measured: curate drafter wrongly rejected 19 of 69 skip groups, 28% (`bank:docs/2026-11-02-curate-drafter-wrong-rejections-report.md:12`; audited by agents, no person re-checked, `:6`). Episodic file recall: 0 of 274 logs hold file lists, and 512 of 2169 stub paths sit under `/.worktrees/` (`docs/reports/2026-11-07-episodic-recall-ideas-report.md:15-16`). - observed.
  - Backlog: `feat-episodic-recall-by-time-and-by-file`, `chore-memory-system-ideas-report`, `chore-derive-entities-section-in-html`, `background-curate-outside-the-main-session` (parked). Work-layer slices 1-6 are in flight. - observed.
- **(2) Orchestration.**
  - Mechanisms: `orchestrate` and `auto-mode`, `writing-plans`, `implementer-brief`, `delegate-to-subagent`, `pick-model`, `pr` (all under `agent-skills/orchestration/`); agents `implementer`, `reviewer`, `thinker`, `researcher`; guards for tool-call caps. - observed.
  - Misses, measured: 3 subagents re-read one file 74-135 times, 11.7% of weighted tokens; review ran past the 2-round cap (6 bursts, 6.3M tokens) (`bank:docs/2026-11-04-orchestrate-subagent-cost-audit.md:60-76,90-95`). Planner died at the output cap after about 44 minutes, the report's own figure (`docs/reports/2026-11-01-orchestrate-planner-output-cap-report.md:1-14`). - observed.
  - Misses, not measured: 84% of requests served by a substituted model, cause unknown (audit `:26-28`); stalls of about 3 hours and a 20-parallel limit, known only from `bank search` summaries. - observed.
  - Backlog: `chore-re-measure-subagent-management`, `feat-orca-dispatch-skill-smoke`, `chore-work-layer-slice-4-prompts`, `chore-work-layer-slice-5-wayfinder`. - observed.
- **(2) Verification.**
  - Mechanisms: `orchestrate` step 4 (diff stat, project tests, red-on-assertion evidence) and step 5 (`code-review` or `reviewer`); `agents/reviewer.md:7-8,16` ("You did not write it", evidence tags, inventory of dropped outputs); `agents/researcher.md` evidence tags; `agents/implementer.md` runs one live path before done; `DESIGN_STANDARDS.md:30-49` test ladder; bank skills `ready-to-merge-claim`, `guard-test-first`, `review-by-probing`, `agent-reported-metrics`. - observed.
  - Misses, measured: the spec-test audit lists dead or missing tests (e.g. `adapters/pi/bank.test.mjs:172` dead skip, no structure test for several hooks.json entries) (`bank:docs/2026-11-01-spec-test-alignment-audit.md:109,122`). Eval 85/90 with curate-1 at 0/3 and no control run (`docs/reports/2026-10-25-orchestrate-session-review-audit.md:15-16`). - observed.
  - Misses, not measured: the pilot of old versus new plan skills is a single run per arm, "a trend, not a measurement" (`docs/reports/2026-11-07-pilot-skills-layer-eval.md:65`); no automated check for skill text (`map.md:18`). - observed.
- **(2) Other areas.** Tooling and guards: `protocol/guard.md`, `docs/spec/memory/guards.md`, 4 global guards. Learning loop: curate, rules and skills layers, `clean-rules`, `session-analysis`. No separate backlog items beyond the ones above. - observed.
- **(3) pstack → Luna** (pstack descriptions from `skills/principle-*/SKILL.md` frontmatter and `poteto-mode/SKILL.md:45-80`). Luna owners are cited in section (1).
  - **Same:** Laziness Protocol (`CODING_STANDARDS.md:27` and the global `keep-the-smallest-change` rule); Redesign from First Principles (`CODING_STANDARDS.md:28-29`); Encode Lessons in Structure (`CODING_STANDARDS.md:11`, plus guards that turn a recorded miss into a check); Guard the Context Window (`orchestrate/SKILL.md:7-8`, `CONTEXT_WARN` budget at `DESIGN_STANDARDS.md:28`); Prove It Works (`implementer.md` live-run line, `reviewer.md`, the `ready-to-merge-claim` skill); "every claim carries its evidence label" (`researcher.md:11`, `delegate-to-subagent/SKILL.md:13`, `reviewer.md` tags). - observed.
  - **Extends a Luna principle:** Fix Root Causes (Luna's `systematic-debugging` skill and the protocol's "debug landed a root cause" step at `protocol.md:35`); Sequence Verifiable Units (`orchestrate` task cap of one behaviour and two files, `:37`, plus verify after every call, `:47`); Test Behavior (`DESIGN_STANDARDS.md:46` says to check final state and tool calls, which is behaviour-level for prompts, not for code tests); Explain the Number (`CODING_STANDARDS` has none, but the researcher's "a figure comes only from a command you ran" at `researcher.md:12` and the `agent-reported-metrics` skill cover part); Separate Before Serializing (parallel tasks each get their own worktree, `orchestrate:39`); Build the Lever (the `/handoff` and curate scripts, no stated principle); Migrate Callers Then Delete Legacy APIs (partly: the global rule `check-live-callers-before-back-compat`); Boundary Discipline (`CODING_STANDARDS.md:16` process boundary and `:8` fail-open versus reported errors, which are code-structure analogues); Make Operations Idempotent (curate rerun is refused by `committed.txt`, `map.md:153`, with no stated principle); Never Block on the Human (the opposite default is stated: ask before push and merge, `orchestrate:54`; `auto-mode` replaces asks with two thinkers, `auto-mode:25`). - inferred (principle bodies not read in full).
  - **New to Luna (no matching principle found):** Type System Discipline, Model the Domain (the glossary models bank terms but no code-modelling principle exists), Foundational Thinking, Subtract Before You Add, Minimize Reader Load (partial: DESIGN_STANDARDS:27 for prompts), Outcome-Oriented Execution, Experience First, Exhaust the Design Space (partial: `arena` and `redesign` skills, two-thinker step), Attack the Premise (partial: the `redesign` skill). - inferred.
  - **Stances:** "No is an acceptable answer" ↔ global `pushback.md` (re-check facts, state disagreement once, then follow the user); "you own every subagent's work" ↔ `orchestrate:47-53` (verify and triage each report) plus `reviewer.md:7`; "nobody grades own work" is not a phrase in the pstack files I grepped; the nearest are `poteto-mode/SKILL.md:100` (second opinion from a different model) and `docs/guide/04-design.md:31` (a judge from a different model family). Luna's analogue is a separate `reviewer` agent and the two-thinker rule on different models. - observed/inferred.
  - **Conflicts:** `orchestrate:54` asks the user before push or PR, against pstack "Never block on the human" (reversible work only). pstack's `watch-pr` uses Bun plus `commander`, against `CODING_STANDARDS.md:5-6` (from `docs/proposals/2026-11-08-pstack-gap-import.md`, not re-checked against the pstack repo). pstack's 23 playbooks versus Luna's "rule needs a recorded miss" (`protocol.md:15`) is a difference in admission standard, not a direct conflict. - observed/inferred.

UNVERIFIED: the bodies of most of the 24 pstack principle files (mapped from descriptions only); `~/bank/rules/global/*.md` enforcement; whether the cost-audit figures (written 2026-11-04) still hold after later guard work; no outcome figures were found for pstack (none documented, per Report 2); the bank skills and the glossary were read by title or head only.

SOURCES: `docs/spec/memory/README.md`, `protocol/{protocol,glossary}.md`, `rules/{DESIGN,CODING}_STANDARDS.md`, `docs/map.md`, `agents/*.md`, `agent-skills/orchestration/{orchestrate,delegate-to-subagent}/SKILL.md`, `docs/adr/0033-0037`, `docs/proposals/2026-11-08-pstack-gap-import.md`, `bank backlog list`, `/Users/than.an/bank/work/luna-bank-framework/docs/` (pstack report, cost audit, spec-test audit, episodic recall, curate rejections, pilot), `/Users/than.an/bank/rules/global/` (listing), `/tmp/pstack-KxS9Sv/r/pstack/{README.md,skills/poteto-mode/SKILL.md,skills/principle-*/SKILL.md,docs/guide/04-design.md}`

## Decision

Date 2026-11-08. Proposal: `docs/proposals/2026-11-08-pstack-gap-import.md` (branch `pstack-gap-import-1108`) owns the per-item tables, finish lines and sizes; this section owns the choice and its reasons.

User goal (translated from Vietnamese): "The 5 areas were suggestions; I want an overall view of improving Luna, such as memory, orchestration, verification. Clear criteria? Philosophy is like protocol/glossary: see whether we can learn from pstack or extend the current areas."

**Winner: targeted adoption by area, judged by 5 steps.**
Per idea: (1) area (memory, orchestration, verification, philosophy, tooling); (2) value: fixes a recorded miss, adds a capability with a concrete Luna situation, or extends an owner; (3) fit: works on Claude Code and opencode, no npm deps, no second owner of an existing term; (4) evidence: measured, seen in files, or claimed; (5) verdict adopt / adapt / park / reject, with a finish line checkable true or false (red before, green after) and a size.
Reason: pstack has no measured result and the colleagues' report is anecdotal, so each import must stand on a Luna witness or a cheap checkable edit.

### Decision rule applied (auto mode)
Both thinkers agree: take it. They differ: take the smaller change and record the disagreement.

### Agreed items and picks
| Item | Pick | Owner |
|-|-|-|
| Principles owner doc with enforcer column | adopt, on-demand doc | new `docs/principles.md` |
| Worktree audit, read-only | adopt | new `bin/feature/` module + `bin/cmd/worktrees.mjs` |
| `correct` ladder | smaller form: enforcer column in the principles doc; the curate-drafter "guard or test candidate" outcome parks (finish line needs live curate-roles runs at 2 of 3, not cheap) | `docs/principles.md` |
| Eval blinding | adapt: one README rule plus renaming the `bankeval-` prefix (`eval/run.mjs:129`, the candidate's cwd sits under it, `:116`) | `eval/README.md` |
| Missing or INCONCLUSIVE result is a gap, not a pass | adapt, one-line form (opus), not three new verdicts in `agents/reviewer.md` (sonnet); `reviewer.md` already has APPROVE / CHANGES / REJECT | `agent-skills/orchestration/delegate-to-subagent/SKILL.md` "Using the report" |
| Stall give-up rule | adopt (W1 of the old proposal, 6 review rounds) | `delegate-to-subagent/SKILL.md` |

### Per-item picks on the differing items
| Item | Said by | Pick | Why |
|-|-|-|-|
| Explain the Number + noise floor | opus adapt | adopt, one line | doc edit, grep checkable; witnesses in this report (eval 85/90 without control, single-run pilot) |
| Patch-id verdict-to-head line | opus adapt | adopt, one line | skill edit, grep checkable; witness: `orchestrate` step 6 merges `origin/main` after the step-5 review |
| Plan linter `bank plan check` | opus adapt | park | size M, no recorded plan-check miss, hand check exists at `orchestrate/SKILL.md:37` |
| Different-family verifier | sonnet adapt, opus park | park | open fact: 84% model substitution unexplained |
| Auto-mode decision log TSV | sonnet adapt | park | size M, no witness |
| Session-pickup verify-inherited-claims | sonnet adapt, opus reject | park | `orchestrate/SKILL.md:40` resume already checks plan shas; handoff template not shown to miss |
| Blast-radius ladder citation | sonnet adapt, opus park | park | no recorded miss |
| `poteto-mode` router, playbooks | both | park until a blind eval | second router next to `orchestrate`, claimed only |
| Babysit playbook | both | park | repo has no `.github/workflows` on `origin/main` (0 files found), CI half has nothing to watch |
| Never Block on the Human | both | reject | conflicts with `~/bank/rules/global/hold-until-go-ahead.md` |

### Rejected approaches
- **Broad port of pstack:** no measured result; `watch-pr` needs Bun and `commander`; autopilot needs Cursor `/loop`; the router would be a second owner.
- **Philosophy only:** adds no capability and restates owners that exist; the principles doc is kept but only with an enforcer column, so it changes what gets checked.
- **Miss-only filter (round 1 of the proposal):** the user asked for an overall view with criteria; a miss-only filter drops capability and extend-owner ideas, so it is too narrow.

### Thinker disagreements (kept visible)
- **Philosophy location:** sonnet `protocol/principles.md` (next to the glossary, resident); opus `docs/principles.md`, read on demand (no resident context cost, glossary counts against `CONTEXT_WARN`, `bin/feature/context.mjs:16`). Pick: on-demand doc, the smaller change; reversal: a recorded miss that a resident principle would have prevented.
- **Verdicts form:** sonnet three verdicts in `reviewer.md`; opus one line in `delegate-to-subagent`. Pick: one line.
- **Stall rule:** opus top pick; sonnet adapt pending `chore-re-measure-subagent-management`. Pick: adopt; that item measures tokens, re-reads and caps, not stalls (its Todo text).
- **Verifier, TSV, session-pickup, blast-radius, plan linter:** differ as in the table above; all park.
- **Evidence limits:** pstack unmeasured; principle bodies read for 10 of 24 (opus); no thinker opened pstack sources beyond the report.

## Redesign candidates (2026-11-08, after user pushback)

User: "ko lấy đc ý tưởng hay redessign hay mở rộng luna?" and "các ý tưởng nay ũng hay còn list reject hay bỏ qua ko". The by-area proposal parked every big idea through a smaller-change tie-break meant for fix requests.

Big ideas to score by value to Luna, each with size and a small trial:
- Router + playbooks per task type (bug-fix, feature, refactor, investigation, perf); steps copied into todos, skips as `skip: <reason>`.
- Independent verifier role: never the author, on the final head; findings must reproduce (interrogate).
- PR lifecycle after open: babysit (conflicts, threads, CI) and watch-pr verdict/exit codes, rewritten in Node.
- Long unattended runs: exit predicate, keep-or-revert per iteration (hillclimb, autonomous-run), TSV decision log (show-me-your-work) audited against the transcript.
- correct ladder: curate turns lessons into guards or tests, not rule text.
- Per-repo verification skill (create-/maintain-verification-skill).
- Starred reject/park items: watch-pr (rejected only for Bun), statechart/TLA+ (Java), interrogate, reflect (in-session, curate is after), prototype, sharpen.

Not yet read in full: swarm, arena, figure-it-out, no-comments/comment-sicko, unslop, poteto-help, Benny pack; playbooks eval, babysit, shipping, orchestrate, autopilot-full; 14 of 24 principle bodies.
