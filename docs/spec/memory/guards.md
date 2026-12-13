# Memory: guards

## Purpose

Guards serve `docs/goals.md` "bank-memory" by checking declared behaviour at agent events and delivering a block or context when a guard fires.

## Terms

Guard, witness, project and scope are owned by `prompts/protocol/glossary.md`.
A **bank guard** is a declaration under `guards/<scope>/<id>/`; framework checks are covered by [adapters](adapters.md).
A **moment** is `prompt-submit`, `before-tool`, `after-tool`, `pre-compact` or `subagent-start`.
A **cell** is a supported moment and effect pair: prompt-submit block or inject, before-tool block, after-tool inject, pre-compact block, or subagent-start inject.
A **signal** is a local record of a dispatcher heartbeat, guard run, fire or error.
**Fail open** means the affected guard does not block the action when it cannot decide.

## Owners

- `prompts/protocol/glossary.md` § Guard owns the definition and witness.
- `prompts/protocol/guard.md` owns declarations, checks, effects, fixtures, commands and CLI limits.
- `prompts/protocol/protocol.md` § Guards owns agent use of guards.
- [adapters](adapters.md) owns event wiring and host reply translation.
- Bank guards `host-load-block`, `skill-nudge`: maintained under `guards/global/` and run by this engine; Step 7 states what each does.

## Interfaces

- **Bank**: reads guard declarations, optional checks and fixtures, session logs and configuration; writes local guard signals and check state.
- **Adapters**: receive canonical events, return block or context replies and report errors where the host supports them.
- **User**: `bank check`, `bank guard list`, `bank guard show` and the UI expose guard validation, declarations and signals.

## Steps

### 1. Author and lint

**Trigger/Input**: user or agent edits guard folders; `bank check` reads declarations, fixtures and checks.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| declaration and fixtures | normal | valid in-scope declarations and their fire and pass fixtures pass validation | - | test: bin/feature/bank/check.test.mjs "check: valid in-scope declarations and their fire and pass fixtures pass validation" |
| declaration | missing required field | reports validation error; check exits 1 | declaration unchanged | test: bin/feature/bank/check.test.mjs "check: a guard missing a field is named by id, other guards stay clean" |
| declaration | missing frontmatter | reports validation error; check exits 1 | declaration unchanged | test: bin/feature/bank/check.test.mjs "check: GUARD.md without frontmatter is a bad line under guards/<scope>/<id>, exit 1" |
| id | not the folder name | reports validation error | declaration unchanged | test: bin/entity/guard-lint.test.mjs "guardProblems: id must equal the folder name, be a slug and fit the length cap" |
| id | invalid slug | reports validation error | declaration unchanged | test: bin/entity/guard-lint.test.mjs "guardProblems: id must equal the folder name, be a slug and fit the length cap" |
| id | too long | reports validation error | declaration unchanged | test: bin/entity/guard-lint.test.mjs "guardProblems: id must equal the folder name, be a slug and fit the length cap" |
| id | duplicated across scopes | reports validation error | declaration unchanged | test: bin/entity/guard-lint.test.mjs "folderProblems: an id in two scopes is named at each in-scope site" |
| event and effect | unsupported pair | reports validation error | runtime skips the invalid guard at that moment | test: bin/entity/guard-lint.test.mjs "guardProblems: a pair outside CELLS is bad (before-tool inject, after-tool block, pre-compact inject, subagent-start block)"; test: bin/feature/guard/guard-dispatch.test.mjs "dispatch: a pair outside CELLS is skipped, recorded as not-a-cell, and gives no systemMessage while other guards still decide" |
| event and effect | multiple effects | reports validation error | runtime skips the invalid guard at that moment | test: bin/entity/guard-lint.test.mjs "guardProblems: more than one effect is bad even when each pair is a cell"; test: bin/feature/guard/guard-dispatch.test.mjs "dispatch: a guard declaring more than one effect is an unknown-effect error, never decided, and other guards still decide" |
| opencode or agy pre-compact block | declared | warns that the cell is not routed on opencode and on agy | no pre-compact check on either CLI | test: bin/entity/guard-lint.test.mjs "guardProblems: pre-compact block warns as unrouted on opencode and agy, exit-safe (no bad)" |
| `cli` field | present | warns that it is ignored | declaration is not limited to that CLI | test: bin/entity/guard-lint.test.mjs "guardProblems: a leftover cli key is a warning, not an error" |
| match keys | invalid regex | reports validation error | runtime fails that guard open | test: bin/entity/guard-lint.test.mjs "guardProblems: match-command and match-content must compile" |
| match keys | unknown key | reports validation error | runtime fails that guard open | test: bin/entity/guard-lint.test.mjs "guardProblems: a key starting match that is not a match key is rejected"; test: bin/feature/guard/guard-dispatch.test.mjs "dispatch: an unknown match key records error and fails open while other guards still decide" |
| match keys | no match key and no check | reports validation error | runtime fails that guard open | test: bin/entity/guard-lint.test.mjs "guardProblems: neither match nor check.mjs is rejected, either one alone passes" |
| fixtures | missing fire case | reports failed fixture names | declaration unchanged; fix fixtures and rerun | test: bin/feature/guard/guard-check.test.mjs "runFixtures: zero fixtures -> no-fixtures; only fire -> missing-pass; only pass -> missing-fire" |
| fixtures | missing pass case | reports failed fixture names | declaration unchanged; fix fixtures and rerun | test: bin/feature/guard/guard-check.test.mjs "runFixtures: zero fixtures -> no-fixtures; only fire -> missing-pass; only pass -> missing-fire" |
| fixtures | invalid case | reports failed fixture names | declaration unchanged; fix fixtures and rerun | test: bin/feature/guard/guard-check.test.mjs "runFixtures: unparsable json, bad expect, missing event are named" |
| fixtures | mismatched case | reports failed fixture names | declaration unchanged; fix fixtures and rerun | test: bin/feature/guard/guard-check.test.mjs "runFixtures: wrong outcome lists the fixture name" |

### 2. Dispatcher entry

**Trigger/Input**: adapter calls `bank guard run` with moment, CLI and canonical event JSON.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| event | normal | dispatcher reads guards and selects those in global or event project scope for the moment | - | test: bin/feature/guard/guard-dispatch.test.mjs "dispatch: selects global and event-project guards for the moment, skipping other projects and moments" |
| arguments or event | missing | no guard reply; exit 0 | action proceeds; nothing recorded | test: bin/bank-cli.test.mjs "bank guard run: unknown or missing moment or cli is silent exit 0" |
| arguments or event | invalid JSON | no guard reply; exit 0 | action proceeds; nothing recorded | test: bin/bank-cli.test.mjs "bank guard run: empty, blank or bad stdin is silent exit 0" |
| arguments or event | unsupported moment | no guard reply; exit 0 | action proceeds; nothing recorded | test: bin/bank-cli.test.mjs "bank guard run: unknown or missing moment or cli is silent exit 0" |
| arguments or event | unsupported CLI | no guard reply; exit 0 | action proceeds; nothing recorded | test: bin/bank-cli.test.mjs "bank guard run: unknown or missing moment or cli is silent exit 0" |
| dispatcher | crashes | no blocking decision from that failure | action proceeds; a crash may be logged | test: bin/feature/guard/guard-dispatch.test.mjs "dispatch: dispatcher crash logs diagnostic and returns no blocking decision" |
| dispatcher | cannot start | no blocking decision from that failure | action proceeds; a crash may be logged | test: bin/bank-cli.test.mjs "bank guard run: when dispatcher cannot start, no blocking decision is emitted" |

### 3. Target and decide

**Trigger/Input**: in-scope guards, event and dispatch deadline.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| targeted guard | normal | records a run, evaluates match keys and then the optional check; a match-only guard fires on a match | - | test: bin/feature/guard/guard-dispatch.test.mjs "dispatch: targeted guard records run, evaluates match then optional check; match-only fires on match" |
| declarations | no guard declared | no signal and no reply | - | test: bin/bank-cli.test.mjs "bank guard run: no guard declared prints nothing and writes nothing" |
| session with declarations | first routed event | records a dispatcher heartbeat even if no guard targets that moment | - | test: bin/feature/guard/guard-dispatch.test.mjs "dispatch: one dispatcher heartbeat per session when any guard exists, whatever the moment" |
| guard | unreadable | records an error and skips that guard | other targeted guards can still decide | test: bin/feature/guard/guard-dispatch.test.mjs "dispatch: unreadable declaration is recorded and the other guards still run" |
| guard | unknown effect | records an error and skips that guard | other targeted guards can still decide | test: bin/feature/guard/guard-dispatch.test.mjs "dispatch: an effect outside the vocabulary is an error and does nothing" |
| guard | invalid cell | records an error and skips that guard | other targeted guards can still decide; invalid-cell error is not included in user notice | test: bin/feature/guard/guard-dispatch.test.mjs "dispatch: a pair outside CELLS is skipped, recorded as not-a-cell, and gives no systemMessage while other guards still decide" |
| guard | invalid regex | records an error and skips that guard | other targeted guards can still decide | test: bin/feature/guard/guard-dispatch.test.mjs "dispatch: hand-edited bad regex in match-command records error and fails open while other guards still decide" |
| match prefilter | does not match | check is not run and guard does not fire | run remains recorded | test: bin/feature/guard/guard-check.test.mjs "decide: match only, hit fires, miss does not, check.mjs not run on a miss" |
| check | throws | records an error and skips that guard | other guards can still decide | test: bin/feature/guard/guard-dispatch.test.mjs "dispatch: a check.mjs that throws is an error record and does not stop other guards" |
| check | exits without a valid result | records an error and skips that guard | other guards can still decide | test: bin/feature/guard/guard-dispatch.test.mjs "dispatch: check exiting without a valid result records error and lets other guards decide" |
| check | exceeds its deadline | records an error and skips that guard | other guards can still decide; timed-out check is killed and its state may be partial | test: bin/feature/guard/guard-dispatch.test.mjs "dispatch: a check.mjs that never settles ends as an error record before the deadline" |
| dispatch | deadline passes | records timeout and replies with fires decided so far | undecided guards fail open; later signals are dropped | test: bin/feature/guard/guard-dispatch.test.mjs "dispatch: a block decided before the deadline still holds when another guard runs past it" |
| dispatch | host kills the hook (SIGTERM) | records host-killed and exits 143 | the host already treats the hook as failed open; the record keeps the kill visible | test: bin/bank-cli.test.mjs "bank guard run: SIGTERM from the host records one host-killed signal and exits 143" |
| state directory | cannot be created | logs a diagnostic and runs the check without a state directory | check decides with empty state path | test: bin/feature/guard/guard-dispatch.test.mjs "dispatch: unwritable state directory logs diagnostic and runs check with empty state path" |

### 4. Reply

**Trigger/Input**: decided fires and guard or dispatcher errors for one event.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| fires | normal: block and inject | block wins; all messages are included with block messages first | - | test: bin/feature/guard/guard-reply.test.mjs "block beats inject, and all messages are joined block first" |
| fires | inject only | returns additional context for the moment | - | test: bin/feature/guard/guard-dispatch.test.mjs "dispatch: several inject guards join into one reply with every id" |
| non-quiet guard or dispatcher error | first in session | offers a user notice in the reply and claims its notice marker after stdout accepts it | host delivery depends on adapter | test: bin/bank-cli.test.mjs "bank guard run: first error in session prints user notice and claims marker after stdout accepts it" |
| stdout | write fails | notice marker is not claimed | next event can offer that notice again | test: bin/feature/guard/guard-dispatch.test.mjs "dispatch: a reply never sent does not consume the first-error notice" |
| reply lost after stdout | adapter error | no effect delivered | action proceeds; claimed notice is not repeated | test: adapters/opencode/bank-guards.test.mjs "bank guard run: reply lost after stdout on adapter error delivers no effect and does not repeat claimed notice" |
| reply lost after stdout | timeout | no effect delivered | action proceeds; claimed notice is not repeated | none |

### 5. Record signals

**Trigger/Input**: guard or dispatcher event, project, session and current date.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| signal | normal | appends a local per-project, per-session record; unresolved project uses global scope | - | test: bin/entity/guard-signal.test.mjs "appendSignal: appends local per-project per-session records and routes unresolved project to global" |
| new session signal file | normal | prunes signal files older than `windows.signal_days` | - | test: bin/entity/guard-signal.test.mjs "appendSignal: a new session file prunes signal files older than 30 days, keeps newer ones and other files" |
| bank | missing | signal is not written | counts can be lower than actual events | test: bin/entity/guard-signal.test.mjs "appendSignal: creates missing .cache/guards/<project>, but not a missing bank" |
| signal destination directory | missing | creates `.cache/guards/<project>` and writes the signal | - | test: bin/entity/guard-signal.test.mjs "appendSignal: creates missing .cache/guards/<project>, but not a missing bank" |
| bank or signal destination | unwritable | signal is not written | counts can be lower than actual events | test: bin/feature/guard/guard-dispatch.test.mjs "dispatch: an unwritable signal store does not change the reply" |
| signal after dispatch answer | deadline already passed | signal is discarded | counts omit late decisions | test: bin/feature/guard/guard-dispatch.test.mjs "dispatch: signals arriving after dispatch deadline are discarded and omitted from counts" |

### 6. Read: list, show and absence

**Trigger/Input**: `bank guard list`, `bank guard show`, guard UI or `bank check`; declarations, local signals and session logs.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| list | normal | prints a row per guard with signal counts, last fire date and behaviour | - | test: bin/feature/guard/guard-list.test.mjs "list: one row per guard with counts, last fire date and behaviour" |
| show | normal | prints declaration, message, fixture and signal counts and check source when present | - | test: bin/feature/guard/guard-show.test.mjs "show: normal run prints declaration, message, fixture and signal counts, and check.mjs when present" |
| `bank check` | in-scope eligible session lacks a dispatcher record | warns about missing dispatcher records | warning cannot distinguish a missing plugin from no routed event | test: bin/feature/bank/check.test.mjs "check: in-scope eligible session without dispatcher record warns" |
| show id | unknown | prints `bank: guard show: unknown guard <id>` on stderr and exits 2 | nothing shown; pick an id from `bank guard list` and retry | test: bin/feature/guard/guard-show.test.mjs "show: unknown id -> exit 2 and message on stderr, stdout empty" |
| show id | ambiguous without scope | reports error and exits 2 | nothing shown; specify a valid scope and retry | test: bin/feature/guard/guard-show.test.mjs "show: id in two scopes -> exit 2 naming both scopes; --scope picks one and exits 0" |
| bank | missing | reports missing bank and exits 2 | no list or detail | test: bin/bank-cli.test.mjs "bank guard list and guard show on missing bank report NO_BANK and exit 2" |
| signal file or line | unreadable | skips unreadable data | counts can be incomplete | test: bin/feature/guard/guard-list.test.mjs "list and show: unreadable signal files are skipped without failing and valid counts remain" |
| signal file or line | malformed | skips unreadable data | counts can be incomplete | test: bin/feature/guard/guard-list.test.mjs "list and show: malformed signal lines are skipped and valid counts remain" |

### 7. Host-load and learned-skill guards

**Trigger/Input**: a Bash command before the tool runs (`host-load-block`); a Bash, Read or Skill call after the tool runs (`skill-nudge`).

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| Bash command | inline busy loop (`for(;;)` in `node -e`, `while true; do :; done`) or a stress tool (`stress-ng`) | blocked (`host-load-block`) | command not run; load the host with parallel copies of the real tests instead | test: guards/global/host-load-block/host-load-block.test.mjs "fixtures pass" |
| Bash command | runs a script by path (`./x.mjs`, `dir/x.sh`) that holds a busy loop, directly or through one more script | blocked (`host-load-block`) | command not run | test: guards/global/host-load-block/host-load-block.test.mjs "blocks a command that runs a script file holding a busy loop, directly or through another script; allows a script without one" |
| Bash command | a loop that breaks on a regex miss, a test run, or a script without a busy loop | allowed | - | test: guards/global/host-load-block/host-load-block.test.mjs "fixtures pass"; test: guards/global/host-load-block/host-load-block.test.mjs "blocks a command that runs a script file holding a busy loop, directly or through another script; allows a script without one" |
| Bash command | matches the `match-command` of an in-scope learned skill the session has not loaded | `skill-nudge` injects after-tool context naming the skill, never the raw command, and never blocks; it fires as the framework skill matcher (`matchCommand`, `runsCommand`) decides on a probe table that includes quoted and heredoc mentions | - | test: guards/global/skill-nudge/skill-nudge.test.mjs "parity: check.mjs agrees with framework matchCommand/runsCommand on a probe table"; test: guards/global/skill-nudge/skill-nudge.test.mjs "GUARD.md passes guardProblems lint with zero errors and warnings, and never blocks" |
| session | loaded the skill by the Skill tool, a Read of its `SKILL.md`, or a Bash command reading its `SKILL.md` | no nudge; a heredoc mention of `SKILL.md` does not count as loaded | - | test: guards/global/skill-nudge/skill-nudge.test.mjs "loaded-skill detection mirrors skill-use.mjs: Skill, Read SKILL.md, and Bash SKILL.md suppress fire; quoted/heredoc mention does not" |
| project learned skill | cwd in another project | no nudge; it fires in its own project and that project's worktrees, and a global skill fires in every project | - | test: guards/global/skill-nudge/skill-nudge.test.mjs "scope: project skill fires only in its own project (including worktrees), global fires everywhere; parity with project(cwd)" |
| subagent (own `agent_id`) | the main session loaded the skill | nudge still fires for the subagent until the subagent loads it | - | test: guards/global/skill-nudge/skill-nudge.test.mjs "subagent isolation: main loading a skill does not suppress fire for a subagent with distinct agent_id" |
| session | loaded no skill, or no state directory | nothing written to the state directory; the nudge still fires without one | - | test: guards/global/skill-nudge/skill-nudge.test.mjs "writes nothing to ctx.state.dir when session does not load a skill; fails open without state dir" |

## Invariants

| Behaviour | Proven by |
|---|---|
| A guard reply never grants permission; a block denies or context is injected. | test: bin/feature/guard/guard-dispatch.test.mjs "invariant: guard dispatch never grants permission; replies only deny, block, or inject context" |
| A guard check runs in a separate killable process. | test: bin/feature/guard/guard-check.test.mjs "invariant: check.mjs runs in a separate killable process" |
| Guard matching and checks fail open for the affected guard. | test: bin/feature/guard/guard-dispatch.test.mjs "invariant: guard matching and check errors fail open for the affected guard" |
| The engine reads declarations for each dispatch; it does not write guard declarations. | test: bin/feature/guard/guard-dispatch.test.mjs "invariant: engine reads declarations on each dispatch and never writes guard files" |

## Reference

- `docs/adr/0041-guards-definition-and-engine.md`; `docs/adr/0032-memory-bank.md`.
- `docs/proposals/2026-11-06-guard-engine-v2.md`; `docs/map.md`; `docs/overview/10-guard-engine.html`.
- `docs/research/cli-effect-parity/matrix.md` records CLI observations.

## Open

### Code versus intent

None identified.

### Undecided

- Whether to add mutation testing for match keys and checks now that match-only fixtures run under `bank check`.
- Claude Code auto-compact blocking and subagent event identity require current live verification before reliance.
