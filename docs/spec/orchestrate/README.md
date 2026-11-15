# Orchestrate

## Purpose

Orchestrate serves the goal in `docs/goals.md` section "orchestrate": one process takes a request to its deliverable (an answer, a recorded decision, or a verified, reviewed PR) through coding agents.

## Terms

Path shorthands: `SKILL.md` is `agent-skills/orchestration/orchestrate/SKILL.md`; `auto.md` and `planning.md` are files in its `references/`; `$MEMORY_BANK/...` paths are bank data, not this repo.
Behaviour lives mostly in prompt text; a check owner "prompt" means the orchestrating agent follows that text, and nothing enforces it in code.

- **Main session**: the agent running the skill; it decides, keeps plans and subagent conclusions, briefs, verifies, merges and talks to the user; subagents read and edit (`SKILL.md:7-8`).
  The planner agent writes plans (`SKILL.md:91`).
- **Attended mode**: the default; every stop for the user runs as written (`SKILL.md:14`).
- **Auto mode**: entered only by the invoke `/orchestrate auto`; it latches until the final report or the user's stop, and replaces each attended stop by the rule in the auto checkpoints table (`SKILL.md:15-17`, `auto.md:20-37`).
- **Finish line**: the outcome the run must deliver, checkable true or false: an answer, a recorded decision, or a file change after verification, review and PR (`SKILL.md:40`).
- **Item**: one backlog item `work/<project>/backlog/<id>.md`; one run handles one item (`SKILL.md:65-66`).
- **Item worktree**: `.worktrees/<item-slug>-<MMDD>`, branched from `origin/main`; it is the PR branch and the place tasks merge (`SKILL.md:67`).
- **Task worktree**: `.worktrees/<item-slug>-<task>`, branched from the item branch's HEAD, for one parallel task (`SKILL.md:106`).
- **Call**: one implementer subagent run on one brief; it holds one behaviour plus its test and at most 2 non-test files, or one docs topic, or a batch of same-shape edits listed line by line (task-size cap, `SKILL.md:97`).
- **Task**: a sequence of calls run in one worktree; tasks with disjoint files and no dependency run in parallel (`SKILL.md:104`).
- **Brief**: the whole input of a call; `implementer-brief` owns its content (`SKILL.md:130`).
- **Plan**: a file written by `writing-plans` in `$MEMORY_BANK/work/<project>/docs/` and linked by the item's `Plan:` line (`agent-skills/orchestration/writing-plans/SKILL.md:16`).
  A flat plan has at most 8 tasks; a larger one is a level-1 plan with a `## Slices` section and one level-2 plan per slice (`writing-plans/SKILL.md:28`).
- **Ledger lines**: `Task <N>: done <sha>` (history) and `Ruling: Task <N>: ...` (binding on later tasks), appended to the plan by the main session (`writing-plans/SKILL.md:173-181`).
  The `For slice <N>:` line is a level-1 review finding that belongs to one slice, appended to the level-1 plan; that slice's planner receives it (`planning.md:8`, `writing-plans/SKILL.md:179`).
- **Tier**: simple when all four conditions of `SKILL.md:79` hold (no open design choice; briefs writable from opened `file:line` in at most 5 tool calls; at most 3 calls or one docs topic; no shared contract); complex otherwise (`SKILL.md:80`).
- **Band**: S, M, L or XL; `pick-model` maps a task row to a band and effort, and a band to a model per mode (`agent-skills/orchestration/pick-model/SKILL.md:15-27`).
- **Blocking finding**: a reviewer `[high]`, a `code-review` hard Standards violation, or any `code-review` Spec finding (`SKILL.md:155`).
- **Option choice**: the auto-mode replacement for a user decision: two `thinker` agents (M and L) and a fixed tie rule (`auto.md:18`).

## Steps

Every step lists **Input**, **Accepts**, **Check owner**, and one failure table: Input | Rejects or failure | How | Check owner | On failure (state left, what resumes, what the user sees).
Citations are against `main` at the time of writing.
Every progress reply in every step is one line per event, and a reply holds state changes only (`SKILL.md:34`).

### Run record

Serves: High quality, Consistency, Time, Autonomy, Flexibility (audit recorder R2; field list owned by `docs/spec/audit/README.md` Piece 3).

- **Accepts**: the main session runs `bank run start` when it states the split, `bank run event decision|stop --reason` at each wait for the user and each other halt, and `bank run end --verified-head <sha>` when the PR opens (each call sits in the `SKILL.md` step that triggers it: 1, 2c, 2f, 2g, 6, and the halt line under "Reply discipline").
  A second `run start` on the branch reuses the open run only from the same session; another session's start leaves that run end-less and opens a new one.
  `run end` with a failed `gh` call prints `bank: run end: gh failed, PR not recorded` and stores `pr: null`; `backlog sync` then settles that record by the merged PR's head branch.
  Code reads every field the program can see; the agent passes only the steps, the event reasons and the verified head (`bin/feature/run.mjs`).
  The record is `$MEMORY_BANK/work/<project>/runs/<run>.json`, format owned by `bin/entity/run-record.mjs`.
  Accepted on first delivery is set by `backlog sync` when the item's PR merges: yes when the merged head is the head at `run end`, no when commits followed the delivery (`settleRuns()`).
- **Check owner**: code for the record and acceptance; prompt for when each call runs.

| Input | Rejects or failure | How | Check owner | On failure |
|---|---|---|---|---|
| `event` or `end` with no started run on the branch | nothing written | exit 1, message names `bank run start` | code `bin/feature/run.mjs` | no record; the step goes on |
| a second `end` | no change | returns the ended record, exit 0 | code `bin/entity/run-record.mjs` | record unchanged |
| `start` on a branch with an open run (resumed session) | no new run | reuses it, replaces steps when given | code | one record per run |
| opencode or pi session | model and request time empty; pi platform empty | env and transcript readers cover Claude Code only | code | backfill from transcripts (audit policy step 2) |

### 0. Invoke, mode and Entry gate

Serves: Consistency, Flexibility, Autonomy.

- **Input**: the user's message or the `/orchestrate [auto]` invoke, and the item the user names.
- **Accepts**: on invoke the main session reads the named item, including its `## Notes` (`SKILL.md:9`).
  With the arg `auto`, its first action is the Bash command `echo auto-mode-on`, then it reads `auto.md` (`SKILL.md:17`).
  Auto mode suspends the wait-for-yes, wait-for-go-ahead and stop-for-review steps of discussion mode and other loaded rules (`SKILL.md:16`).
  Auto mode routes into the Idea phase (section A) when the requested outcome is an answer or a decision, or a file change has no checkable finish line; a concrete file change with a checkable finish line goes on to the Entry gate (`auto.md:7`).
  A typed `/orchestrate` skips the Entry gate (`SKILL.md:21`); a self-started run passes all four gate conditions before any `bank` command, worktree or Agent call (`SKILL.md:22-26`).
  Settled edit (gate condition 4 fails): attended, the main session edits directly and opens the PR itself, with no item, planner or plan review (`SKILL.md:26`); auto, it branches a worktree from `origin/main`, edits, runs step 4 checks, one step 5 round, then step 6 (`SKILL.md:30`).
  The auto gate path is reachable only when a run is self-started in auto mode, which `SKILL.md:15,21` rule out (Open O9).
- **Check owner**: prompt; in auto mode the bank guard `auto-mode-override` re-injects the override text (`$MEMORY_BANK/guards/global/auto-mode-override/check.mjs:30-53`).

| Input | Rejects or failure | How | Check owner | On failure |
|---|---|---|---|---|
| self-started run, a gate condition fails (no order, not this project's files, no checkable finish line, or a question, research, `decision` item, bank-data edit) | run refused | no state change | prompt `SKILL.md:22,28` | nothing changed; the main session answers the message normally |
| auto mode, a gate condition other than 4 fails | run ends | final report | prompt `SKILL.md:30` | nothing changed; the user sees the final report |
| auto wording without the `auto` arg | auto mode not entered | attended rules apply | prompt `SKILL.md:3,15` | attended run |
| `echo auto-mode-on` from a subagent | flag not set | guard ignores events with `agent_id` | code `auto-mode-override/check.mjs:30,40` | no injection |
| auto run that never reaches `echo auto-mode-off` | flag stays | expires after 12 h (`BANK_AUTO_MODE_TTL_MS`) | code `auto-mode-override/check.mjs:9,47-51` | injection every 3rd main-agent tool call until expiry (settled, Undecided U5) |

### 1. Decide

Serves: High quality, Autonomy.

- **Input**: the request after the gate.
- **Accepts**: with no open question, the main session states its reading in at most 3 lines and goes to step 2 (`SKILL.md:55`).
  An option decision gets a brief (today, finding, options) and numbered questions; plain clarifications are asked directly; two `thinker` agents (M and L) run only when the user asks (`SKILL.md:56-58`).
  A scope gate (explore first) runs only on user request: S subagents gather facts as `file:line` (`SKILL.md:41`).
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
| item claimed by another branch | claim refused | stdout `<id> taken by <owner>`, exit 1 | code `bin/feature/backlog.mjs:77-80` | worktree exists, no claim; next action unspecified (Open O7) |
| `git worktree add -b <b>` for an unclaimed branch | none | reminder line to add and claim an item | code `bin/feature/git-guard.mjs:56-69` | worktree created |

#### 2b. Find plan and 2c. Tier

- **Input**: the claimed item's `Plan:` line, its `## Notes`, its `Parent:` line.
- **Accepts**: an item with `Parent:` or `Plan:` is complex; the plan path comes from the `Plan:` line or from `## Notes`; `Parent:` without `Plan:` goes to `planning.md`; a found plan goes to 2f when its split was approved, else to 2e (`SKILL.md:72-74`).
  With no plan, the main session classifies the tier (`SKILL.md:79-80`).
  Simple: no proposal, planner or plan review; the main session writes each brief with `implementer-brief`, states the split in at most 5 lines and continues at step 3 without waiting (`SKILL.md:81-83`).
  Simple escalates to complex on an implementer design blocker, a fix call needing a file outside the brief, or a second fix call for the task's own checks; step 5 fix calls do not count toward escalation; commits stay (`SKILL.md:84-85`).
- **Settled**: the tier design is accepted (Undecided U6); its two measures stay follow-ups.
- **Check owner**: prompt.

| Input | Rejects or failure | How | Check owner | On failure |
|---|---|---|---|---|
| a tier condition cannot be verified | simple refused | complex flow | prompt `SKILL.md:80` | planner path runs |
| escalation trigger in a simple task | simple flow ends | complex flow with existing commits | prompt `SKILL.md:84-85` | commits kept; a plan is written next |

#### 2d. Plan (complex)

- **Input**: the item, an existing proposal if any.
- **Accepts**: an item holding a design decision with no proposal gets one written by an M agent (to `docs/proposals/<date>-<slug>.md`, or to the bank when the repo forbids docs) (`SKILL.md:89`).
  An M agent runs `writing-plans` and returns the plan path only; a flat plan gets one L `reviewer`, and its `[high]` findings go to one M revise call (`SKILL.md:91-92`).
  In auto mode a written proposal also gets one L reviewer and one revise call (`auto.md:14`).
- **Check owner**: prompt; the planner follows `writing-plans/SKILL.md:183-194` (self-review).

| Input | Rejects or failure | How | Check owner | On failure |
|---|---|---|---|---|
| plan review `[high]` findings | plan revised once | one M revise call; no second review | prompt `SKILL.md:92` | revised plan goes to 2e |
| plan review with no `[high]` | none | plan goes to 2e | prompt `SKILL.md:92` | none |
| level-1 plan | flat path not used | `planning.md` steps 1-8 | prompt `SKILL.md:96`, `planning.md:7-19` | see 2e |

#### 2e. Plan check and split

- **Input**: a flat plan, or no plan (declined or simple).
- **Accepts**: the main session checks every task has Files, Interfaces and `Blocked by`, fits the task-size cap, and each Consumes matches a Produces of a blocking task or a seam-table line verbatim (`SKILL.md:97-98`).
  One plan task is one call, except same-shape small tasks batched in one call (`SKILL.md:100-101`).
  Disjoint, independent calls become parallel tasks, dispatched by frontier; the rest run in one sequential task in the item worktree (`SKILL.md:104-106`).
  A level-1 plan follows `planning.md`: one L reviewer of level 1, a user stop on the slice list (auto: the review stands as approval), slice items or stages, one M planner per slice once its blockers are done, a seam check, one M reviewer per slice plan (`planning.md:7-15`, `auto.md:31`).
  Each non-blocking level-1 finding is appended to the level-1 plan as a `For slice <N>:` line (`planning.md:8`).
  Resume of a level-1 plan re-spawns planners only for slices with no plan; slices with a plan go to the seam check; with one PR, the next slice is the first whose plan is missing or has a task with no `Task <N>: done` line (`planning.md:19`).
- **Open**: a plan found by `Plan:` but not written in this run gets the plan check only, no reviewer (Undecided U1).
- **Check owner**: prompt.

| Input | Rejects or failure | How | Check owner | On failure |
|---|---|---|---|---|
| gap, oversized task or Consumes mismatch | plan revised | one M revise call | prompt `SKILL.md:99` | plan file changed; check reruns (implied) |
| design choice found at plan check | split stops | attended: asks the user; auto: escalates to complex, then Option choice | prompt `SKILL.md:99`, `auto.md:27` | no implement call yet |
| level-1 blocking findings | level 1 revised once | one M revise call; a design choice or wrong proposal line: attended asks the user first; auto runs Option choice, writes the winner into the proposal, then one revise call (a wrong proposal line: re-plan from `planning.md` step 1) | prompt `planning.md:8`, `auto.md:32-33` | proposal changes before the plan |
| level-1 plan reviewed, slice list shown | user stop on the slice list | attended: waits for approval; auto: the review stands as approval, continue at `planning.md` step 2 | prompt `planning.md:9`, `auto.md:31` | no slice item or plan yet |
| slice result contradicts a seam | seam changes first | seam table fixed, every slice plan rechecked | prompt `planning.md:16-18` | slice plans rechecked |
| slice 0 result contradicts a proposal decision | slice stops | attended: asks the user, the proposal changes first; auto: Option choice, winner written into the proposal, re-plan from `planning.md` step 1 | prompt `planning.md:17`, `auto.md:33` | proposal changes before the plan |

#### 2f. Resume and 2g. Fresh split

- **Input**: an approved plan with ledger lines, or a new split.
- **Accepts**: resume checks that each `Task <N>: done <sha>` sha is in the item worktree's `git log` and that `git status --porcelain` is empty, then states `done: <N list>, next: <N>` and continues without waiting (`SKILL.md:110-112`).
  An unapproved or new plan runs the plan check and the split gate (`SKILL.md:114`); a clean resume does not rerun the plan check (`SKILL.md:111`).
  A fresh split states task, calls, files, depends-on and plan path in at most 5 lines and waits (`SKILL.md:118`); auto takes the plan review (complex) or the main session's split (simple) as approval (`auto.md:30`).
- **Check owner**: prompt.

| Input | Rejects or failure | How | Check owner | On failure |
|---|---|---|---|---|
| sha missing from `git log` | resume stops | attended: asks the user; auto: redoes that task and every later one | prompt `SKILL.md:113`, `auto.md:28` | worktree as found |
| dirty worktree | resume stops | attended: asks; auto: final report and stop (another session may own it) | prompt `SKILL.md:113`, `auto.md:29` | worktree untouched |
| user asks changes to the split | split revised | M revise call with the user's words, then asks again | prompt `SKILL.md:120` | no implement call |
| user declines the plan | plan dropped | split without it, state the new split, continue at step 3 | prompt `SKILL.md:121` | plan file stays unused |

### 3. Implement

Serves: High quality, Consistency, Lower cost at kept quality.

- **Input**: one call: its plan task verbatim and every `Ruling:` touching it, or interface lines the main session lists when 2+ planless calls share an interface (`SKILL.md:127-128`).
- **Accepts**: each call uses `luna-bank:implementer` (opencode: `implementer`) with `model` and effort from `pick-model`, and its brief names the task worktree (`SKILL.md:36,125`).
  Calls in a task run in dependency order; no brief states as done what a later call creates (`SKILL.md:126`).
  Orchestrate stays verifier-only: the brief states what test to add, the implementer decides the red-green flow (`SKILL.md:131`).
  The implementer edits only listed files, writes the test red first, commits its own files, never stashes, runs a runnable path once on real inputs, and reports in at most 15 lines (`agents/implementer.md:13-34`).
  On Claude Code only, the Agent `isolation` parameter is removed for implementer, reviewer, researcher, thinker and Explore spawns and for briefs naming `.worktrees/` (`bin/feature/agent-isolation.mjs:9-20`, wired at `hooks/hooks.json:169`); opencode and pi have no such hook.
  With the user naming Orca, `orca-dispatch` replaces implement, fix, plan and proposal spawns (`agent-skills/orchestration/orca-dispatch/SKILL.md:6-9`).
- **Open**: no wait limit or give-up rule for a stalled subagent (Open O1).
- **Check owner**: prompt; code for isolation (Claude Code only).

| Input | Rejects or failure | How | Check owner | On failure |
|---|---|---|---|---|
| two calls' interface lines conflict | launch stops | settled before launch; a design choice goes to the user (auto: Option choice, written to a file) | prompt `SKILL.md:129`, `auto.md:34` | no call launched |
| implementer meets a contradiction or missing fact | call stops | report names the blocker with `file:line` | prompt `agents/implementer.md:11` | partial or no commit; simple tier escalates (`SKILL.md:84`); complex tier: unspecified (Open O3) |
| implementer needs a file outside the brief | edit refused | blocker | prompt `agents/implementer.md:14` | as the row above |
| subagent reaches its tool-call cap | the call numbered cap and every later call blocked | bank guard `tool-cap-block` fires when `count >= cap` (implementer 60, default 60) | code `$MEMORY_BANK/guards/global/tool-cap-block/check.mjs:7-8,26-27`, `tool-cap-block/GUARD.md:8` (`effect: block`) | report lists what remains; the remainder is a new task, never a resumed agent (`delegate-to-subagent/SKILL.md:23`) |
| subagent starts a subagent | Agent call blocked | bank guard `no-nested-subagent` | code `$MEMORY_BANK/guards/global/no-nested-subagent/GUARD.md` | the subagent does the work or reports back |
| subagent stalls without error | none | no stated wait limit; `delegate-to-subagent/SKILL.md:3` advertises stalled-agent handling, its body `:17-23` has none | none | unspecified (Open O1) |

### 4. Verify

Serves: Verified, High confidence, No bugs from the process.

- **Input**: the worktree after one implement or fix call, `<base>` recorded as `git rev-parse HEAD` before the call (`SKILL.md:136`).
- **Accepts**: `git diff --stat <base>..HEAD` lists only the brief's files; the project's own test, lint and build commands pass; each reported deletion or rename is grepped; the reply gives pass/fail and the first error only (`SKILL.md:137`).
  With a plan, each step's `Expected:` matches real output (`SKILL.md:138`).
  Each new test failed on an assertion before the call, judged from the red output in the implementer's report (`SKILL.md:139`).
  Green with a plan: the main session appends `Task <N>: done <sha>`; a parallel batch is merged into the item worktree, checked again there, committed on green, and each clean task worktree is removed (`SKILL.md:143-144`).
- **Check owner**: prompt; the main session runs the commands.

| Input | Rejects or failure | How | Check owner | On failure |
|---|---|---|---|---|
| diff touches a file outside the brief | call rejected | fix call | prompt `SKILL.md:137` | commit stays; fix call commits on top (`agents/implementer.md:31`) |
| test, lint or build red | call rejected | fix call listing earlier attempts | prompt `SKILL.md:142`, `implementer-brief/SKILL.md:10` | as above; simple tier escalates at the second fix call; auto stops after more than 3 fix calls; attended complex: no cap (Open O4) |
| new test with no red evidence, or red on a missing module | test rejected as vacuous | fix call | prompt `SKILL.md:139` | as above |
| `Expected:` differs, plan wrong | plan corrected | `Ruling:` line appended | prompt `SKILL.md:138` | later briefs carry the ruling |
| parallel merge conflict | merge rejected | fix call in the item worktree with both intents and hunks | prompt `SKILL.md:145` | conflicted merge in item worktree |
| project has no test command, or the command cannot run | unspecified | none stated | none | unspecified (Open O2) |

### 5. Review

Serves: High quality, Verified, High confidence, No bugs from the process.

- **Input**: range `origin/main...HEAD` after `git fetch` (`SKILL.md:149`).
- **Accepts**: code diffs go to the `code-review` skill with args `origin/main <item path>`; docs, skills or specs go to one M `reviewer` per artifact with the task in the user's words, the plan's `Ruling:` lines and "flag anything beyond the ask" (`SKILL.md:150-152`).
  Auto complex tier adds an L reviewer; auto simple tier keeps one M (`auto.md:35`).
  Auto fixes real defects only (bug, factual error, contradiction, goal miss); nits, `UNVERIFIED` and beyond-the-ask findings go to the PR body (`auto.md:35`).
  Every review prompt names step 4's test command (`SKILL.md:153`).
  The reviewer runs the change, tags each premise `observed` or `inferred`, inventories replaced outputs, and returns APPROVE, CHANGES or REJECT in at most 15 lines (`agents/reviewer.md:16-35`).
  Blocking findings get a fix call, then step 4; other findings go to the PR body or the item's Todo (`SKILL.md:155-156`).
- **Open**: a missing or truncated reviewer report has no stated handling until the `delegate-to-subagent` line lands (Undecided U3, O11).
- **Check owner**: prompt; the main session triages.

| Input | Rejects or failure | How | Check owner | On failure |
|---|---|---|---|---|
| finding cites no `cmd→result` | not re-run | marked unverified in the PR body | prompt `SKILL.md:154` | PR body says so |
| blocking findings left after 2 rounds (simple tier: 1) | loop stops | attended: asks the user; auto: fix call, then the findings are named in the final report | prompt `SKILL.md:157`, `auto.md:35` | fixed commits on the branch |
| review returns no findings | none | step 6 (implied) | prompt `SKILL.md:155-157` | none |

### 6. Push and PR

Serves: Verified, High confidence, Autonomy.

- **Input**: the reviewed branch.
- **Accepts**: attended asks before push or PR; auto runs the yes path (`SKILL.md:161`, `auto.md:36`).
  On yes: `git fetch && git merge origin/main`, step 4 again, `git push -u origin <branch>`, PR body from the `pr` skill listing every `Ruling:` line, PR created, link given (`SKILL.md:162`).
  Every pass/fail or count claim in the PR body and final report is quoted as `cmd→result` from step 4 output (`SKILL.md:163`).
  Stacked PRs: a merged base's child is retargeted to `main` before merging; a dependent task branches from the parent branch and waits only until the parent has an open PR (`SKILL.md:164`).
  Auto done state: the run is done when the PR is open after the step 5 review, with no review after the PR opens; the user is messaged only at done or at a stop, and progress replies stay one line (`auto.md:41,43`).
- **Open**: the review verdict covers the pre-merge head, not the pushed head until the patch-id check lands (Undecided U4, O12).
- **Check owner**: prompt; code for push to a merged branch.

| Input | Rejects or failure | How | Check owner | On failure |
|---|---|---|---|---|
| user says no | no push | stop | prompt `SKILL.md:161` | branch local; unspecified next step |
| merge of `origin/main` conflicts or step 4 red after it | unspecified | none stated beyond step 4's fix call | prompt `SKILL.md:162` | unspecified |
| push of a branch whose PR is merged and none open | push denied | PreToolUse deny with a message to branch anew | code `bin/feature/git-guard.mjs:46-52` | nothing pushed |
| push when `gh` is unavailable or the PR list fails | push allowed | the guard checks the deny only when `ok` is true | code `bin/feature/git-guard.mjs:50`, `bin/infra/gh.mjs:8-11,18` | push goes through |
| merge of the PR | never automatic | auto final report asks for approval | prompt `auto.md:48` | PR open |

### 7. End

Serves: Time, Autonomy.

- **Input**: the open or merged PR.
- **Accepts**: the main session asks the user to run `/handoff` (it cannot invoke it); auto names it in the final report (`SKILL.md:168`, `auto.md:37`).
  A merged item is closed by `backlog sync`; a merged worktree is removed only when `git status --porcelain` is empty there (`SKILL.md:169-170`).
  Auto runs `echo auto-mode-off` before the final report, and the report names each follow-up as a command, never a question (`SKILL.md:17`, `auto.md:44`).
- **Check owner**: prompt; code for sync (`protocol/backlog.md:26`, `bin/feature/backlog.mjs:147`).

| Input | Rejects or failure | How | Check owner | On failure |
|---|---|---|---|---|
| worktree with uncommitted files | not removed | skip | prompt `SKILL.md:170` | worktree stays |
| PR not yet merged | item stays open | sync does not move it | code, see Interfaces | item open with its claim |

### A. Auto only: Idea phase and Option choice

Serves: Flexibility, Autonomy, High quality.

- **Input**: an answer or decision request, or a file change with no checkable finish line (`auto.md:7`).
- **Accepts**: 1-3 M `researcher` agents, one question each; an S agent writes their reports verbatim into `$MEMORY_BANK/work/<project>/docs/<date>-<slug>-report.md` (`auto.md:8`).
  An answer request stops with the report path (`auto.md:9`).
  Otherwise Option choice picks a winner, an S agent appends `## Decision` to the report, and a winner that changes files continues at step 2b on the named or a new item in this run (`auto.md:10-14`).
  The report is the decision record: no decision is written as a repo file of its own (`auto.md:10`); a `decision` item's Intent is rewritten to the winner's file-change finish line (`auto.md:14`).
  Option choice: two `thinker` agents (M and L); the same top pick wins; on a split, the smaller change for a fix, else the approach meeting more of the goal; one `researcher` and one rerun when a thinker's research request can flip the ranking (`auto.md:18`).
- **Check owner**: prompt; the thinker contract is `agents/thinker.md:14-27`, the researcher contract `agents/researcher.md:12-20`.

| Input | Rejects or failure | How | Check owner | On failure |
|---|---|---|---|---|
| winner changes no file | no item, no PR | final report with winner and report path; a `decision` item gets `backlog done <id>` as a command | prompt `auto.md:11` | report file only |
| finding outside the winner | no new item | final report and log `Open:` | prompt `auto.md:13` | none |
| irreversible or outward-facing action beyond the goal | action held | asks the user first | prompt `auto.md:49` | run waits |

## Invariants

- A run that claims an item handles one item, on one item worktree and one PR (`SKILL.md:65-67`).
- No item is claimed and no branch is switched in the main checkout (`bin/feature/backlog.mjs:65`, `bin/feature/git-guard.mjs:31-42`).
- Inside the loop, implementer subagents make every project file edit and commit their own call; the main session merges task branches and appends plan ledger lines (`SKILL.md:7,141,143`).
- `git stash` is never run (`SKILL.md:140`, `agents/implementer.md:31`).
- Every Agent call sets `model` and effort from `pick-model` (`SKILL.md:36`).
- Every implement or fix call is verified before the next call starts (`SKILL.md:135`).
- Every pass/fail or count claim in the PR body and final report quotes `cmd→result` (`SKILL.md:163`).
- In auto mode, a merge of the PR waits for the user's explicit approval (`auto.md:48`); the attended text states no merge rule.
- Reviewer, researcher and thinker agents change no file or git state (`agents/reviewer.md:14`, `agents/researcher.md:10`, `agents/thinker.md:12`).

## Interfaces

Reads from and writes to bank-memory:
- Backlog items, claims, `backlog add|claim|done|sync`, item states and the session-start item print: owned by `docs/spec/memory/README.md` ("Backlog item format", "Who writes what"); orchestrate is their main user.
- Plans in `$MEMORY_BANK/work/<project>/docs/*-plan.md`, ledger lines appended by the main session (`writing-plans/SKILL.md:16,173-181`).
- Idea phase reports in `$MEMORY_BANK/work/<project>/docs/*-report.md` (`auto.md:8`).
- Bank guards `auto-mode-override`, `tool-cap-block`, `no-nested-subagent` in `$MEMORY_BANK/guards/global/`, run by the guard engine (`docs/spec/memory/guards.md`).
  The guard `pull-main` is not listed: no orchestrate prompt uses it (it fires after any `gh pr merge`, `pull-main/GUARD.md:7-10`).

Reads from and writes to the repo:
- Proposals in `docs/proposals/` (`SKILL.md:89`); branches and worktrees under `.worktrees/`; PRs through `gh`.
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
| Skill | `agent-skills/orchestration/orchestrate/SKILL.md`, `references/auto.md`, `references/planning.md` |
| Accepted proposals | `docs/proposals/2026-10-24-orchestrate-briefs.md`, `docs/proposals/2026-10-25-orchestrate-one-item.md` |
| Decided proposal | `docs/proposals/2026-11-01-orchestrate-audit-fixes-options.md`: `## Decision` at `:27-35` ships fixes by SKILL.md text; fixes 3 and 11 are rejected for now at `:41` |
| Settled proposals (merged = accepted, ADR 0039) | `docs/proposals/2026-11-08-auto-mode-override-block.md`, `docs/proposals/2026-11-09-task-tiers-in-orchestrate.md`; their `Status:` lines stay as history |
| Proposal with no status line | `docs/proposals/2026-11-08-pstack-gap-import.md`: no status line; `## Decision` points to a bank report |
| Proposal, hook shipped | `docs/proposals/2026-11-10-agent-isolation-hook.md`: no status line; the hook is live (`hooks/hooks.json:169`) and the proposal records its live smoke results under `## Verification` |
| ADRs | `docs/adr/0042-orchestrate-one-item-loop.md` |
| Map | `docs/map.md:75`, `docs/overview/11-backlog-orchestrate.html` |
| Index | `docs/project-index.md` "orchestrate" |

## Open

### Code versus intent

One line each: `path:line`, what the prompt or code does, `intent:`, `(goal line)`.

- O1 `agent-skills/orchestration/delegate-to-subagent/SKILL.md:3,17-23`, `~/bank/guards/global/tool-cap-block/check.mjs:7-8`: a subagent in a tool-call loop is stopped by the per-role tool cap guard (`tool-cap-block`, e.g. implementer 60, default 60); a subagent stalled without tool calls (a hung command, a long model turn) has no wait limit, and the main session waits until the user interrupts. intent: a subagent with no progress past a max wall-clock wait is stopped and reported (Time, Autonomy).
- O2 `SKILL.md:137`: verify runs "the project's own test/lint/build commands" with no path for a project that has none or a command that cannot run, so an unchecked call can pass as green. intent: a call with no runnable check is reported unchecked, never green (Verified).
- O3 `SKILL.md:84-85`, `agents/implementer.md:11`: an implementer blocker escalates only a simple task; in a complex task the next action is unspecified. intent: an implementer blocker in a complex task has a named next action (Flexibility, Autonomy).
- O4 `SKILL.md:142`, `auto.md:42`: attended complex tasks have no cap on fix calls for a task's own checks; only auto stops after 3. intent: attended and auto runs stop after the same bounded number of fix calls (Time, Lower cost at kept quality).
- O5 `SKILL.md:26,135,149,161`, `auto.md:30`: `SKILL.md:26` excludes only the item, the planner and the plan review from an attended settled edit, so step 5 (`:149`) and step 6 (`:161`) apply by their text; step 4 is worded "after every implement or fix call" (`:135`) and a direct edit has no such call, so it is unstated whether step 4 applies, while auto runs step 4 and one step 5 round (`SKILL.md:30`). intent: the text states which steps an attended settled edit runs, the same as auto (Consistency, Verified).
- O6 `SKILL.md:3,28,40`: the loop names an answer or decision as a finish line, but the gate and description refuse questions and research, and attended steps 2-7 describe only file changes; an attended answer request has no steps. intent: the finish lines and the gate agree on whether an answer request runs (Flexibility, Consistency).
- O7 `SKILL.md:68`, `bin/feature/backlog.mjs:79-80`: a claim refused as `taken by <owner>` has no stated next action; the worktree is already created. intent: a refused claim has a named next action (Autonomy).
- O8 `SKILL.md:161-162`: after the user declines push, or after the `origin/main` merge conflicts, the next step is unspecified. intent: a declined push and a conflicting merge each have a named next step (Flexibility).
- O9 `SKILL.md:15,21,30`, `auto.md:7`: auto mode is entered only by the typed `/orchestrate auto`, and the Entry gate is skipped when the user typed `/orchestrate`; yet `SKILL.md:30` and `auto.md:7` define auto gate failures, so the auto gate rows in step 0 describe a path that cannot be reached. intent: the gate applies in auto, or the auto gate rows are dropped (Consistency).
- O10 `SKILL.md:92,114`: a flat plan found by `Plan:` goes to split after the main-session plan check only; intent: it gets one reviewer first unless the item's `## Notes` states who reviewed it (owner, U1) (High quality, No bugs from the process).
- O11 `agent-skills/orchestration/delegate-to-subagent/SKILL.md:25-28`: "Using the report" covers findings and work reports only; a missing, truncated or inconclusive report has no stated handling, so it can pass as done; intent: a line there states a missing, truncated or inconclusive report is a gap to route or report, never a pass (owner, U3) (Verified).
- O12 `agent-skills/orchestration/orchestrate/SKILL.md:149,162`: step 5 reviews `origin/main...HEAD` and step 6 then merges `origin/main` and re-runs step 4 only, so the verdict covers the pre-merge head; intent: step 6, after the `origin/main` merge, compares `git patch-id --stable` of the reviewed range with the pushed head and re-reviews when they differ; the check lives in orchestrate, not in a bank skill (owner, U4) (Verified, No bugs from the process).
- O13 `docs/proposals/2026-11-08-auto-mode-override-block.md:16,41`: the proposal says N=5 (`BANK_AUTO_MODE_EVERY`), the live guard defaults to 3 (`/Users/than.an/bank/guards/global/auto-mode-override/check.mjs:10`); intent: the proposal records 3; a per-CLI live smoke may later justify 5 (owner, U5) (Consistency).
- O14 `docs/proposals/2026-11-09-task-tiers-in-orchestrate.md:4`: the proposal is `Status: draft proposal` while its text is live in `SKILL.md:79-85` and `auto.md:30,35`; intent: the proposal's status is accepted; its two Open measures (role cost split, defect catch on simple tasks) stay follow-ups (owner, U6) (Consistency).

### Undecided

- U1 settled by the owner on 2026-11-14: a flat plan found by `Plan:`, not written in this run, gets one reviewer before split, unless the item's handoff (`## Notes`) states who reviewed it; a level-1 plan already gets the `planning.md` review.
  Today the prompt runs the main-session plan check only (`SKILL.md:92,114`); the change is O10.
  Proposal: `docs/proposals/2026-11-01-orchestrate-audit-fixes-options.md` (fixes 3 and 11).
- U3 missing, truncated or inconclusive subagent report: settled by the owner on 2026-11-14: a gap, never a pass; adopt one line in `delegate-to-subagent` "Using the report".
  Changes: new item O11.
  Proposal: `docs/proposals/2026-11-08-pstack-gap-import.md` (O2).
- U4 review verdict versus pushed head: settled by the owner on 2026-11-14: adopt the `git patch-id --stable` check in orchestrate step 6, after the `origin/main` merge, not in a bank skill.
  Changes: new item O12; the proposal's O3 placement in `ready-to-merge-claim` is replaced.
  Proposal: `docs/proposals/2026-11-08-pstack-gap-import.md` (O3).
- U5 auto-mode override cadence: settled by the owner on 2026-11-14: every 3rd main-agent tool call, as the live guard runs; a smoke may later justify 5.
  Changes: new item O13.
  Proposal: `docs/proposals/2026-11-08-auto-mode-override-block.md`.
- U6 simple/complex tier design: settled by the owner on 2026-11-14: accept the proposal as it stands; its two measures stay follow-ups.
  Changes: new item O14.
  Proposal: `docs/proposals/2026-11-09-task-tiers-in-orchestrate.md`.
