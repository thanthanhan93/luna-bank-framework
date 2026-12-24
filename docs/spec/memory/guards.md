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

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| declaration and fixtures | normal | valid in-scope declarations and their fire and pass fixtures pass validation | - |
| declaration | missing required field | reports validation error; check exits 1 | declaration unchanged |
| declaration | missing frontmatter | reports validation error; check exits 1 | declaration unchanged |
| id | not the folder name | reports validation error | declaration unchanged |
| id | invalid slug | reports validation error | declaration unchanged |
| id | too long | reports validation error | declaration unchanged |
| id | duplicated across scopes | reports validation error | declaration unchanged |
| event and effect | unsupported pair | reports validation error | runtime skips the invalid guard at that moment |
| event and effect | multiple effects | reports validation error | runtime skips the invalid guard at that moment |
| opencode or agy pre-compact block | declared | warns that the cell is not routed on opencode and on agy | no pre-compact check on either CLI |
| `cli` field | present | warns that it is ignored | declaration is not limited to that CLI |
| match keys | invalid regex | reports validation error | runtime fails that guard open |
| match keys | unknown key | reports validation error | runtime fails that guard open |
| match keys | no match key and no check script | reports validation error | runtime fails that guard open |
| fixtures | missing fire case | reports failed fixture names | declaration unchanged; fix fixtures and rerun |
| fixtures | missing pass case | reports failed fixture names | declaration unchanged; fix fixtures and rerun |
| fixtures | invalid case | reports failed fixture names | declaration unchanged; fix fixtures and rerun |
| fixtures | mismatched case | reports failed fixture names | declaration unchanged; fix fixtures and rerun |

### 2. Dispatcher entry

**Trigger/Input**: adapter calls `bank guard run` with moment, CLI and canonical event JSON.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| event | normal | dispatcher reads guards and selects those in global or event project scope for the moment | - |
| arguments or event | missing | no guard reply; exit 0 | action proceeds; nothing recorded |
| arguments or event | invalid JSON | no guard reply; exit 0 | action proceeds; nothing recorded |
| arguments or event | unsupported moment | no guard reply; exit 0 | action proceeds; nothing recorded |
| arguments or event | unsupported CLI | no guard reply; exit 0 | action proceeds; nothing recorded |
| dispatcher | crashes | no blocking decision from that failure | action proceeds; a crash may be logged |
| dispatcher | cannot start | no blocking decision from that failure | action proceeds; a crash may be logged |

### 3. Target and decide

**Trigger/Input**: in-scope guards, event and dispatch deadline.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| targeted guard | normal | records a run, evaluates match keys and then the optional check; a match-only guard fires on a match | - |
| declarations | no guard declared | no signal and no reply | - |
| session with declarations | first routed event | records a dispatcher heartbeat even if no guard targets that moment | - |
| guard | unreadable | records an error and skips that guard | other targeted guards can still decide |
| guard | unknown effect | records an error and skips that guard | other targeted guards can still decide |
| guard | invalid cell | records an error and skips that guard | other targeted guards can still decide; invalid-cell error is not included in user notice |
| guard | invalid regex | records an error and skips that guard | other targeted guards can still decide |
| match prefilter | does not match | check is not run and guard does not fire | run remains recorded |
| check | throws | records an error and skips that guard | other guards can still decide |
| check | exits without a valid result | records an error and skips that guard | other guards can still decide |
| check | exceeds its deadline | records an error and skips that guard | other guards can still decide; timed-out check is killed and its state may be partial |
| dispatch | deadline passes | records timeout and replies with fires decided so far | undecided guards fail open; later signals are dropped |
| dispatch | host kills the hook (SIGTERM) | records host-killed and exits 143 | the host already treats the hook as failed open; the record keeps the kill visible |
| state directory | cannot be created | logs a diagnostic and runs the check without a state directory | check decides with empty state path |

### 4. Reply

**Trigger/Input**: decided fires and guard or dispatcher errors for one event.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| fires | normal: block and inject | block wins; all messages are included with block messages first | - |
| fires | inject only | returns additional context for the moment | - |
| non-quiet guard or dispatcher error | first in session | offers a user notice in the reply and claims its notice marker after stdout accepts it | host delivery depends on adapter |
| stdout | write fails | notice marker is not claimed | next event can offer that notice again |
| reply lost after stdout | adapter error | no effect delivered | action proceeds; claimed notice is not repeated |
| reply lost after stdout | timeout | no effect delivered | action proceeds; claimed notice is not repeated |

### 5. Record signals

**Trigger/Input**: guard or dispatcher event, project, session and current date.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| signal | normal | appends a local per-project, per-session record; unresolved project uses global scope | - |
| new session signal file | normal | prunes signal files older than `windows.signal_days` | - |
| bank | missing | signal is not written | counts can be lower than actual events |
| signal destination directory | missing | creates `.cache/guards/<project>` and writes the signal | - |
| bank or signal destination | unwritable | signal is not written | counts can be lower than actual events |
| signal after dispatch answer | deadline already passed | signal is discarded | counts omit late decisions |

### 6. Read: list, show and absence

**Trigger/Input**: `bank guard list`, `bank guard show`, guard UI or `bank check`; declarations, local signals and session logs.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| list | normal | prints a row per guard with signal counts, last fire date and behaviour | - |
| show | normal | prints declaration, message, fixture and signal counts and check source when present | - |
| `bank check` | in-scope eligible session lacks a dispatcher record | warns about missing dispatcher records | warning cannot distinguish a missing plugin from no routed event |
| show id | unknown | prints `bank: guard show: unknown guard <id>` on stderr and exits 2 | nothing shown; pick an id from `bank guard list` and retry |
| show id | ambiguous without scope | reports error and exits 2 | nothing shown; specify a valid scope and retry |
| bank | missing | reports missing bank and exits 2 | no list or detail |
| signal file or line | unreadable | skips unreadable data | counts can be incomplete |
| signal file or line | malformed | skips unreadable data | counts can be incomplete |

### 7. Host-load and learned-skill guards

**Trigger/Input**: a Bash command before the tool runs (`host-load-block`); a Bash, Read or Skill call after the tool runs (`skill-nudge`).

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| Bash command | inline busy loop (`for(;;)` in `node -e`, `while true; do :; done`) or a stress tool (`stress-ng`) | blocked (`host-load-block`) | command not run; load the host with parallel copies of the real tests instead |
| Bash command | runs a script by path (`./x.mjs`, `dir/x.sh`) that holds a busy loop, directly or through one more script | blocked (`host-load-block`) | command not run |
| Bash command | a loop that breaks on a regex miss, a test run, or a script without a busy loop | allowed | - |
| Bash command | matches the `match-command` of an in-scope learned skill the session has not loaded | `skill-nudge` injects after-tool context naming the skill, never the raw command, and never blocks; it fires consistently with the framework skill matcher on quoted and heredoc mentions | - |
| session | loaded the skill by the Skill tool, a Read of its `SKILL.md`, or a Bash command reading its `SKILL.md` | no nudge; a heredoc mention of `SKILL.md` does not count as loaded | - |
| project learned skill | cwd in another project | no nudge; it fires in its own project and that project's worktrees, and a global skill fires in every project | - |
| subagent (own `agent_id`) | the main session loaded the skill | nudge still fires for the subagent until the subagent loads it | - |
| session | loaded no skill, or no state directory | nothing written to the state directory; the nudge still fires without one | - |

## Invariants

- A guard reply never grants permission; a block denies or context is injected.
- A guard check runs in a separate killable process.
- Guard matching and checks fail open for the affected guard.
- The engine reads declarations for each dispatch; it does not write guard declarations.

## Reference

- `docs/adr/0041-guards-definition-and-engine.md`; `docs/adr/0032-memory-bank.md`.
- `docs/proposals/2026-11-06-guard-engine-v2.md`; `docs/map.md`.
- `docs/research/cli-effect-parity/matrix.md` records CLI observations.

## Open

- Whether to add mutation testing for match keys and checks now that match-only fixtures run under `bank check`.
- Claude Code auto-compact blocking and subagent event identity require current live verification before reliance.
