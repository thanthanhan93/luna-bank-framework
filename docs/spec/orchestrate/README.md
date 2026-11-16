# Orchestrate

## Purpose

Orchestrate serves the goal in `docs/goals.md` section "orchestrate": one process takes a request to its deliverable (an answer, a recorded decision, or a verified, reviewed PR) through coding agents.

## Terms

Path shorthands: `SKILL.md` is `agent-skills/orchestration/orchestrate/SKILL.md`; `auto.md` and `planning.md` are files in its `references/`; `$MEMORY_BANK/...` paths are bank data, not this repo.
Behaviour lives mostly in prompt text; a check owner "prompt" means the orchestrating agent follows that text, and nothing enforces it in code.

- **Main session**: the agent running the skill; it decides, keeps plans and subagent conclusions, briefs, verifies, merges and talks to the user; subagents read and edit (`SKILL.md:7-8`).
  The planner agent writes plans (`SKILL.md:92`).
- **Attended mode**: the default; every stop for the user runs as written (`SKILL.md:13`).
- **Auto mode**: entered only by the invoke `/orchestrate auto`; it latches until the final report or the user's stop, and replaces each attended stop by the rule in the auto checkpoints table (`SKILL.md:14-16`, `auto.md:20-37`).
- **Finish line**: the outcome the run must deliver, checkable true or false: a file change after verification, review and PR; in auto mode also an answer or a recorded decision through the Idea phase (`SKILL.md:40`, `auto.md:7`); a typed `/orchestrate` without `auto` refuses an answer or decision request (`SKILL.md:40`).
- **Item**: one backlog item `work/<project>/backlog/<id>.md`; one run handles one item (`SKILL.md:65-66`).
- **Item worktree**: `.worktrees/<item-slug>-<MMDD>`, branched from `origin/main`; it is the PR branch and the place tasks merge (`SKILL.md:67`).
- **Task worktree**: `.worktrees/<item-slug>-<task>`, branched from the item branch's HEAD, for one parallel task (`SKILL.md:107`).
- **Call**: one implementer subagent run on one brief; it holds one behaviour plus its test and at most 2 non-test files, or one docs topic, or a batch of same-shape edits listed line by line (task-size cap, `SKILL.md:98`).
- **Task**: a sequence of calls run in one worktree; tasks with disjoint files and no dependency run in parallel (`SKILL.md:105`).
- **Brief**: the whole input of a call; `implementer-brief` owns its content (`SKILL.md:132`).
- **Plan**: a work doc written by `writing-plans` in the item folder `$MEMORY_BANK/work/<project>/docs/<item-id>/` and linked by the item's `Plan:` line (`agent-skills/orchestration/writing-plans/SKILL.md:16`).
  A flat plan has at most 8 tasks; a larger one is a level-1 plan with a `## Slices` section and one level-2 plan per slice (`writing-plans/SKILL.md:28`).
- **Ledger lines**: `Task <N>: done <sha>` (history) and `Ruling: Task <N>: ...` (binding on later tasks), appended to the plan by the main session (`writing-plans/SKILL.md:173-181`).
  The `For slice <N>:` line is a level-1 review finding that belongs to one slice, appended to the level-1 plan; that slice's planner receives it (`planning.md:8`, `writing-plans/SKILL.md:179`).
- **Tier**: simple when all four conditions of `SKILL.md:80` hold (no open design choice; briefs writable from opened `file:line` in at most 5 tool calls; at most 3 calls or one docs topic; no shared contract); complex otherwise (`SKILL.md:81`).
- **Band**: S, M, L or XL; `pick-model` maps a task row to a band and effort, and a band to a model per mode (`agent-skills/orchestration/pick-model/SKILL.md:15-27`).
- **Blocking finding**: a reviewer `[high]`, a `code-review` hard Standards violation, or any `code-review` Spec finding (`SKILL.md:159`).
- **Option choice**: the auto-mode replacement for a user decision: two `thinker` agents (M and L) and a fixed tie rule (`auto.md:18`).

## Steps

Every step lists **Input**, **Accepts**, **Check owner**, and one failure table: Input | Rejects or failure | How | Check owner | On failure (state left, what resumes, what the user sees).
Citations are against `main` at the time of writing.
Every progress reply in every step is one line per event, and a reply holds state changes only (`SKILL.md:34`).

### 0. Invoke, mode and Entry gate

Serves: Consistency, Flexibility, Autonomy.

- **Input**: the user's message or the `/orchestrate [auto]` invoke, and the item the user names.
- **Accepts**: on invoke the main session reads the named item, including its `## Notes`, then runs `## Playbooks` before step 1 (`SKILL.md:9`).
  Playbooks: it picks the first of session-pickup, bug-fix, refactoring, feature whose `when:` holds, applies its steps at the loop steps they name, and names it in its first reply (`SKILL.md:180`, `references/playbooks/`).
  Overrides: `scripts/check-overrides.mjs` checks every `.agents/orchestrate/*.md` of the user's home and the repo; each override whose `extends:` names `loop` or the picked playbook and whose `when:` holds changes the quoted text it anchors on, the repo one after the user one; an override that removes or weakens a `decisions.md` `ask` or `stop` row or a user rule is not applied (`SKILL.md:181`).
  The playbook's steps are copied into the todo list, a skipped step kept as `skip: <reason>` (`SKILL.md:180`).
  With the arg `auto`, its first action is the Bash command `echo auto-mode-on`, then it reads `auto.md` (`SKILL.md:16`).
  Auto mode suspends the wait-for-yes, wait-for-go-ahead and stop-for-review steps of discussion mode and other loaded rules, except rows marked `ask` or `stop` in `decisions.md` (`SKILL.md:15`).
  Before any stop, in either mode, the main session reads `references/decisions.md`, and the mark (`ask`, `settle`, `stop`) of the first row whose property holds decides; a stop that fits no earlier row is D7, `settle` (`SKILL.md:17`, `decisions.md:4-9`). `decisions.md` owns which decisions ask the user inside a run.
  Auto mode routes into the Idea phase (section A) when the requested outcome is an answer or a decision, or a file change has no checkable finish line; a concrete file change with a checkable finish line goes on to the Entry gate (`auto.md:7`).
  A typed `/orchestrate` without the arg `auto` skips the Entry gate (`SKILL.md:21`); a self-started run, and an auto run with a concrete-change request (an answer or decision request runs the Idea phase first, `SKILL.md:21`), passes all four gate conditions before any `bank` command, worktree or Agent call (`SKILL.md:22-26`).
  Settled edit (gate condition 4 fails): attended and auto alike, the main session branches a worktree from `origin/main`, edits, runs step 4 checks, one step 5 round, then step 6, with no item, planner or plan review (`SKILL.md:26,30`).
- **Check owner**: prompt; in auto mode the bank guard `auto-mode-override` re-injects the override text (`$MEMORY_BANK/guards/global/auto-mode-override/check.mjs:30-53`).

| Input | Rejects or failure | How | Check owner | On failure |
|---|---|---|---|---|
| self-started run, a gate condition fails (no order, not this project's files, no checkable finish line, or a question, research, `decision` item, bank-data edit) | run refused | no state change | prompt `SKILL.md:22,28` | nothing changed; the main session answers the message normally |
| typed `/orchestrate` without `auto`, an answer or decision request (a `decision` item included) | run refused | tells the user it runs only with `/orchestrate auto` | prompt `SKILL.md:40` | nothing changed |
| auto mode, a gate condition other than 4 fails | run ends | final report | prompt `SKILL.md:30` | nothing changed; the user sees the final report |
| an override's quoted anchor no longer in its base, an unknown `extends:` stem, or no `when:` | that override not applied | checker exits 1 and names each problem | code `scripts/check-overrides.mjs`, test `tools/orchestrate-overrides.test.mjs`; prompt `SKILL.md:181` | loop runs without that override; the user sees the problems |
| auto wording without the `auto` arg | auto mode not entered | attended rules apply | prompt `SKILL.md:3,14` | attended run |
| `echo auto-mode-on` from a subagent | flag not set | guard ignores events with `agent_id` | code `auto-mode-override/check.mjs:30,40` | no injection |
| auto run that never reaches `echo auto-mode-off` | flag stays | expires after 12 h (`BANK_AUTO_MODE_TTL_MS`) | code `auto-mode-override/check.mjs:9,47-51` | injection every 3rd main-agent tool call until expiry (`docs/proposals/2026-11-08-auto-mode-override-block.md:16,41`; a per-CLI live smoke may later justify 5) |

### 1. Decide

Serves: High quality, Autonomy.

- **Input**: the request after the gate.
- **Accepts**: with no open question, the main session states its reading in at most 3 lines and goes to step 2 (`SKILL.md:55`).
  An option decision gets a brief (today, finding, options) and numbered questions; plain clarifications are asked directly; two `thinker` agents (M and L) run only when the user asks (`SKILL.md:56-58`).
  A scope gate (explore first) runs only on user request: S subagents gather facts as `file:line` (`SKILL.md:41`).
  A question whose answer a run can observe runs `references/playbooks/prototype.md` (scratch dir outside the repo, no go-ahead) instead of a user question; the user is asked only a preference call or a `decisions.md` `ask` row (`SKILL.md:182`).
  Asked whether to do something, the main session gives its real judgment, `no` included (`SKILL.md:183`); before a design choice it reads the matching row of `references/principles.md` and names each principle that changed a choice in the PR body (`SKILL.md:184`).
- **Check owner**: prompt.

| Input | Rejects or failure | How | Check owner | On failure |
|---|---|---|---|---|
| question open, attended | no split, worktree or file edit | waits for the answer | prompt `SKILL.md:55,59` | no state; the user sees the questions |
| question open, auto | no user ask | Idea phase step 1 (research), then Option choice; the winner is taken | prompt `auto.md:24-25` | the decision is written to the Idea phase report |

### 2. Split

Serves: Consistency, High quality, Lean process, Lower cost at kept quality.

#### 2a. Item and worktree

- **Input**: one item, or an ad-hoc request.
- **Accepts**: an ad-hoc request first becomes an item through `bank backlog add "<title>" --kind <kind> --intent "<finish line>"`, and the next reply names its id and Intent (`SKILL.md:65`).
  After `git fetch`, the item gets one branch and the item worktree from `origin/main`, and is claimed from there with `bank backlog claim <id>` (`SKILL.md:67-68`).
- **Check owner**: prompt for order; code for add and claim (`bin/feature/backlog.mjs:38-60,62-84`).
  A re-claim of an item already claimed by the same branch succeeds (`bin/feature/backlog.mjs:78`).

| Input | Rejects or failure | How | Check owner | On failure |
|---|---|---|---|---|
| several items | run does not start | asks to pick one or open one session per item; auto takes the named item, else the first | prompt `SKILL.md:66`, `auto.md:26` | no state |
| `backlog add` without `--kind`, `--intent`, or with a title over 5 words or an unknown `--parent` | item not created | exit 2 with message | code `bin/feature/backlog.mjs:40-50` | no item; the main session retries with fixed args (implied, unspecified) |
| claim from the main checkout | claim refused | exit 1, message names the worktree command | code `bin/feature/backlog.mjs:65` | no claim |
| claim on a detached HEAD | claim refused | exit 1 | code `bin/feature/backlog.mjs:67` | no claim |
| item claimed by another branch | claim refused | stdout `<id> taken by <owner>`, exit 1 | code `bin/feature/backlog.mjs:77-80` | the prompt states no handling: a claim is a signal to the bank, the user's order stands and the run continues; the reaction to a refused claim belongs to `bank backlog` |
| `git worktree add -b <b>` for an unclaimed branch | none | reminder line to add and claim an item | code `bin/feature/git-guard.mjs:56-69` | worktree created |

#### 2b. Find plan and 2c. Tier

- **Input**: the claimed item's `Plan:` line, its `## Notes`, its `Parent:` line.
- **Accepts**: an item with `Parent:` or `Plan:` is complex; the plan path comes from the `Plan:` line or from `## Notes`; `Parent:` without `Plan:` goes to `planning.md`; a found plan goes to 2f when its split was approved, else to 2e; a found flat plan not written in this run first gets 2d's L review and revise call, unless the item's `## Notes` state who reviewed it (`SKILL.md:73-75`).
  With no plan, the main session classifies the tier (`SKILL.md:80-81`).
  Simple: no proposal, planner or plan review; the main session writes each brief with `implementer-brief`, states the split in at most 5 lines and continues at step 3 without waiting (`SKILL.md:82-84`).
  Simple escalates to complex on an implementer design blocker, a fix call needing a file outside the brief, or a second fix call for the task's own checks; step 5 fix calls do not count toward escalation; commits stay (`SKILL.md:85-86`).
- **Settled**: the tier design is accepted (merged proposal, ADR 0039; `Status:` line stays as history); its two measures (role cost split, defect catch on simple tasks) stay follow-ups.
- **Check owner**: prompt.

| Input | Rejects or failure | How | Check owner | On failure |
|---|---|---|---|---|
| a tier condition cannot be verified | simple refused | complex flow | prompt `SKILL.md:81` | planner path runs |
| escalation trigger in a simple task | simple flow ends | complex flow with existing commits | prompt `SKILL.md:85-86` | commits kept; a plan is written next |

#### 2d. Plan (complex)

- **Input**: the item, an existing proposal if any.
- **Accepts**: an item holding a design decision with no proposal gets one written by an M agent (to `docs/proposals/<date>-<slug>.md`, or to the bank when the repo forbids docs) (`SKILL.md:90`).
  An M agent runs `writing-plans` and returns the plan path only; a flat plan gets one L `reviewer`, and its `[high]` findings go to one M revise call (`SKILL.md:92-93`).
  In auto mode a written proposal also gets one L reviewer and one revise call (`auto.md:14`).
- **Check owner**: prompt; the planner follows `writing-plans/SKILL.md:183-194` (self-review).

| Input | Rejects or failure | How | Check owner | On failure |
|---|---|---|---|---|
| plan review `[high]` findings | plan revised once | one M revise call; no second review | prompt `SKILL.md:93` | revised plan goes to 2e |
| plan review with no `[high]` | none | plan goes to 2e | prompt `SKILL.md:93` | none |
| level-1 plan | flat path not used | `planning.md` steps 1-8 | prompt `SKILL.md:97`, `planning.md:7-19` | see 2e |

#### 2e. Plan check and split

- **Input**: a flat plan, or no plan (declined or simple).
- **Accepts**: the main session checks every task has Files, Interfaces and `Blocked by`, fits the task-size cap, and each Consumes matches a Produces of a blocking task or a seam-table line verbatim (`SKILL.md:98-99`).
  One plan task is one call, except same-shape small tasks batched in one call (`SKILL.md:101-102`).
  Disjoint, independent calls become parallel tasks, dispatched by frontier; the rest run in one sequential task in the item worktree (`SKILL.md:105-107`).
  A level-1 plan follows `planning.md`: one L reviewer of level 1, a user stop on the slice list (auto: the review stands as approval), slice items or stages, one M planner per slice once its blockers are done, a seam check, one M reviewer per slice plan (`planning.md:7-15`, `auto.md:30`).
  Each non-blocking level-1 finding is appended to the level-1 plan as a `For slice <N>:` line (`planning.md:8`).
  Resume of a level-1 plan re-spawns planners only for slices with no plan; slices with a plan go to the seam check; with one PR, the next slice is the first whose plan is missing or has a task with no `Task <N>: done` line (`planning.md:19`).
- **Check owner**: prompt.

| Input | Rejects or failure | How | Check owner | On failure |
|---|---|---|---|---|
| gap, oversized task or Consumes mismatch | plan revised | one M revise call | prompt `SKILL.md:100` | plan file changed; check reruns (implied) |
| design choice found at plan check | split stops | attended: asks the user; auto: escalates to complex, then Option choice | prompt `SKILL.md:100`, `auto.md:27` | no implement call yet |
| level-1 blocking findings | level 1 revised once | one M revise call; a design choice or wrong proposal line: attended asks the user first; auto runs Option choice, writes the winner into the proposal, then one revise call (a wrong proposal line: re-plan from `planning.md` step 1) | prompt `planning.md:8`, `auto.md:31-32` | proposal changes before the plan |
| level-1 plan reviewed, slice list shown | user stop on the slice list | attended: waits for approval; auto: the review stands as approval, continue at `planning.md` step 2 | prompt `planning.md:9`, `auto.md:30` | no slice item or plan yet |
| slice result contradicts a seam | seam changes first | seam table fixed, every slice plan rechecked | prompt `planning.md:16-18` | slice plans rechecked |
| slice 0 result contradicts a proposal decision | slice stops | attended: asks the user, the proposal changes first; auto: Option choice, winner written into the proposal, re-plan from `planning.md` step 1 | prompt `planning.md:17`, `auto.md:32` | proposal changes before the plan |

#### 2f. Resume and 2g. Fresh split

- **Input**: an approved plan with ledger lines, or a new split.
- **Accepts**: resume checks that each `Task <N>: done <sha>` sha is in the item worktree's `git log` and that `git status --porcelain` is empty, then states `done: <N list>, next: <N>` and continues without waiting (`SKILL.md:111-113`).
  An unapproved or new plan runs the plan check and the split gate (`SKILL.md:115`); a clean resume does not rerun the plan check (`SKILL.md:112`).
  A fresh split states task, calls, files, depends-on and plan path in at most 5 lines and waits (`SKILL.md:119`); auto takes the plan review (complex) or the main session's split (simple) as approval (`auto.md:29`).
- **Check owner**: prompt.

| Input | Rejects or failure | How | Check owner | On failure |
|---|---|---|---|---|
| sha missing from `git log` | resume stops | attended: asks; auto: redoes that task and every later one | prompt `SKILL.md:114`, `decisions.md:16`, `auto.md:28` | worktree as found |
| dirty worktree | resume stops | attended: asks; auto: final report and stop (another session may own it) | prompt `SKILL.md:114`, `decisions.md:16`, `auto.md:28` | worktree untouched |
| user asks changes to the split | split revised | M revise call with the user's words, then asks again | prompt `SKILL.md:121` | no implement call |
| user declines the plan | plan dropped | split without it, state the new split, continue at step 3 | prompt `SKILL.md:122` | plan file stays unused |

### 3. Implement

Serves: High quality, Consistency, Lower cost at kept quality.

- **Input**: one call: its plan task verbatim and every `Ruling:` touching it, or interface lines the main session lists when 2+ planless calls share an interface (`SKILL.md:128-129`).
- **Accepts**: each call uses `luna-bank:implementer` (opencode: `implementer`) with `model` and effort from `pick-model`, and its brief names the task worktree (`SKILL.md:36,126`).
  Calls in a task run in dependency order; no brief states as done what a later call creates (`SKILL.md:127`).
  Orchestrate stays verifier-only: the brief states what test to add, the implementer decides the red-green flow (`SKILL.md:133`).
  The implementer edits only listed files, writes the test red first, commits its own files, never stashes, runs a runnable path once on real inputs, and reports in at most 15 lines (`agents/implementer.md:13-34`).
  On Claude Code only, the Agent `isolation` parameter is removed for implementer, reviewer, researcher, thinker and Explore spawns and for briefs naming `.worktrees/` (`bin/feature/agent-isolation.mjs:9-20`, wired at `hooks/hooks.json:169`); opencode and pi have no such hook.
  With the user naming Orca, `orca-dispatch` replaces implement, fix, plan and proposal spawns (`agent-skills/orchestration/orca-dispatch/SKILL.md:6-9`).
- **Stalled subagent**: the per-role tool cap (`tool-cap-block`) is the only stop; no wait limit is stated, by the owner's decision of 2026-11-15 (the cap bounds the number of tool calls; a single hung call is not bounded).
- **Check owner**: prompt; code for isolation (Claude Code only).

| Input | Rejects or failure | How | Check owner | On failure |
|---|---|---|---|---|
| two calls' interface lines conflict | launch stops | settled before launch; a design choice goes to the user (auto: Option choice, written to a file) | prompt `SKILL.md:130`, `auto.md:33` | no call launched |
| implementer meets a contradiction or missing fact | call stops | report names the blocker with `file:line` | prompt `agents/implementer.md:11` | partial or no commit; simple tier escalates (`SKILL.md:85`); complex tier: plan wrong or missing a fact gets a `Ruling:` line and a new implement call, a design choice goes to the user (`SKILL.md:131`); auto: Option choice, winner as a `Ruling:` line (`auto.md:34`) |
| implementer needs a file outside the brief | edit refused | blocker | prompt `agents/implementer.md:14` | as the row above |
| subagent reaches its tool-call cap | the call numbered cap and every later call blocked | bank guard `tool-cap-block` fires when `count >= cap` (implementer 60, default 60) | code `$MEMORY_BANK/guards/global/tool-cap-block/check.mjs:7-8,26-27`, `tool-cap-block/GUARD.md:8` (`effect: block`) | report lists what remains; the remainder is a new task, never a resumed agent (`delegate-to-subagent/SKILL.md:23`) |
| subagent starts a subagent | Agent call blocked | bank guard `no-nested-subagent` | code `$MEMORY_BANK/guards/global/no-nested-subagent/GUARD.md` | the subagent does the work or reports back |
| subagent stalls without error | none | no wait limit stated; the tool cap bounds the run | none | the main session waits for the agent or the user's interrupt |

### 4. Verify

Serves: Verified, High confidence, No bugs from the process.

- **Input**: the worktree after one implement or fix call, `<base>` recorded as `git rev-parse HEAD` before the call (`SKILL.md:138`).
- **Accepts**: `git diff --stat <base>..HEAD` lists only the brief's files; the project's own test, lint and build commands pass; each reported deletion or rename is grepped; the reply gives pass/fail and the first error only (`SKILL.md:139`).
  With a plan, each step's `Expected:` matches real output (`SKILL.md:140`).
  Each new test failed on an assertion before the call, judged from the red output in the implementer's report (`SKILL.md:141`).
  A result is verified, not verified or inconclusive; inconclusive, wrong-surface or not run is unchecked; before done the change runs once on the surface a user reaches, quoted as command and output; a headless or paid run follows D2 and D3, and a docs-only diff has none (`SKILL.md:188-189`).
  Green with a plan: the main session appends `Task <N>: done <sha>`; a parallel batch is merged into the item worktree, checked again there, committed on green, and each clean task worktree is removed (`SKILL.md:145-146`).
- **Check owner**: prompt; the main session runs the commands.

| Input | Rejects or failure | How | Check owner | On failure |
|---|---|---|---|---|
| diff touches a file outside the brief | call rejected | fix call | prompt `SKILL.md:139` | commit stays; fix call commits on top (`agents/implementer.md:31`) |
| test, lint or build red | call rejected | fix call listing earlier attempts | prompt `SKILL.md:144`, `implementer-brief/SKILL.md:10` | as above; simple tier escalates at the second fix call; auto stops after more than 3 fix calls; more than 3 fix calls on a task stops the run: attended asks the user (`SKILL.md:144`), auto writes the final report (`auto.md:42`) |
| new test with no red evidence, or red on a missing module | test rejected as vacuous | fix call | prompt `SKILL.md:141` | as above |
| `Expected:` differs, plan wrong | plan corrected | `Ruling:` line appended | prompt `SKILL.md:140` | later briefs carry the ruling |
| parallel merge conflict | merge rejected | fix call in the item worktree with both intents and hunks | prompt `SKILL.md:147` | conflicted merge in item worktree |
| project has no test command, or the command cannot run | call not green | reported unchecked | prompt `SKILL.md:139` | PR body and final report say unchecked |

### 5. Review

Serves: High quality, Verified, High confidence, No bugs from the process.

- **Input**: range `origin/main...HEAD` after `git fetch` (`SKILL.md:151`).
- **Accepts**: code in the diff goes to the `code-review` skill with args `origin/main <item path>`; docs, skills or specs in the diff go to one M `reviewer` per artifact, mixed diffs to both with the task in the user's words, the plan's `Ruling:` lines and "flag anything beyond the ask" (`SKILL.md:152-155`).
  An artifact is one subsystem's changed docs, skill or spec files, never one task; a file outside any subsystem joins the subsystem it documents, else it is its own artifact; a skill and its spec changed together name each other as owner files; a later round's range is the fixed diff only (`SKILL.md:154,156`).
  Auto complex tier adds an L reviewer; auto simple tier keeps one M (`auto.md:35`).
  Auto fixes real defects only (bug, factual error, contradiction, goal miss); nits, `UNVERIFIED` and beyond-the-ask findings go to the PR body (`auto.md:35`).
  Every review prompt names step 4's test command (`SKILL.md:157`).
  The reviewer runs the change, tags each premise `observed` or `inferred`, inventories replaced outputs, and returns APPROVE, CHANGES, REJECT or INCONCLUSIVE in at most 15 lines (`agents/reviewer.md:16-36`).
  An `INCONCLUSIVE` verdict is rerun with what it lacked, else the artifact is named unreviewed in the PR body; the main session's own review, tests or CI never count as the independent review (`SKILL.md:190`).
  Blocking findings get a fix call, then step 4; other findings go to the PR body or the item's Todo (`SKILL.md:159-160`).
- **Check owner**: prompt; the main session triages.

| Input | Rejects or failure | How | Check owner | On failure |
|---|---|---|---|---|
| finding cites no `cmd→result` | not re-run | marked unverified in the PR body | prompt `SKILL.md:158` | PR body says so |
| blocking findings left after 2 rounds (simple tier: 1) | loop stops | attended and auto: fix call, then the findings are named in the PR body and final report | prompt `SKILL.md:161`, `decisions.md:19`, `auto.md:35` | fixed commits on the branch |
| review returns no findings | none | step 6 (implied) | prompt `SKILL.md:159-161` | none |
| reviewer report missing, truncated or inconclusive | not a pass | gap routed as a new task or reported | prompt `delegate-to-subagent/SKILL.md:29` | review not counted |

### 6. Push and PR

Serves: Verified, High confidence, Autonomy.

- **Input**: the reviewed branch.
- **Accepts**: attended asks before push or PR and names blocking findings left from step 5 in the question (`decisions.md:18`); auto runs the yes path (`SKILL.md:165`, `auto.md:36`).
  On yes: `git diff origin/main...HEAD | git patch-id --stable` recorded, `git fetch && git merge origin/main`, step 4 again, the patch-id taken again; equal ids: `git push -u origin <branch>`, PR body from the `pr` skill listing every `Ruling:` line, PR created, link given (`SKILL.md:166`).
  Every pass/fail or count claim in the PR body and final report is quoted as `cmd→result` from step 4 output (`SKILL.md:169`).
  Stacked PRs: a merged base's child is retargeted to `main` before merging; a dependent task branches from the parent branch and waits only until the parent has an open PR (`SKILL.md:170`).
  Auto done state: the run is done when the PR is open after the step 5 review, with no review after the PR opens; the user is messaged only at done or at a stop, and progress replies stay one line (`auto.md:41,43`).
- **Check owner**: prompt; code for push to a merged branch.

| Input | Rejects or failure | How | Check owner | On failure |
|---|---|---|---|---|
| user says no | no push | stop pushing, leave worktree and branch, say so, go to step 7 | prompt `SKILL.md:167` | branch local; worktree stays |
| merge of `origin/main` conflicts or step 4 red after it | push waits | fix call as for a step 4 merge conflict, then the on-yes path continues | prompt `SKILL.md:168`, `SKILL.md:147` | no push until step 4 is green |
| push of a branch whose PR is merged and none open | push denied | PreToolUse deny with a message to branch anew | code `bin/feature/git-guard.mjs:46-52` | nothing pushed |
| push when `gh` is unavailable or the PR list fails | push allowed | the guard checks the deny only when `ok` is true | code `bin/feature/git-guard.mjs:50`, `bin/infra/gh.mjs:8-11,18` | push goes through |
| patch-id of `origin/main...HEAD` differs after the merge (main changed the branch's hunks) | push held | step 5 again on the merged range, then the on-yes path again | prompt `SKILL.md:166` | nothing pushed until the re-review |
| merge of the PR | never automatic | attended: asks for approval; auto: the final report names it | prompt `decisions.md:13` | PR open |

### 7. End

Serves: Time, Autonomy.

- **Input**: the open or merged PR.
- **Accepts**: the main session asks the user to run `/handoff` (it cannot invoke it); auto names it in the final report (`SKILL.md:174`, `auto.md:37`).
  A merged item is closed by `backlog sync`; a merged worktree is removed only when `git status --porcelain` is empty there (`SKILL.md:175-176`).
  Auto runs `echo auto-mode-off` before the final report, and the report names each follow-up as a command, never a question (`SKILL.md:16`, `auto.md:44`).
- **Check owner**: prompt; code for sync (`protocol/backlog.md:26`, `bin/feature/backlog.mjs:147`).

| Input | Rejects or failure | How | Check owner | On failure |
|---|---|---|---|---|
| worktree with uncommitted files | not removed | skip | prompt `SKILL.md:176` | worktree stays |
| PR not yet merged | item stays open | sync does not move it | code, see Interfaces | item open with its claim |

### A. Auto only: Idea phase and Option choice

Serves: Flexibility, Autonomy, High quality.

- **Input**: an answer or decision request, or a file change with no checkable finish line (`auto.md:7`).
- **Accepts**: 1-3 M `researcher` agents, one question each; an S agent writes their reports verbatim into one report work doc (`$MEMORY_BANK/work/<project>/docs/<item-id or date-slug>/<date>-<slug>-report.md`) (`auto.md:8`).
  An answer request stops with the report path (`auto.md:9`).
  Otherwise Option choice picks a winner, an S agent appends `## Decision` to the report, and a winner that changes files continues at step 2b on the named or a new item in this run (`auto.md:10-14`).
  The report is the decision record: no decision is written as a repo file of its own (`auto.md:10`); a `decision` item's Intent is rewritten to the winner's file-change finish line (`auto.md:14`).
  Option choice: two `thinker` agents (M and L); the same top pick wins; on a split, the smaller change for a fix, else the approach meeting more of the goal; one `researcher` and one rerun when a thinker's research request can flip the ranking (`auto.md:18`).
- **Check owner**: prompt; the thinker contract is `agents/thinker.md:14-27`, the researcher contract `agents/researcher.md:12-20`.

| Input | Rejects or failure | How | Check owner | On failure |
|---|---|---|---|---|
| winner changes no file | no item, no PR | final report with winner and report path; a `decision` item gets `backlog done <id>` as a command | prompt `auto.md:11` | report file only |
| finding outside the winner | no new item | final report and log `Open:` | prompt `auto.md:13` | none |
| action the prompt did not order by name and the run cannot undo (any force push, delete outside the run, message, publish, paid live run) | action held | asks the user first | prompt `decisions.md:15` | run waits |

## Invariants

- A run that claims an item handles one item, on one item worktree and one PR (`SKILL.md:65-67`).
- No item is claimed and no branch is switched in the main checkout (`bin/feature/backlog.mjs:65`, `bin/feature/git-guard.mjs:31-42`).
- Inside the loop, implementer subagents make every project file edit and commit their own call; the main session merges task branches and appends plan ledger lines (`SKILL.md:7,143,145`).
- `git stash` is never run (`SKILL.md:142`, `agents/implementer.md:31`).
- Every Agent call sets `model` and effort from `pick-model` (`SKILL.md:36`).
- Every implement or fix call is verified before the next call starts (`SKILL.md:137`).
- Every pass/fail or count claim in the PR body and final report quotes `cmd→result` (`SKILL.md:169`).
- A merge of the PR waits for the user's explicit approval, attended and auto (`decisions.md:13`).
- Reviewer, researcher and thinker agents change no file or git state (`agents/reviewer.md:14`, `agents/researcher.md:10`, `agents/thinker.md:12`).

## Interfaces

Reads from and writes to bank-memory:
- Backlog items, claims, `backlog add|claim|done|sync`, item states and the session-start item print: owned by `docs/spec/memory/README.md` ("Backlog item format", "Who writes what"); orchestrate is their main user.
- Plans in `$MEMORY_BANK/work/<project>/docs/<item-id>/*-plan.md`, ledger lines appended by the main session (`writing-plans/SKILL.md:16,173-181`).
- Idea phase reports in `$MEMORY_BANK/work/<project>/docs/<item-id or date-slug>/*-report.md` (`auto.md:8`).
- Bank guards `auto-mode-override`, `tool-cap-block`, `no-nested-subagent` in `$MEMORY_BANK/guards/global/`, run by the guard engine (`docs/spec/memory/guards.md`).
  The guard `pull-main` is not listed: no orchestrate prompt uses it (it fires after any `gh pr merge`, `pull-main/GUARD.md:7-10`).

Reads from and writes to the repo:
- Proposals in `docs/proposals/` (`SKILL.md:90`); branches and worktrees under `.worktrees/`; PRs through `gh`.
- Hooks: `git-guard` as PreToolUse in all three CLIs (`hooks/hooks.json:160`, `adapters/opencode/bank.js:147`, `adapters/pi/bank.ts:295`); `agent-isolation` as PreToolUse on Claude Code only (`hooks/hooks.json:169`).

Calls:
- Skills: `pick-model`, `implementer-brief`, `delegate-to-subagent`, `writing-plans`, `pr`, `orca-dispatch` (in `agent-skills/orchestration/`), `code-review` (outside this repo), `tdd` (by the implementer).
- Agents: `agents/implementer.md`, `agents/reviewer.md`, `agents/researcher.md`, `agents/thinker.md`; Claude Code reaches them through the plugin cache, opencode through a symlink.

Boundary:
- The multi-task coordinator runs `orchestrate` per item as an execution worker and does not edit it: `docs/spec/coordinator/README.md` sections 1 and 5.

## Reference

| Item | Value |
|---|---|
| Goal | `docs/goals.md` "orchestrate", "Framework" |
| Skill | `agent-skills/orchestration/orchestrate/SKILL.md`, `references/auto.md`, `references/planning.md`, `references/decisions.md`, `references/playbooks/`, `references/principles.md`, `scripts/check-overrides.mjs` |
| Accepted proposals | `docs/proposals/2026-10-24-orchestrate-briefs.md`, `docs/proposals/2026-10-25-orchestrate-one-item.md` |
| Decided proposal | `docs/proposals/2026-11-01-orchestrate-audit-fixes-options.md`: `## Decision` at `:27-35` ships fixes by SKILL.md text; fixes 3 and 11 are rejected for now at `:41` |
| Settled proposals (merged = accepted, ADR 0039) | `docs/proposals/2026-11-08-auto-mode-override-block.md`, `docs/proposals/2026-11-09-task-tiers-in-orchestrate.md`; their `Status:` lines stay as history |
| Proposal with no status line | `docs/proposals/2026-11-08-pstack-gap-import.md`: no status line; `## Decision` points to a bank report |
| Proposal, pstack port | `docs/proposals/2026-11-16-orchestrate-pstack-port.md` |
| Proposal, hook shipped | `docs/proposals/2026-11-10-agent-isolation-hook.md`: no status line; the hook is live (`hooks/hooks.json:169`) and the proposal records its live smoke results under `## Verification` |
| ADRs | `docs/adr/0042-orchestrate-one-item-loop.md` |
| Map | `docs/map.md:75`, `docs/overview/11-backlog-orchestrate.html` |
| Index | `docs/project-index.md` "orchestrate" |
