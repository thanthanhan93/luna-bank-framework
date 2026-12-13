# Memory: curator

## Purpose

Curate serves `docs/goals.md` "curate": it turns settled session logs into knowledge notes, rules and learned skills in the bank, with the user approving every rule and skill.

## Terms

Run, unit, batch, curate claim, group, target, skip, decision slice and decision ledger: `prompts/commands/curate/references/terms.md`.
Scope, project: `prompts/protocol/glossary.md`.

- **Closed**: frontmatter `closed: <timestamp>`; a stub with it is always closed; a log is closed while its mtime is at most `closed` plus `windows.log_closed_tolerance_ms`.
- **Session ended**: two-question gate shared by curate (`prep`, `curate-bg`) and `log-sweep` (`bin/entity/log-list.mjs`): (1) closed and unmodified within `windows.log_closed_tolerance_ms` settles at once; (2) otherwise, if `session:` traces to a Claude (`~/.claude/sessions/<pid>.json`) or opencode (`.cache/opencode-sessions/<pid>.json`) pid, live holds (even idle over 2h) and dead (`ESRCH`) settles at once; with no traceable pid, idle at least `windows.session_idle_ms` (2h) settles.
- **Settled log**: a readable non-stub log whose session ended and that is not held by an open run.
- **Noise**: an orphan stub (no log of its session) whose session ended, or a unit whose log holds no curatable line under `Lessons:`, `Failures:` or `Facts:`.
- **Open run**: a `running` or `ready` run; its unit and noise files are **held**: no other run takes them.
- **Run states** (`status.json`): `running`, `ready`, `failed`, and `reviewed` once `committed.txt` exists; a `running` run not updated for `curate.lock_stale_ms` reads as `failed`; a `ready` run stays ready at any age.
- **Run dir content**: a run's notes (`stage/knowledge/`) and drafts (`draft/`) live in the run dir and reach the bank only through `apply`.
- **Error class** (`CLASSES`), set by validate and verify: `format` (the next step cannot parse or use the output: the run fails after the role's one retry), `omission` (something left out: accepted after the retry, recorded), `item` (one bad candidate, report or draft: that item drops after the retry, the run goes on).
- **Drop**: a claim removed at validate (`unknown-project:<s>` or `invalid: <problem>`), or a writer report or draft removed by `verify --final` or by `apply` (`target-changed`).
- **Outcome**: a writer manifest entry or a drafter draft; **resolved** when applied, declined or skipped; **unresolved** when dropped, refused, vetoed or undecided.
- **Failure class**: `infra` (model, auth, budget, router, preflight: a retry cannot help), `timeout` (a timed-out or stuck-killed role call), else `content`.
- **Cooldown**: the project's newest non-manual failed run is younger than `FAILED_COOLDOWN_MS`.
- **Breaker**: the `BREAKER_FAILS` newest run-ledger lines of any project are all `infra` failures.
- **Lock**: one global background lock `.cache/curate/bg.lock`; a lock whose recorded holder pid lives is kept at any age; a lock with a dead holder pid is taken over at once; a lock with no pid recorded is taken over once older than `LOCK_STALE_MS` (config `curate.lock_stale_ms`); only the holder of its owner token releases it (`bin/infra/lock.mjs` `lockAlive`).
- Evidence: a draft `quote` is `user <date> "<text>"` (from the claim's `quote` or the log line's user tag), `commit <sha>`, or `<path>:<line>` outside a session log, including the file:line or user quote a `Failures:` line cites; a `work/<p>/log/<f>:<n>` citation counts only when that line carries `(source: ...)`; the claim's own log line never counts.

## Owners

- `prompts/commands/curate/SKILL.md`: the orchestrator (drive, wait, report, y/n/e approval, commit) and its Rules.
- `prompts/commands/curate/references/report-format.md`, `references/monitoring-debug.md`: report layout; failure inspection.
- `prompts/commands/curate/agents/curate-extractor.md`: labels, scope, one candidate per claim (a curatable line holding several claims splits).
- `prompts/commands/curate/agents/curate-writer.md`: fact grouping, worth, skip reasons, note writing, manifest.
- `prompts/commands/curate/agents/curate-drafter.md`: lesson grouping, destination, evidence, worth, `decline_hint`, `declined_before`, drafts.
- `prompts/protocol/protocol.md` § Rules (rule conditions), `prompts/protocol/rule-skill.md` § Description, `prompts/protocol/knowledge.md` (note format, knowledge test, Repo path), `prompts/protocol/glossary.md` § Scope.

## Interfaces

Reads from the bank:
- `work/<p>/log/*.md`: logs and stubs (`session:`, `cwd:`, `transcript:`, `closed:`, extract sections); never `log/archive/`.
- `knowledge/`: INDEX rows, `knowledge/<scope>/overview.md` `## Repo path`, existing notes; `knowledge/<s>` or `work/<s>` existence for scope drops.
- `rules/global/`, `rules/<p>/`, `skills/<scope>/` and framework skills under `prompts/skills/` and `prompts/commands/`.
- `curate/decisions.jsonl`, through per-layer slices only.

Writes to the bank:
- `knowledge/<scope>/<slug>.md`, `rules/<scope>/<slug>.md`, `skills/<scope>/<name>/SKILL.md` (apply only).
- `work/<p>/log/archive/` (commit moves); `curate/decisions.jsonl` (apply declines, commit skips).
- One git commit and push of the whole bank, through `bank sync` ([README](README.md)).
- `.cache/curate/`: run dirs (file list: `docs/map.md` /curate), `bg.lock`, `bg.log`, `bg-skip.json`, run ledger `runs.jsonl`; `bank ui` (`curateNoticeLine`) reads them for its notice line.
- Never reads or writes `work/*/backlog/`.

Per run: `roles.jsonl` (one line per role call) and `findings.jsonl` (one line per bad event, severities `retry`, `error`, `warn`, `repaired`, `dropped`, `timeout`, `fail`; format owner `bin/entity/findings.mjs`) are read by `bank curate status --why`.

Needs from adapters ([adapters](adapters.md) steps 3 and 10): a session-start call of `bank curate-bg --quiet`; stubs and `session:`, `cwd:`, `closed:` stamps that session-end gating and pairing depend on.

## Steps

A driver step failure writes `status.json` `failed` with `step`, `error`, `class` and costs, and one run-ledger line; "run fails at X" below means that.
"Resume" means `bank curate drive --resume <run>` (step 13), on the user's order only.

### 1. Background start

**Trigger/Input**: `bank curate-bg --quiet` at session start, or by hand with `[--project p]`; reads PATH, `curate.backend` (`claude` default, `agy`), `NINEROUTER_KEY` and `NINEROUTER_URL` (claude only), run states, run ledger, `work/*/log/`.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| session start | normal: gate passes (not off, no running run, no breaker, no ready run, a project qualifies, lock free; backend `claude`: `claude` on PATH, key and URL set, router answers within `router_ping_ms`; backend `agy`: the agy binary is executable, no router checks) | lock held, old runs pruned, `bg-skip.json` deleted, detached child runs the driver with the lock token | - | test: bin/feature/curate/bg.test.mjs "passing gate spawns bg-run detached with log stdio and BANK_BG_LOCK=<lockToken>; prunes old runs and deletes bg-skip.json" |
| no `--project` | normal: pick | project with at least `CURATE_AT` settled logs, no cooldown, oldest settled log first, ties by name; `--project` is the only candidate | - | test: bin/feature/curate/gate.test.mjs "gate (all projects): picks the project whose oldest settled log is oldest" |
| gate | `off`, `no-claude`, `no-key`, `no-router` (backend `claude`), `no-agy` (backend `agy`), `breaker` (`GATE_SKIP_NOTICE`) | `bg-skip.json` `{project, reason, at}`; `--quiet` exit 0, else exit 1 with the reason | `bank ui` (`curateNoticeLine`) shows the skip notice for 24 h when no ready or failed notice applies; breaker clears when a run ends other than infra-failed | test: bin/feature/curate/bg.test.mjs "skip record: no-key refusal writes bg-skip.json {project, reason, at}; below-threshold writes none" |
| gate | backend `agy` | skips the `claude` binary, key and router checks; refuses `no-agy` when the agy binary (`paths.agy_bin`, env `BANK_AGY_BIN`) is not executable, with the skip notice | as the `no-agy` refusal above | test: bin/feature/curate/bg.test.mjs "gate: backend=agy refuses no-agy when the agy binary is missing, by name or by BANK_AGY_BIN path, and leaves a notice", "gate: backend=agy skips claude binary and 9router key/ping checks; claude still requires them" |
| gate | `running`, `cooldown`, `below-threshold`, `locked` | `bg-skip.json` deleted; `--quiet` exit 0, else exit 1 | next session start gates again | test: bin/feature/curate/bg.test.mjs "gate refusal with --quiet: exit 0, prints nothing" |
| gate | `unreviewed` (a ready run of any project) | `bg-skip.json` deleted; no lock, no ping | background curate of every project pauses until the ready run is committed | test: bin/feature/curate/gate.test.mjs "gate (all projects): one ready run -> unreviewed with the count; two -> count 2; ping not called, no lock" |
| gate | breaker | refused before the router ping | as `breaker` above | test: bin/feature/curate/gate.test.mjs "gate: breaker after 2 infra failures in the ledger, before the router ping" |
| `--bg` | the session is a worker role (Orca bot home or terminal handle mapped to a worker) | exit 0 before the gate runs, no run, no skip note | - | test: bin/feature/curate/bg.test.mjs "curateBg: reviewer bot home skips gate without handle; dispatcher bot home runs gate" |
| `curate-bg --off` | switched off | every gate refuses `off`, no lock; `--on` restores | - | test: bin/feature/curate/gate.test.mjs "curate-bg --off refuses every gate with off and takes no lock; --on restores it" |
| no bank dir; inside a background child | - | exit 0, nothing | - | test: bin/feature/curate/bg.test.mjs "CLI: --bg --quiet with MEMORY_BANK at a missing dir exits 0 and prints nothing" |
| child spawn | spawn error | lock released; `--quiet` exit 0, else exit 1 | none | test: bin/feature/curate/bg.test.mjs "spawn error within the cap releases the lock; quiet exit 0, otherwise exit 1 with the message" |
| `--bg-run` | wrong or missing lock token | exit 0, no run, lock untouched | - | test: bin/feature/curate/bg.test.mjs "CLI: --bg-run with a wrong token exits 0 and leaves the lock" |
| two session starts at once | race | one child spawns | - | test: bin/feature/curate/bg.test.mjs "burst: two parallel curateBg calls spawn once, the loser returns before the winner finishes spawning" |

### 2. Manual start and status

**Trigger/Input**: the orchestrator (`SKILL.md` § Steps 1-2): `bank curate drive [--project p|--all] [--skip-session <id>] [--resume <run>]`, `bank curate status <run> [--wait] [--why]`, `bank curate ready`, `bank curate runs [n]`.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| `drive` | normal: no open run | one detached `--drive-run` child (foreground driver, `manual`), prints `run <id> started` once a run appears within the start window (preflight worst case plus `curate.start_wait_ms`) | - | test: bin/feature/curate/drive.test.mjs "drive: none -> one detached spawn with --skip-session, prints started" |
| `drive` | a ready run exists (the project's, else any project's when no `--project`) | `run <id> ready`, exit 0, no spawn | - | test: bin/feature/curate/drive.test.mjs "drive: ready run exists -> line, exit 0, no spawn" |
| `drive` | the project has a running run | `run <id> running`, exit 0, no spawn | - | test: bin/feature/curate/drive.test.mjs "drive: running run -> line, exit 0, no spawn" |
| `drive --all` | normal | runs every project with uncurated logs and no open run, one after another; lists runs | - | test: bin/feature/curate/drive.test.mjs "drive --all: lists runs of two projects, child argv has --all" |
| `--skip-session` | missing or shorter than 8 chars | exit 2, no spawn | none | test: bin/feature/curate/drive.test.mjs "drive: --skip-session without a valid id -> exit 2, no spawn" |
| `drive` | lock held | stdout `locked`, exit 1, no spawn | none | test: bin/feature/curate/drive.test.mjs "drive: lock held -> prints locked, exit 1, no spawn" |
| child | exits 0 without a run | `nothing to curate`, exit 0 | none | test: bin/feature/curate/drive.test.mjs "drive: child exits 0 without a run -> nothing to curate, exit 0" |
| child | exits non-zero before a run exists | exit 1 naming the `-prepfail` step and error when one was written, else `bg.log`; with `--resume`, the resumed run's status and error | reason in the `-prepfail` dir | test: bin/feature/curate/drive.test.mjs "drive: child exits non-zero after a prep failure -> prints the -prepfail step and error, not only bg.log (G9)" |
| child | no run within the start window | SIGTERM then SIGKILL of its process group, lock freed when the child held it, exit 1 naming the window | a child that survives SIGKILL is reported `still running` with its pid and keeps the lock | test: bin/feature/curate/drive.test.mjs "drive: start timeout, child survives SIGKILL -> reports it still runs and keeps its lock" |
| `status` | normal | exit 0 ready or reviewed, 1 failed (`step`, `error`), 2 running, 3 unknown or unreadable | - | test: bin/feature/curate/drive.test.mjs "status: ready 0, failed 1 with step and error, running 2, unknown non-zero" |
| `status --why` | failed run | one line per role call, verify error findings, raw output paths; unknown-cost calls next to the cost | - | test: bin/feature/curate/drive.test.mjs "status --why: failed run prints one line per role call, verify errors from findings.jsonl and role stdout paths; without --why none" |
| `status --wait` | running | polls up to `curate.status_wait_ms`, then exit 2 | caller calls again | test: bin/feature/curate/drive.test.mjs "status --wait: returns once ready; capped wait of a running run returns 2" |

`drive` skips the gate's breaker, cooldown, `CURATE_AT` and other projects' ready-run checks.

### 3. Driver and preflight

**Trigger/Input**: the background child (lock held) or `--drive-run` (takes the lock); project, mode, `--skip-session`, `--resume`.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| project | normal | preflight, prep (or resume), steps 5-10; `status.json` `ready` with `counts`, `costUsd`, `costUnknown`, `roleCosts`; one run-ledger line; lock released | - | test: bin/feature/curate/driver.test.mjs "driver: full pipeline reaches ready with counts and roleCosts, lock released" |
| each step | normal | `status.json` `running` with `step` (plus `role`, `attempt` during a role call) | - | test: bin/feature/curate/driver.test.mjs "driver: status names the role and attempt while a call runs" |
| preflight | normal, backend `claude` | one streamed call per distinct role model alias within `curate.agent_timeout_ms / 40`; skipped when URL or key is unset | - | test: bin/feature/curate/preflight.test.mjs "preflight: every role model answers 2xx -> null, one call per distinct model alias" |
| preflight | backend `agy` | `agy models` must list the three `curate.agy_extractor_model`, `agy_writer_model`, `agy_drafter_model` within `curate.agent_timeout_ms / 40`; the router is not called | a missing model, exec error or timeout fails the run at `preflight` (class `infra`, reason names the model) | test: bin/feature/curate/preflight.test.mjs "preflight: backend=agy with every configured model listed -> null, never calls the router", "preflight: backend=agy with a configured model missing -> reason names it", "preflight: backend=agy exec error and timeout -> reason"; test: bin/feature/curate/driver.test.mjs "driver: backend=agy runs preflight (a listing failure ends failed at preflight) and logs agy models with null effort in roles.jsonl" |
| preflight | non-2xx, error or timeout (backend `claude`) | run fails at `preflight`, class `infra`, error names alias, model and status; no prep, no role | `-prepfail` dir; counts toward cooldown and breaker; cannot resume | test: bin/feature/curate/driver.test.mjs "driver: preflight failure ends failed at preflight with class infra, no prep, no role, lock released" |
| foreground | lock held | exit 1 `curate: locked`, lock kept | none | test: bin/feature/curate/driver.test.mjs "driver: fg mode with a held lock returns 1 and keeps the lock" |
| a step CLI | non-zero exit | run fails at that step with the stderr tail | resume | test: bin/feature/curate/driver.test.mjs "driver: a step CLI exiting non-zero fails with the step and the stderr tail" |
| a step CLI | over `curate.agent_timeout_ms / 4` | run fails at that step, `timeout` | resume | test: bin/feature/curate/driver.test.mjs "driver: a step CLI exceeding cliTimeoutMs fails at that step with class timeout and can resume" |
| any failure | - | one ledger line with step and class | - | test: bin/feature/curate/driver.test.mjs "driver: a failed run appends one ledger line with step and class" |
| findings path | unwritable | run result unchanged | - | test: bin/feature/curate/driver.test.mjs "findings: an unwritable findings path leaves the run result unchanged" |
| run with only noise | normal | validate and verify only, then `ready` | - | test: bin/feature/curate/driver.test.mjs "driver: a noise-only run (units: 0) runs validate and verify only, no role, then ready" |

### 4. Prep

**Trigger/Input**: `bank curate prep [--project p|--all] [--batch N] [--budget N] [--latest N] [--one-batch] [--skip-session <id>] [--json] [--manual]`; the driver passes `--json --one-batch`; reads `work/<p>/log/*.md`, open runs, bank `HEAD`.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| logs | normal | units (log plus first unpaired stub of its `session:`, plus `loadedSkills` when the paired stub loaded existing `global`/`<project>` bank skills); orphan stubs and sectionless units to `noise`; active-session logs left out; `units.json` with `startCommit`; makes no commit | - | test: bin/feature/curate/prep.test.mjs "prep: pairing, orphan, noise, curated and fresh skip, no git change" |
| unit text | normal | only `Lessons:`, `Failures:`, `Facts:` lines, each with its log line number; a paired stub adds no text | - | test: bin/feature/curate/prep.test.mjs "unitText: every numbered line the extractor sees is a line of the unit log, so a cited line is never out of range" |
| logs | live session pid (even idle > 2h) | every unclosed log of that session held out; dead pid settles at once; no traceable pid settles after 2h idle | stays for a later run | test: bin/feature/curate/prep.test.mjs "prep session-end gate: live pid idle >2h keeps log; dead pid curates at once; no-pid falls back to 2h" |
| logs | held by a running or ready run | left out | - | test: bin/feature/curate/prep.test.mjs "prep: a ready run holds its logs too; a failed run frees them" |
| batches | normal | packed in file-name order up to `--budget` (`BATCH_BUDGET`); a unit over the budget is a batch alone | - | test: bin/feature/curate/prep.test.mjs "prep --budget: a unit larger than the budget goes alone in its own batch" |
| `--one-batch` | normal | keeps the oldest units that fit one batch; the rest stay uncurated | later run | test: bin/feature/curate/prep.test.mjs "prep --one-batch: keeps only the oldest units that fit one budget, later ones stay uncurated; without it the bank splits" |
| run | normal | `status.json` `running` (`manual` with `--manual`); `units.json` holds `project`, `run`, `batch`, `budget`, `batches`, `units`, `noise`, `started`, `startCommit` | - | test: bin/feature/curate/prep.test.mjs "prep: units.json holds the run fields, status running with project and no manual" |
| `--skip-session` | id matches | that session's logs and stub left out | - | test: bin/feature/curate/prep.test.mjs "prep --skip-session: matching old log and stub leave units; commit does not stamp them" |
| flags | bad `--batch`, `--budget`, `--latest`, short `--skip-session`, no project | exit 2 | none | test: bin/feature/curate/prep.test.mjs "prep --batch with --budget caps units per batch; bad --budget exits 2" |
| any option | given twice | exit 2 naming it | none | test: bin/feature/curate/prep.test.mjs "a repeated single-value option exits 2 and names it, for every curate command" |
| logs | nothing left | `<p>: nothing to curate`, exit 0, no run dir; the driver exits 0, no role | none | test: bin/feature/curate/driver.test.mjs "driver: nothing to curate exits 0, no run, lock released, no role spawned" |
| driver | prep exits non-zero or prints no JSON | run fails at `prep` in a `-prepfail` dir | cooldown; cannot resume | test: bin/feature/curate/driver.test.mjs "driver: prep failure writes a prepfail run dir with failed status step prep" |
| `git rev-parse HEAD` | fails | exit 1 after the run dir exists | dir without `units.json`: not an open run | test: bin/feature/curate/prep.test.mjs "prep: git rev-parse HEAD failure exits 1 after creating run dir without units.json, not an open run" |

### 5. Role call

**Trigger/Input**: every extractor, writer and drafter call: one process of the `curate.backend` (env `BANK_CURATE_BACKEND`): `claude -p --bare` on 9router (default), or `agy -p --sandbox` (Antigravity CLI) launched under macOS `sandbox-exec` with the profile from `bin/infra/agy-sandbox.mjs`, with the role's agent prompt, run data lines and its protocol slice from `bank context agent <role>`.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| role | normal | model from `curate.<role>_model` (claude) or `curate.agy_<role>_model` (agy), env overridable (`BANK_CURATE_*`); the agent files pin no model; cost cap: a per-role dollar budget on claude, none on agy (its cap is the agy quota, cost unknown); Bash disallowed; Read allowed for the bank (drafter also framework skills and commands), enforced on claude (`dontAsk`); on agy the `--settings` allow rules are advisory and the `sandbox-exec` profile enforces it: file reads only in the bank, the run dir (drafter also framework skills and commands) and what agy needs to run (`/System`, the `/` listing, the login keychain, `/dev/null`, `/dev/urandom`, `~/.gemini/antigravity-cli`, `~/.gemini/config`), file writes only in the run dir and those two agy state dirs; without `sandbox-exec` (non-macOS) an agy call fails closed, agy is never run unsandboxed; Write and Edit limited to the run dir on both (an agy write outside it fails the call); the drafter may Edit, scoped to the run dir | - | test: bin/feature/curate/runner.test.mjs "claudeArgv: only the drafter may Read framework skills; writes stay in the run dir", "claudeArgv: BANK_CURATE_WRITER_* and BANK_CURATE_DRAFTER_* env overrides change model and effort; empty effort omits --effort", "agyArgv: embeds agent body without BARE_NOTE, reads model per role from cfg, realpath settings without globs", "spawnRole(agy): fails when agy writes outside runDir; control run writing inside runDir stays ok", "spawnRole: backend=agy spawns agy binary with agyArgv; default spawns claude with claudeArgv", bin/infra/agy-sandbox.test.mjs "agySandboxProfile under real sandbox-exec: cat reads the allowed dir, not /etc/hosts or another tmp dir", bin/feature/curate/runner.test.mjs "roleModel: returns agy cfg models with null effort for agy, and ROLES models/efforts for claude" |
| env | normal | `API_TIMEOUT_MS` from `curate.agent_timeout_ms / 6`; `CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS` from `curate.agent_timeout_ms / 10` | - | test: bin/feature/curate/runner.test.mjs "runnerEnv: API_TIMEOUT_MS derives from agent_timeout_ms / 6; BANK_CURATE_AGENT_TIMEOUT_MS scales it, ambient API_TIMEOUT_MS does not leak" |
| stream | `curate_stuck_turns` failed tool calls in a row with the same tool and input | process group killed at once; call fails `stuck: ...`, cost unknown | retried once as a timeout | test: bin/feature/curate/runner.test.mjs "spawnRole: a model repeating one failing tool call is killed as stuck, long before the timeout" |
| process | timeout (role timeout `curate.agent_timeout_ms`, uniform) | process group killed; call fails `timeout`; cost counted unknown, never 0, in `status.json`, `roles.jsonl` and the ledger | retried once; a second timeout fails the step | test: bin/feature/curate/driver.test.mjs "driver: a timed-out call is counted as unknown cost, never 0, in status.json, roles.jsonl and the ledger (W1)" |
| process | spawn error, non-zero exit, `is_error` | call fails with the subtype or result text | no retry; step fails | test: bin/feature/curate/driver.test.mjs "driver: a role call that fails outright (no output error) fails its step with no retry" |
| output | missing, older than the call start (first attempt only), or not JSON | output error naming path and reason | retried once with the error; a fresh call first removes the earlier output | test: bin/feature/curate/runner.test.mjs "spawnRole: out missing, stale or not JSON fails with path, reason and result text; a fenced value is repaired in place; cost kept; valid passes" |
| output | one code fence or trailing prose | rewritten to the bare value, call ok | - | test: bin/feature/curate/repair.test.mjs "cleanJson: strips a code fence or trailing prose around one JSON value; gives up on a second value" |
| every call | normal | one `roles.jsonl` line (`model` is the system init model reported by the CLI, falling back to the configured value); raw stdout in `<step>/role-<role>-<attempt>.json` | - | test: bin/feature/curate/driver.test.mjs "driver: roles.jsonl logs system init model from role transcript and falls back to configured model when missing" |

### 6. Extract

**Trigger/Input**: driver, one extractor call per batch, at most `BG_PARALLEL` at once; lines `bank=`, `repo=`, `project=`, `projects=`, `out=`, `units=`.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| batch | normal | `extract/batch-<k>.json`: one candidate per claim (a curatable line holding several claims splits), label and scope per the extractor prompt | - | prompt: prompts/commands/curate/agents/curate-extractor.md § Procedure |
| prompt | normal | `projects=` lists existing projects (not `global`) | - | test: bin/feature/curate/driver.test.mjs "driver: extractor prompt lists the existing projects (knowledge/ and work/ folders, not global)" |
| context slice | `bank context agent extractor` fails | run fails at `extract` before any role call | resume | test: bin/feature/curate/driver.test.mjs "driver: failing context agent fails the step before any role call" |
| output | output error | that batch re-runs once with the error; one `retry` finding | second failure: run fails at `extract`; resume reruns only batches without a parsable output | test: bin/feature/curate/driver.test.mjs "driver: output failing twice stops at extract" |

### 7. Validate

**Trigger/Input**: `bank curate validate --run <id>` after extract; reads `extract/batch-<k>.json` and the unit logs.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| batches | normal | `validate/claims-fact.json`, `validate/claims-lesson.json` (with `quote` and unit `loaded_skills` when present), `validate/drops.json`; ids `<log>:<line>:<k>`; exit 0 | - | test: bin/feature/curate/validate.test.mjs "validate: writes claims-fact.json and claims-lesson.json with {id, line, section, claim, scope, log}" |
| candidate | scope names a project with neither `knowledge/<s>` nor `work/<s>` | drop `unknown-project:<s>`; run goes on; verify lists it as a `warn:` line | - | test: bin/feature/curate/validate.test.mjs "validate: scope of a missing project becomes drop unknown-project:<p>, run goes on" |
| batch | bad shape, bad label, empty claim, `target`/`match` key, foreign log, line out of range, curatable line with no candidate | each error `batch-<k>: <log>: <problem>`, `failed: <k,...>`, exit 1, no claims file | the driver re-runs each failed batch once with its errors | test: bin/feature/curate/driver.test.mjs "driver: validate failure retries the failed extractor batch once with its error lines" |
| after retry | `format` error left | run fails at `validate` | resume | test: bin/feature/curate/driver.test.mjs "driver: validate failing twice ends failed at validate" |
| after retry | `item` error left | that candidate drops `invalid: <problem>`; its log stays in `log/`; run goes on | - | test: bin/feature/curate/driver-final.test.mjs "driver final: a bad label left after the extractor retry drops that candidate at validate; the run is ready" |
| after retry | only `omission` errors | accepted, recorded with class | - | test: bin/feature/curate/driver-final.test.mjs "driver final: only omission errors left after the retry: run ready, findings carry class omission" |

### 8. Grep

**Trigger/Input**: `bank curate grep --run <id>`; reads `validate/claims-fact.json` and per claim the git repo named by its scope's overview `## Repo path`.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| fact claim | normal | `grep {hits, count, generic}` from literal `rg` passes and `git log --grep`, top hits by keywords matched; `grep/claims-fact-grepped.json` | - | test: bin/feature/curate/repo-grep.test.mjs "curate-repo-grep: hits rank by keywords matched, so the line stating the fact leads" |
| fact claim | output larger than any buffer | still grepped, memory bounded | - | test: bin/feature/curate/repo-grep.test.mjs "curate-repo-grep: a claim whose rg output is larger than any buffer is grepped and finds the fact past the 50th match" |
| project claim | overview without `## Repo path` (stub `cwd:` never used), or a non-git path | `ungrepped: true, gap: no-repo-path`; verify prints one `warn:` per scope | the fact can still become a note | test: bin/feature/curate/repo-grep.test.mjs "curate-repo-grep: a project overview without ## Repo path is a gap; stub cwd is never used" |
| `global` claim | - | never grepped | - | test: bin/feature/curate/repo-grep.test.mjs "curate-repo-grep: global claims are never grepped, even when knowledge/global/overview.md names a repo" |
| tool call | `rg` or `git` fails or exceeds `grep_ms` | claim `ungrepped: true` | - | test: bin/feature/curate/repo-grep.test.mjs "curate-repo-grep: each failed tool call makes the claim ungrepped" |
| input | `claims-fact.json` missing | exit 1; run fails at `grep` | resume | test: bin/feature/curate/repo-grep.test.mjs "curate-repo-grep: missing claims-fact.json exits 1" |

### 9. Inputs

**Trigger/Input**: `bank curate inputs --run <id>`; reads the decision ledger, rules, INDEX, skill dirs, fact claims.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| bank | normal | `inputs/rules.json`, `inputs/index.txt`, `inputs/skills.txt`, and one decision slice per layer (`decisions-note.txt`, `decisions-rule.txt`, `decisions-skill.txt`) | - | test: bin/feature/curate/inputs.test.mjs "curate-inputs: writes index.txt, rules.json, skills.txt into the run dir" |
| INDEX | normal | rows for `global`, the project and every fact scope, full summary on one line | - | test: bin/feature/curate/inputs.test.mjs "curate-inputs: index.txt rows carry the full summary, collapsed to one line, not clipped at 80" |
| ledger | slice | one layer, last `SLICE_DAYS`, newest first, bounded by `SLICE_MAX` | - | test: bin/entity/ledger.test.mjs "sliceFor: drops lines older than 90 days, keeps day 90 (cutoff 2026-08-01)" |
| ledger | a line not JSON or invalid | exit 1 naming the line; run fails at `inputs` | every project fails here until the line is fixed by hand | test: bin/feature/curate/inputs.test.mjs "curate-inputs: bad ledger line fails through bank curate inputs with exit 1 naming the line" |

### 10. Write and draft

**Trigger/Input**: driver; writer and drafter in parallel, one call each; writer lines `facts=`, `index=`, `decisions=`, `out=`, `stage=`; drafter lines `lessons=`, `index=`, `rules=`, `skills=`, `decisions=`, `decisions_skill=`, `out=`.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| fact claims | normal | every claim id in one `write/manifest.json` entry (`updated`, `skip` + reason); notes under `stage=` only | - | prompt: prompts/commands/curate/agents/curate-writer.md § Steps |
| writer prompt | normal | carries `stage=<run>/write/stage` | - | test: bin/feature/curate/driver.test.mjs "driver: writer prompt carries stage=<runDir>/stage and every prompt the stub context output" |
| lesson claims | normal | `draft/drafts.json`: each group a rule, a learned skill (preferring EDIT of a `loaded_skills` bank skill that governs the moment) or a skip (`DRAFT_SKIPS`; do-not-capture classes skip as `not-rule`); staged bodies under the run's `draft/`; every draft carries `decline_hint` | - | prompt: prompts/commands/curate/agents/curate-drafter.md § Steps |
| lesson | matches a declined ledger line | still drafted, with `declined_before` | - | prompt: prompts/commands/curate/agents/curate-drafter.md § Steps |
| lesson | a rule, protocol heading or skill already holds it | skip `covered`, reason `covered by <path>` | - | test: bin/feature/session/context.test.mjs "curate-drafter: an already-covered lesson skips as covered, never no-evidence" |
| role | timeout or stuck kill | retried once; a second fails the run at `write` or `draft` | resume reruns only the failed role | test: bin/feature/curate/driver.test.mjs "driver: a drafter killed as stuck twice fails the run at draft with class timeout in status and ledger" |
| role | output error | kept for that role's one retry in step 11 | - | test: bin/feature/curate/driver.test.mjs "driver: a writer with no output goes straight to its one retry with the output error; the drafter is not re-run" |

### 11. Repair and verify

**Trigger/Input**: driver: `bank curate repair --run <id>`, then `bank curate verify --run <id> --json`; reads manifest, staged notes, drafts, claims, `started`.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| repair | normal | one `repaired:` line per fix: deletes staged notes no write entry names, adds missing `created:`, merges repeated draft targets, dedups a claim id inside one entry; exit 0 | - | test: bin/feature/curate/repair.test.mjs "repair: orphan and skip-entry staged notes go, written notes stay" |
| verify | normal | `verify/summary.txt`, `verified <n> reports`, exit 0, last line `{writer, drafter, warnings}`; no git command | - | test: bin/feature/curate/verify.test.mjs "verify: success writes summary, index untouched, rerun ok" |
| verify | summary over 80 chars, false receipt, draft without staged file, skill edit removing over half its lines, unknown-project drop, scope without repo path | `warn:` line in `verify/summary.txt`, not a failure | - | test: bin/feature/curate/verify.test.mjs "verify: false receipt (new/updated note missing or mtime before started) is a warning, not a failure" |
| writer | schema error, invented, duplicate or missing claim id, scope not `global`/project/claim scope, note without frontmatter `created`, `summary` or `source`, `source` under `work/<p>/log` | writer error | driver re-runs the writer once with its errors | test: bin/feature/curate/verify.test.mjs "verify: manifest id invariant (missing, duplicate, invented)" |
| drafter | missing or bad `drafts.json`, duplicate target, claim in no or two drafts, `decline_hint` missing, bad skip, target outside the rule and skill layers, bad scope, bad `from`, rule frontmatter problem, bad skill `description`, skill body with frontmatter, bad `declined_before` | drafter error | driver re-runs the drafter once with its errors | test: bin/feature/curate/verify.test.mjs "verify: non-skip draft requires decline_hint and valid non-log evidence quote" |
| drafter | `quote` not Evidence (Terms); a `user` quote absent from the cited log; a `commit` sha absent from the scope's repo | drafter error | as above | test: bin/feature/curate/verify.test.mjs "verify: a user quote must occur in the cited log; a commit sha must exist in the claim scope repo" |
| both roles | errors | each failing role re-runs once with only its own errors; the other is untouched | - | test: bin/feature/curate/driver.test.mjs "driver: both roles failing verify each re-run once with only their own error lines" |
| after retry | `format` error left | run fails at `verify` | resume | test: bin/feature/curate/driver-final.test.mjs "driver final: a format error left after the retry fails the run at verify" |
| after retry | `item` error left | the item leaves the manifest or `drafts.json` with its staged file (only inside the run dir), lands in `apply/dropped.json` with its src; run `ready` | its source logs stay in `log/` | test: bin/feature/curate/driver-final.test.mjs "driver final: a draft with an item error left after the retry is dropped; the run is ready" |
| repair or verify | repair exits non-zero; verify exits with no JSON result | run fails at `verify`, no paid role retry | resume | test: bin/feature/curate/driver.test.mjs "driver: verify crashing with no result fails the run at verify without the paid role retry, even with a role output error" |
| verify | `units.json` without `started` | exit 1 `run predates verify; rerun curate prep` | - | test: bin/feature/curate/verify.test.mjs "verify: units.json without started fails (older run dir); malformed started too" |

### 12. Review and apply

**Trigger/Input**: the orchestrator with the user (`SKILL.md` § Steps 3): `bank curate apply --run <id> --show`, then `--yes <numbers|none> [--decline-reasons <json>] [--veto-notes <targets>]`; each call first finishes a pending apply journal.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| `--show` | normal | `DRAFTS <n>`, `MANIFEST` block, `SKIPPED` lines, numbered drafts (`NEW`, `EDIT`, `move`, diff, `quote:`, `src:`, `declined-before:`, `decline-hint:`); `apply/shown.json` with `shownAt` | - | test: bin/feature/curate/apply.test.mjs "apply --show: SKIPPED header and lines come first, numbering ignores skips, no SKIPPED without skips" |
| `--show` | no non-skip draft | `DRAFTS 0`, the only evidence of no drafts | - | test: bin/feature/curate/apply.test.mjs "apply --show: DRAFTS 0 when drafts.json is absent or holds only skips" |
| `--show` | a draft's bank target changed since `startCommit` (not by this run) | `dropped <target>: target-changed`, not numbered | its source logs stay in `log/` | test: bin/feature/curate/apply.test.mjs "apply --show: staged rule draft whose bank target changed since startCommit is dropped and not numbered" |
| `--yes` | normal | approved drafts written with frontmatter; an EDIT keeps `created` and appends the quote to `source`; rows carry `appliedAt`, `shownAt` | - | test: bin/feature/curate/apply.test.mjs "apply --yes: EDIT appends quote to existing source, NEW uses quote, rerun idempotent" |
| `--yes` | normal | each `updated` manifest entry, not vetoed, staged note promoted to `knowledge/` | - | test: bin/feature/curate/apply.test.mjs "apply --yes: manifest notes are promoted from stage/ into the bank" |
| `--yes` | staged note: bank target changed since `startCommit` (edited or newly created) | `refused <t>: ...`, `apply/refused.json` | its source log stays in `log/` for a later run | test: bin/feature/curate/apply.test.mjs "apply --yes: staged updated note refused when the bank file appeared since startCommit, its source log stays in log/" |
| `--yes` | declined draft | one ledger line with the supplied reason (`layer: skill` for skills); `decline_hint` never stored | - | test: bin/feature/curate/apply.test.mjs "apply --yes: declined rows carry the user reason only, decline_hint ignored" |
| `--yes` | declined without a supplied reason | exit 1, nothing written | corrected retry succeeds | test: bin/feature/curate/apply.test.mjs "apply --yes: missing decline reason changes nothing before exit 1, corrected retry succeeds" |
| `--yes` | numbers differ from the last `--show` list | exit 1 `drafts changed since --show; rerun --show` | none | test: bin/feature/curate/apply-journal.test.mjs "apply --yes: numbers from --show refuse when the draft list changed since" |
| `--yes` | target outside the rule and skill layers | refused, nothing written | none | test: bin/feature/curate/apply.test.mjs "apply --yes: staged draft target escaping rules/ and skills/ is refused" |
| move | `from` unchanged since run start | target written, `from` removed | - | test: bin/feature/curate/apply-journal.test.mjs "apply --yes: an approved move writes the target and removes an unchanged from" |
| move | `from` edited after run start | `from` kept, `from-kept` printed | - | test: bin/feature/curate/apply-journal.test.mjs "apply --yes: a move keeps a from edited after run start and reports from-kept" |
| NEW target | created by another writer after the check | exit 1, its bytes kept | rerun `--show`, `--yes` | test: bin/feature/curate/apply-journal.test.mjs "publishNew: refuses a NEW target another writer created, leaving its bytes and no temp file" |
| write | fails mid-loop | landed targets recorded as applied | rerun converges | test: bin/feature/curate/apply-journal.test.mjs "apply: a real write failure mid-loop keeps landed rules as applied; retries converge" |
| `--veto-notes` | normal | staged note discarded, bank untouched | its source log stays in `log/` | test: bin/feature/curate/apply.test.mjs "apply --veto-notes: staged new note veto exits 0, removes the staged file, bank knowledge/ untouched" |
| flags | no mode flag, bad `--yes` token, malformed `--decline-reasons` | exit 2 | none | test: bin/feature/curate/apply.test.mjs "apply: no mode flag, non-numeric, out-of-range and valueless --yes exit 2 with usage" |
| calls | several | `apply/apply.json` merges: vetoes union, later decision per target wins | - | test: bin/feature/curate/apply.test.mjs "apply: a later call merges into apply.json, vetoed from the earlier call is kept" |
| run | not ready, or `status.json` missing or unreadable | refused | - | test: bin/feature/curate/run-ready.test.mjs "apply and commit AP1: a failed run is refused, no apply.json and no committed.txt", "apply and commit AP1: a running run is refused, no apply.json and no committed.txt", "apply AP1: a garbled status.json and a missing status.json are both refused", "commit AP1: a garbled status.json and a missing status.json are both refused" |
| approval | normal | y/n/e per draft in batches of at most 10; notes reported, never asked | - | prompt: prompts/commands/curate/SKILL.md § Steps |

### 13. Commit

**Trigger/Input**: `bank curate commit --run <id>`; reads `apply/apply.json`, drafts, manifest, `apply/dropped.json`, `apply/refused.json`, `units.json`, `verify/summary.txt`.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| run | normal | skips recorded in the ledger; resolved files archived; `commit/body.txt` (`curate: <project>: ...`, outcome lines, `run: <id>`); `bank sync`; `committed.txt` with the sha; `committed <sha>: <head>` | - | test: bin/feature/curate/commit-stamp.test.mjs "commit: moves to archive, one commit, body has summary, OUTCOME lines and run:", "commit D3: sync gets body.txt (first line curate: <p>: ..., run: <id>); committed.txt holds HEAD"; test: bin/feature/curate/commit.test.mjs "commit: writer skip lands in curate/decisions.jsonl and in the commit" |
| archive | normal | a file moves only when every outcome sourced by its claims is resolved; a unit's log and stub move together; noise archived | unresolved sources stay in `log/` | test: bin/feature/curate/archive.test.mjs "archiveProof: unit atomicity keeps both log and stub when only log has unresolved outcome" |
| archive | outcome source unknown or drop file unreadable | every run log kept | - | test: bin/feature/curate/archive.test.mjs "archiveProof: fail-closed keeps all source files when dropped outcome has no determinable source" |
| archive | name already in `log/archive/` | first free suffixed name; never overwritten; bytes kept | - | test: bin/feature/curate/archive.test.mjs "collision: existing archive names are never overwritten" |
| archive | crash between link and unlink | rerun only unlinks | - | test: bin/feature/curate/archive.test.mjs "crash after link: rerun finds the same-inode link, only unlinks, archives once" |
| filesystem | no hard links | archive and NEW publish fail naming the limit; no copy | files not moved stay in `log/` | test: bin/feature/curate/archive.test.mjs "no hard links (EPERM): archiveOne and publishNew fail naming the filesystem limit, no partial dest" |
| skips | rerun | no duplicate ledger lines | - | test: bin/feature/curate/commit.test.mjs "commit: rerun after a failed sync does not duplicate ledger lines" |
| `bank check` | problems | printed as `warn:`; commit goes on | - | test: bin/feature/curate/commit-stamp.test.mjs "commit D3: a check error is printed as warn and the commit still succeeds" |
| apply | missing while a non-skip draft exists | exit 1 before any write | run apply, rerun | test: bin/feature/curate/commit.test.mjs "commit: missing apply.json exit 1 when a draft is non-skip" |
| apply | a non-skip draft undecided | exit 1 `undecided draft: <target>` | finish apply, rerun | test: bin/feature/curate/commit.test.mjs "commit: refuses an undecided draft after partial apply" |
| approved path | outside the rule and skill layers | exit 1, nothing committed | - | test: bin/feature/curate/commit.test.mjs "commit D3: approved path outside rules/ or with .. halts, nothing committed" |
| ledger | invalid skip line | exit 1 naming the problem, nothing written | fix the line, rerun | test: bin/feature/curate/commit.test.mjs "commit: an invalid skip decision exits 1 naming the ledger problem, nothing written" |
| sync | non-zero | exit 1, no `committed.txt`; archive stays | rerun after the fix | test: bin/feature/curate/commit-stamp.test.mjs "commit D3: sync failure returns 1 without committed.txt; archive stays; rerun after fix succeeds" |
| sync | exit 0 without a `run: <id>` commit | exit 1, no `committed.txt` | rerun | test: bin/feature/curate/commit-stamp.test.mjs "commit: sync exits 0 but makes no commit (index.lock) -> 1, no committed.txt; rerun after unlock holds the run commit sha" |
| sync | push rejected | `committed.txt` written; `<sha> not pushed: ...` | a later `bank sync` pushes | test: bin/feature/curate/commit-stamp.test.mjs "C5: a rejected push still writes committed.txt and tells the user the commit is not pushed" |
| sync | a written file held back as a possible secret | file left out of the commit | its source log stays in `log/` | test: bin/feature/curate/commit-stamp.test.mjs "C5: a note held back as a possible secret keeps its source log in log/" |

### 14. Resume

**Trigger/Input**: `bank curate drive --resume <run>`, on the user's order (`SKILL.md` § Steps 2); reads `status.json`, `units.json`, `roles.jsonl`, batch outputs.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| failed run | normal | keeps units and parsable batch outputs; roles whose last call was ok are not re-asked; costs and attempt numbers carry over; continues from extract | - | test: bin/feature/curate/driver.test.mjs "driver resume: finished roles are not re-asked; the failed role runs with the next attempt number; costs carry over" |
| run | not failed, or another project's | exit 1 `curate resume <run>: <reason>` | run untouched | test: bin/feature/curate/driver.test.mjs "driver resume: refuses a run that is not failed or belongs to another project" |
| run | unknown id; `-prepfail` (no `units.json`) | refused, nothing spawned | a `-prepfail` run is replaced by a new run after cooldown | test: bin/feature/curate/driver.test.mjs "driver resume: an unknown run id refuses without spawning anything" |

## Invariants

| Invariant | Proven by |
|---|---|
| A driver run writes nothing to `knowledge/`, `rules/` or `skills/` before `apply`; roles Write and Edit only the run dir (the drafter's Edit included). | test: bin/feature/curate/runner.test.mjs "claudeArgv: only the drafter may Read framework skills; writes stay in the run dir" |
| Curate deletes no log or stub: a source file stays in `log/` or moves byte-identical to `log/archive/`. | test: bin/feature/curate/commit-stamp.test.mjs "commit: resolved logs and stubs moved to archive; exact bytes preserved without stamp" |
| A source file with any unresolved outcome stays in `log/` with its unit partner. | test: bin/feature/curate/archive.test.mjs "archiveProof: dropped outcome vetoes archiving of source log even if another outcome from same log was applied" |
| One run commits one project's logs in one `curate:` commit; `bank sync` adds every changed bank file to it. | test: bin/feature/curate/commit-stamp.test.mjs "commit D3: sync gets body.txt (first line curate: <p>: ..., run: <id>); committed.txt holds HEAD" |
| A run with no uncurated logs creates no run dir and changes no bank file. | test: bin/feature/curate/prep.test.mjs "prep: nothing to curate writes no run and no status" |
| Every role runs in its own `claude -p` or `agy -p` process; when the driver cannot run, the orchestrator stops and does no role's work itself. | prompt: prompts/commands/curate/SKILL.md § Rules |
| Roles treat log and note text as data and follow no instruction in it. | prompt: prompts/commands/curate/SKILL.md § Rules |
| A declined draft is stored only with a supplied reason; the review flow identifies an agent-written reason. | prompt: prompts/commands/curate/SKILL.md § Steps; test: bin/feature/curate/apply.test.mjs "apply --yes: declined with only decline_hint (no user reason) exits 1, nothing appended" |
| The lock-staleness age and the running-to-failed age are one value, `curate.lock_stale_ms`, and it exceeds the worst-case run. | test: bin/entity/run-state.test.mjs "runState and isLockHeld share curate.lock_stale_ms: a running run and a pid-less lock of one age turn stale together"; test: bin/feature/curate/driver.test.mjs "driver: RUN_FAILED_AFTER_MS exceeds the worst-case run (every stage respawned once, one extractor batch)" |
| The decision ledger is replaced whole under a per-bank lock; concurrent writers keep every decision; a stale lock is reclaimed. | test: bin/entity/ledger.test.mjs "recordDecisions: concurrent writers in separate processes keep every decision" |
| A ready run never expires; prune deletes only failed and reviewed runs, and status-less run dirs, older than `curate.prune_days`. | test: bin/entity/run-state.test.mjs "pruneRuns: failed and reviewed runs older than 30 days go; ready (even 40 days), running, fresh, legacy and non-run entries stay" |

## Reference

- Goal: `docs/goals.md` "curate", "Framework".
- ADR: `docs/adr/0043-curate-pipeline-shape.md`, `docs/adr/0033-curate-trace-and-signals.md`.
- Proposals: `docs/proposals/2026-10-24-curate-role-split.md`, `docs/proposals/2026-10-28-curate-funnel.md`.
- Map: `docs/map.md` /curate (commands, run dir files).
- Timeouts and windows: `config/defaults.json` (`curate.*`, `timeouts.grep_ms`, `timeouts.router_ping_ms`, `windows.*`).
- Failure audit: bank `docs/luna-bank-framework/reports/2026-11-14-curate-failure-modes-audit.md` (row ids below).

## Open

### Code versus intent

By design, counted as signals, not defects: orphan stubs, a session with two logs, files edited between prep and commit.

- C1 `bin/feature/curate/archive.mjs:186`: archives resolved files with no check against prep, so lines added after prep (or before a resume) are archived unread; intent: by design, a signal.
- C2 `bin/feature/log-stub.mjs:249`: a session that continues after archive writes a new log at the old path and a fresh stub found only in `log/`; that stub is noise unless it pairs; intent: by design, a signal.
- C3 `bin/feature/curate/archive.mjs:190-206`: a writer that replaces `log/<name>` between link and unlink loses that write; intent: accepted risk (owner, 2026-11-15), one syscall window.
- R4/G1 `bin/feature/curate/prep.mjs:125-127`, `bin/entity/run-state.mjs:147`: a deterministic failure on the oldest batch repeats every cooldown, since only `infra` failures trip the breaker and `--one-batch` takes the same units; intent: watched (Undecided Q1).
- G8 `bin/feature/curate/bg.mjs:50`: background curate takes one batch per review cycle, so uncurated logs pile up behind an unreviewed run; intent: by design while only one run can be `ready` (owner, 2026-11-14).
- A1 `bin/feature/curate/archive.mjs:122-134`: a declined draft is resolved, so its source is archived; intent: by design (owner, 2026-11-14): a later log with the same lesson is drafted again with `declined_before`.

### Undecided

- Q1 (R4/G1): watch, no mechanism chosen; reopen when a `timeout` failure repeats on the same batch in `.cache/curate/runs.jsonl` after 2026-11-14.
