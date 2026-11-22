# Memory: curator

## Purpose

Curate serves the goal in `docs/goals.md` section "curate": it turns session logs into knowledge notes, rules and skills in the bank.

## Terms

- **Run**: one pass over one project's logs; id `<yyyymmdd-hhmmss>-<project>` (UTC), suffix `-<n>` from 2 when the dir exists (`bin/entity/run.mjs:18-24`); files in `.cache/curate/<run>/` (the run dir, file list in `docs/map.md` /curate).
- **Unit**: a log plus the first unpaired stub with the same `session:`; a second log of one session gets no stub (`bin/feature/curate/sections.mjs:125-133`).
  The stub rides with its log for liveness, pairing and archive; its text is never extracted.
  A stub with no log of its session (an orphan stub) is no unit.
  A session with two logs is a signal of possible lost information; no mechanism acts on it.
- **Noise**: an orphan stub that is not fresh or live, or a unit whose log extract sections hold no line other than headings and `- none`.
- **Fresh**: a log or stub modified in the last hour (`windows.log_fresh_ms`) and not closed.
  **Live transcript**: a stub not closed whose transcript (or, without one, the stub itself) was modified in the last 2 h (`windows.transcript_fresh_ms`).
  **Closed**: frontmatter `closed: <timestamp>`; a stub with it is always closed; a log is closed while its mtime is at most `closed + 5s` (`bin/entity/log-list.mjs:22-34`).
- **Settled log**: a readable non-stub log that is not fresh and not held by an open run (`log-list.mjs:37-46`).
- **Staged run**: a run prepped with `--stage`; the driver always passes it (`bin/feature/curate/driver.mjs:59`).
  Its notes are written under `<run>/write/stage/knowledge/` and reach `knowledge/` only through `apply`.
- **Claim**: one candidate the extractor emits; id `<log>:<line>:<k>`, k = order among claims on one line.
- **Drop**: a claim removed at validate (`unknown-project:<s>`, or `invalid: <problem>` for an item error left after the extractor retry), or a writer report or draft removed by `verify --final` (`apply/dropped.json`, `reason: verify: <error>`).
- **Error class** (`CLASSES`, `bin/entity/findings.mjs`), set where validate and verify find the error:

| Class | Meaning | After the role's one retry |
|-|-|-|
| `format` | the next step cannot parse or use the output | run fails |
| `omission` | something the role left out | accepted, recorded |
| `item` | one bad item (candidate, writer report, draft) | the item drops, recorded; the run goes on |

  Omission: `<log>: line <n> of <log> has no candidate` (`schema.mjs` `validateBatch`), `claim id '<id>' missing from writer manifest`, `claim <id> not in any draft`, `draft <t>: decline_hint missing` (`verify.mjs`).
  Item at validate: any problem inside one candidate object (bad label, empty or non-string section, empty claim, `target`/`match` key, bad scope, quote not a string, `log '<x>' is not this unit's log`, `line <n> not an integer in 1..<max>`).
  Item at verify: any writer report schema problem when the report has a string `target`, invented or duplicate claim id, scope mismatch, note frontmatter problems or unreadable note, duplicate draft target, bad claims list, target not under rules/ or skills/, bad skip reason, skip without reason, claim not in `claims-lesson.json` or in two drafts, every quote, witness and cited-line problem, `ruleProblems`, `skillDraftProblems`, `fromProblem`, draft summary missing, bad `declined_before`.
  Format: everything else (missing or unparsable file, wrong top-level type, unknown batch key, candidate list not an array, candidate not an object, a writer report with no string `target`, manifest not an array, `drafts.json` missing, not JSON or not an array, a draft entry with no string `target`).
- **Outcome**: a writer manifest entry or a drafter draft; it is **resolved** when applied, declined or skipped, **unresolved** when dropped, refused, vetoed or undecided.

### Run states and windows

Owner: `bin/entity/run-state.mjs`, `bin/infra/lock.mjs`.

- **States** in `status.json`: `running`, `ready`, `failed`; `reviewed` when `committed.txt` exists (`run-state.mjs:36-43`).
  A `running` status not updated for 3 h reads as `failed`.
  A `ready` run stays ready at any age.
  Prune (at a passing gate) deletes failed and reviewed runs older than 30 days; run dirs without `status.json` go when their mtime is older than 30 days (`run-state.mjs` `pruneRuns`).
- **Open run**: a running or ready run; its unit and noise files are **held** (`run-state.mjs:45-57`).
- **Failure class** (`run-state.mjs` `failClass`): `infra` for an error matching `/^preflight:|unrecognized_model|selected model|authenticate|invalid api key|error_max_budget|empty or malformed|ECONNREFUSED|fetch failed/i`; `timeout` for exactly `timeout` or a stuck kill (`stuck: ` prefix, built by `stuckError`); else `content`.
- **Run ledger** `.cache/curate/runs.jsonl`: one line per run end `{run, project, state, step?, class?, costUsd, costUnknown, durationMs, manual?, at}`; `costUsd` sums the known costs and `costUnknown` counts role calls whose cost is unknown (timed out), shown as `+ N calls of unknown cost` by `costText` (`run-state.mjs`) when N > 0, an old line without the field reads as 0; a write failure is ignored (`driver.mjs:232-235`).
- **Cooldown**: the project's newest non-manual failed run is younger than 6 h (`run-state.mjs:94-103`).
- **Breaker**: the 2 newest ledger lines of any project, manual included, are both failed with class `infra` (`run-state.mjs:128-133`).
- **Lock** `.cache/curate/bg.lock`: one global lock; a lock older than 3 h is taken over (`lock.mjs:9-21`).

### Roles

| Role | Input | Decides | Writes |
|---|---|---|---|
| Extractor (haiku, one per batch, at most 4 at once) | `prep/batch-<k>.prompt.md`; agent `curate-extractor` | label (`fact`, `lesson`), scope per point | `extract/batch-<k>.json` |
| Writer (sonnet, one per run) | `grep/claims-fact-grepped.json`, `inputs/index.txt`, `inputs/decisions-note.txt`; agent `curate-writer` | grouping, worth, note content, `new`, `updated`, `skip` + reason | notes under `stage=` (else `knowledge/`), `write/manifest.json` |
| Drafter (sonnet, one per run) | `validate/claims-lesson.json`, `inputs/index.txt`, `inputs/rules.json`, `inputs/skills.txt`, `inputs/decisions-rule.txt`, `inputs/decisions-skill.txt`; agent `curate-drafter` | grouping, destination (rule, skill, skip), worth, evidence, body, skill `description`, `decline_hint` | `<run>/draft/rules/<scope>/<slug>.md`, `<run>/draft/skills/<scope>/<name>/SKILL.md`, `draft/drafts.json` |
| Script (`bank curate`, driver) | run dir files | sequence, retries, format and id checks, archive proof, commit body | `knowledge/`, `rules/`, `skills/` (via `apply`), `log/archive/`, `curate/decisions.jsonl` |
| Orchestrator (`agent-skills/user-invoked/curate/SKILL.md`) | `drive`, `status`, `apply --show` output | report, y/n/e per draft, the user's decline reasons | staged draft files on the user's `e`; nothing else |

Agent prompts: `agent-skills/user-invoked/curate/agents/curate-{extractor,writer,drafter}.md`.
The task prompt carries run data lines plus the role's protocol and glossary slice from `bank context agent <role>` (`bin/feature/curate/role-prompt.mjs:6-20`).

**Role call** (`runRole`, `bin/feature/curate/runner.mjs:109-162`): one `claude -p --bare` process on 9router; Bash disallowed; Read limited to the bank (plus framework skills for the drafter); Edit and Write limited to the run dir (`runner.mjs:42-51`); budget $5 and a timeout per role (`config/defaults.json` `curate_extractor_ms` 600 s, `curate_writer_ms` 900 s, `curate_drafter_ms` 1500 s: a drafter reading many logs measured 815 s of sequential Reads); `API_TIMEOUT_MS` is set from `curate_api_timeout_ms` (180 s) so one request the router never answers is re-sent after 3 min, not after the CLI's 10 min default; `CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS` is set from `curate_stream_idle_ms` (120 s) so a stream that goes silent after its headers is aborted and re-sent after 2 min (probe: silent stream re-sent at the set interval).

| Case | Check owner | What happens | State left and resume | Citation |
|---|---|---|---|---|
| the stream-json stdout shows `curate_stuck_turns` (5) failed tool calls in a row with the same tool and input (a model repeating a garbled Read path never recovers; seen in run 20261114-222140, where it burned 900 s twice) | runner | process group SIGKILLed at once; call fails with `stuck: <n> failed calls in a row: <call>`, `stuck: true`, `costUnknown: true` | driver (`S.ask`) retries once, as a timeout | `runner.mjs` `stuckWatch` |
| spawn error; timeout (process group SIGKILLed; no real cost source exists for a killed `claude -p` (probes 2026-11-14), so the call returns `costUnknown: true`, counted in `status.json` and the ledger, never as 0); non-zero exit; exit 0 with `is_error` or an `error*` subtype | runner | call fails with `timeout`, the subtype, result text or stderr tail | caller decides | `runner.mjs:91-96,118-135` |
| output file missing, older than the call start (`stale`, first call only: a verify retry keeps the valid file its first attempt wrote, since the verify errors may name other files), or not JSON | runner | call fails as an output error `output <path>: <why>; result: <text>` | caller retries once; a call other than a verify retry first removes the earlier output, since the role creates files with Edit `old_string ""`, which refuses an existing file | `runner.mjs:94-148`, `driver.mjs:184` |
| output JSON inside one code fence or followed by prose | runner | rewritten to the bare value, call ok; two fences or a second `[`/`{` value stay an output error | caller retries once | `runner.mjs:146-149`, `repair.mjs:22-35` |

### Label rules

Owner: the extractor prompt; validate checks only the schema (step 6).
- Labels are `fact` and `lesson`; there is no todo label.
- Candidate sources: every line under `Facts:`, `Lessons:` and `Failures:`, every user correction, pushback or interrupt-redirect quote.
- Scope: `<project>`, another project, or `global` (`protocol/glossary.md` Scope).
- The extractor never judges `in-repo`.

### Drafting rules

Owner: the drafter prompt; verify checks the formats (step 10).
- Each lesson group gets one destination: a rule, a learned skill, or a skip (`no-evidence`, `not-rule`, `user-ordered`, `covered`, each with a non-empty `reason`).
- Evidence: `quote` is `user <date> "<text>"` (from the claim's `quote` or the log line's user tag), `commit <sha>`, or `<path>:<line>` outside a session log, including the file:line or user quote a `Failures:` line cites (no `(source: ...)` needed); a `work/<p>/log/<f>:<n>` citation counts only when that line carries `(source: ...)`; the claim's own log line never counts.
- A lesson a rule, protocol heading or skill already holds skips `covered`, reason `covered by <path>`.
- A `(bank: <target>)` log line whose target exists skips `user-ordered`, no staged file.
- Every draft, skips included, carries a non-empty `decline_hint`, shown to the user and never stored as a reason.
- A lesson matching a declined ledger entry (root cause, or same edit to same target) in `inputs/decisions-rule.txt` or `inputs/decisions-skill.txt` (last 90 days) is still drafted, with `declined_before: {summary, src, run, date}`.
- Skills: the drafter edits a `bank:<scope>` skill whose `description` owns the moment, never a `framework` skill; a framework skill that holds the lesson gives `skip: covered` with the learned-skill path as target; otherwise a new learned skill. An edit rewrites the `description` from the whole new body (`protocol/rule-skill.md` Description).
- A rule edit or skill edit stages the full new body; a skill body has no frontmatter.
- Rule budget is not enforced here; `bank check` reports it.

## Steps

Every step uses one shape: **Run by**, **Input**, **Accepts**, **Rejects and failures** (case | check owner | what happens | state left and resume | citation), **Not checked**.
Citations are against `main` at the time of writing; `curate/` stands for `bin/feature/curate/`.
A driver step failure always writes `status.json` failed with `step`, `error` (first 300 chars), `class`, `costUsd` and `costUnknown` when a role was called, and one ledger line (`driver.mjs:236`, `run-state.mjs:25-29`); the rows below say "run fails at `<step>`" for that, and "resume" means `bank curate drive --resume <run>` (step 13).

### 1. Background start

- **Run by**: `bank curate-bg --quiet` at session start (Claude Code `SessionStart` in `hooks/hooks.json`, opencode once per main session in `adapters/opencode/bank.js`), or by hand with `[--project p]` (`curate/bg.mjs:109-155`).
  No session-end trigger exists.
- **Input**: PATH, `NINEROUTER_KEY`, `NINEROUTER_URL`, run states, `runs.jsonl`, `work/*/log/`.
- **Accepts**: the gate passes every check in this order (`gate()`, `bg.mjs:42-58`): background curate not switched off (no `.cache/curate/bg-off`; `bank curate-bg --off` writes it, `--on` removes it); `claude` on PATH; key and URL set; no running run of any project; no breaker; no ready run of any project; a project qualifies; the router answers any HTTP response within 2 s; the lock is free.
  A project qualifies with at least 5 settled logs (`CURATE_AT`) and no cooldown; the one whose oldest settled log is oldest wins, ties by name; `--project` is the only candidate (`bg.mjs:24-36`).
  Then the lock is held, old runs are pruned, a passing gate deletes `bg-skip.json`, and a detached child runs the driver (step 3) with stderr to `.cache/curate/bg.log` (`bg.mjs:138-148`).
  The child chains: after a run that ends `ready` it gates again and runs the next pick; it stops when the gate refuses, a run fails or ends without a new ready run, or `--project` was given (`bg.mjs:72-81`).
  In practice the chain stops after the first `ready` run.
- **Rejects and failures**:

| Case | Check owner | What happens | State left and resume | Citation |
|---|---|---|---|---|
| no bank dir; called inside a background child | `curateBg` | exit 0, nothing | none | `bg.mjs:111,128` |
| `--project` without value | `curateBg` | exit 2 | none | `bg.mjs:112` |
| refusal `off`, `no-claude`, `no-key`, `no-router`, `breaker` | `gate()` | writes `bg-skip.json` `{project, reason, at}`; a write error removes the earlier file; `--quiet` exit 0, else exit 1 with the reason | `context works` shows `bg curate skipped: <reason>` for 24 h when no ready or failed notice applies; breaker clears when a run ends other than infra-failed | `bg.mjs:15,63-69,114-120,130-136`, `bin/feature/context.mjs:64,69-80` |
| refusal `running`, `cooldown`, `below-threshold`, `locked` | `gate()` | deletes `bg-skip.json`; `--quiet` exit 0, else exit 1 | next session start gates again | `bg.mjs:130-136` |
| refusal `unreviewed` (with count) | `gate()` | deletes `bg-skip.json`; `--quiet` exit 0, else exit 1 | background curate of every project pauses until the ready run is committed | `bg.mjs:50,133` |
| refusal inside the chain | `runChain` | as above for the reason; exit 0 | as above | `bg.mjs:77-78` |
| child spawn error | `curateBg` | lock released; `--quiet` exit 0, else exit 1 | none | `bg.mjs:149-153` |
| child without the current lock token | `curateBg --bg-run` | exit 0, no run | none | `bg.mjs:122-124` |

- **Not checked**: the router ping proves reachability only; model and key are checked by preflight (step 3).

### 2. Manual start and status

- **Run by**: the orchestrator: `bank curate drive [--project p|--all] [--skip-session <id>] [--resume <run>]`, `bank curate status <run> [--wait] [--why]`, `bank curate ready`, `bank curate runs [n]` (`curate/drive.mjs`).
- **Input**: flags, run states, the lock.
- **Accepts**: `drive` prints `run <id> ready` (exit 0) when a ready run exists (of the project; of any project when `--project` is absent), `run <id> running` for the project's running run, else probes the lock and starts a detached `curate --drive-run` child (output to `bg.log`) and prints `run <id> started` once a new open run appears within the start window (preflight worst case + 30 s) (`drive.mjs:79-123`).
  The child runs the driver in foreground mode with `manual: true`; `--all` runs every project with uncurated logs and no open run, one after another (`drive.mjs:147-161`).
  `status` exits 0 ready or reviewed, 1 failed (prints `step`, `error`; with `--why` the `roles.jsonl` lines, the verify `error` lines of `findings.jsonl` and raw output paths), 2 running, 3 unknown; `--wait` polls up to 540 s (`drive.mjs:185-207`).
- **Rejects and failures**:

| Case | Check owner | What happens | State left and resume | Citation |
|---|---|---|---|---|
| `--skip-session` without value or under 8 chars | `skipSessionError` | exit 2 `bank: curate drive: --skip-session needs a session id (full or a prefix of >= 8 chars)`, checked before the lock probe and the spawn; no child spawned | none | `prep.mjs:17-18`, `drive.mjs:84-85` |
| `--resume` without a valid id or with `--all`; no project | `drive` | exit 2 | none | `drive.mjs:90-95` |
| lock held, before spawn or after the child exited | `drive` | exit 1, stdout `locked`; with `--all` and open runs, lists them, exit 0 | none | `drive.mjs:106-111,126-130` |
| child spawn throws or emits `error` | `drive` | exit 1 | none | `drive.mjs:116,124` |
| child exits 0 without a new run | `drive` | `nothing to curate`, exit 0 | none | `drive.mjs:125` |
| no run within the window, child alive | `drive` | SIGTERM, then SIGKILL of its process group; lock freed only when held by the child's pid; exit 1 `no run created within <ms> ms; driver stopped`; when the pid is unknown (`driver pid unknown, not stopped`) or the child outlives SIGKILL (`driver pid <pid> still running after SIGKILL`), nothing is stopped or freed and the lock is kept | a `-prepfail` dir may exist; a kept lock blocks curate until released or 3 h old | `drive.mjs:131-137`, `bin/infra/lock.mjs:13,28` |
| child exits non-zero before a run exists | `drive` | with `--resume` and the resumed run's status written at or after drive's start: prints that run's status (`run <id> failed`, `step <step>`, `error <error>`), exit 1; else, when a `-prepfail` dir was written at or after drive's start, exit 1 `driver exited <n> before creating a run; step <step>: <error>; see <dir>`, else exit 1 `driver exited <n> before creating a run; see <bg.log>` | reason in the `-prepfail` dir | `drive.mjs:139-143,198-204` |
| `status` of an unknown run or bad id | `status` | exit 3 | none | `drive.mjs:188-191` |

- **Not checked**: `drive` skips the gate's breaker, cooldown, `CURATE_AT` and other projects' ready runs.

### 3. Driver and preflight

- **Run by**: `runDriver()` (`curate/driver.mjs:210-276`) from the background child (lock held) or `--drive-run` (takes the lock).
- **Input**: project, mode, `--skip-session`, `--resume`.
- **Accepts**: preflight passes, then prep (step 4) or resume (step 13), then steps 5 to 10; a run with only noise runs validate and verify only (`driver.mjs:199-207,261-263`).
  Preflight: one streamed call with `max_tokens: 16` per distinct role model alias, each within 30 s (`curate_preflight_ms`); skipped when URL or key is unset (`curate/preflight.mjs:14-36`).
  Success writes `status.json` `ready` with `counts {drafts, updates, newNotes}`, `costUsd`, `costUnknown`, `roleCosts`, and a ledger line (`driver.mjs:265-270`).
  Each step writes `status.json` `running` with `step` (plus `role`, `attempt` during a role call); each role call appends one `roles.jsonl` line (`driver.mjs:237,242-254`).
  Every bad event of a run appends one line to the run's `findings.jsonl` (format owner `bin/entity/findings.mjs`: `SEVERITIES`, `appendFinding()`, `readFindings()`): `{at, step, role?, attempt?, severity, class?, message, target?, src?}`, append-only, uncapped; `src` is `<log>:<line>`, `target` a note or draft target.
  A ledger write failure never changes a run's result; recording an event never changes pass or fail.
  Severities and their producer:
  - `retry`: driver, each role re-ask (extractor after a bad output or after validate, writer or drafter after verify, any role after a timeout or stuck kill); message = the text appended to the prompt.
  - `error`: `validate`, each `batch-<k>: ...` error (`class`; `src` on a line-out-of-range, foreign-log or no-candidate error); `verify`, each writer or drafter error (`class`, `role`, `target` when the error is on one item). Written on every call, re-validate and second verify included.
  - `warn`: `verify`, each `warn:` line, on every call; `apply`, each `from-kept <from>: <reason>` (a move whose source note is kept, `target` = the move target).
  - `repaired`: `repair`, each `repaired: ...` action.
  - `dropped`: `validate`, each claim written to `validate/drops.json`; `verify --final`, each writer report or draft it removes; `apply`, each entry written to `apply/dropped.json` or `apply/refused.json`.
  - `timeout`: driver, each role call that timed out (`role`, `attempt`).
  - `fail`: driver, the run's final failure (`step`, message = the status error).
  The lock is released at the end in both modes (`driver.mjs:274`).
- **Rejects and failures**:

| Case | Check owner | What happens | State left and resume | Citation |
|---|---|---|---|---|
| foreground and lock held | `runDriver` | exit 1 `curate: locked` | none | `driver.mjs:212` |
| preflight non-2xx, error or timeout | `preflight` | run fails at `preflight`, error `preflight: <alias> (<model>) HTTP <status> <body, first 120 chars>` (non-2xx) or `preflight: <alias> (<model>) <timeout or error message>`, class infra | `<stamp>-<project>-prepfail` dir; counts toward cooldown and breaker; cannot resume | `preflight.mjs:23-32`, `driver.mjs:51-55,257-258` |
| unexpected exception | driver | run fails at the current step | resume | `driver.mjs:271-272` |

- **Not checked**: a fault that appears after preflight (a 200 reply that is not a message) surfaces at the role call.

### 4. Prep

- **Run by**: `bank curate prep [--project p|--all] [--batch N] [--budget N] [--latest N] [--one-batch] [--skip-session <id>] [--stage] [--json] [--manual]` (`curate/prep.mjs:20-128`); the driver passes `--project <p> --stage --json --one-batch` (`driver.mjs:58-60`).
- **Input**: `work/<p>/log/*.md` (not `log/archive/`), open runs, bank `HEAD`.
- **Accepts**: per project:
  - Units are formed (Terms); held files and, with `--skip-session <id>`, logs whose `session:` starts with the id and stubs named `-stub-<first 8 chars>` are left out (`skip session <id>: <n> files`) (`prep.mjs:53-64`).
    A log without a `session:` line is never matched by `--skip-session`.
  - Kept: a unit whose log is readable, not fresh, and not of a session with a live transcript; no orphan stub is kept (`prep.mjs:68-77`).
    Every log of a session whose stub has a live transcript is left out of the run, including a log with no stub (`prep.mjs:58,68-74`).
    An unclosed log is also left out while its session's Claude Code transcript is live; a log without `session:` is left out while any session whose cwd is in the project is live, or any stub of the project has a live transcript (`prep.mjs` `liveTranscripts`).
  - Noise: orphan stubs that are readable, not fresh and not live, and kept units whose log has no curatable line (their paired stub goes with them); listed in `units.json` `noise`, sent to no role, archived at commit (`prep.mjs:78-91`).
  - Unit text holds only log `Lessons:`, `Failures:` and `Facts:` lines, each prefixed with its log line number; a paired stub adds no text (`sections.mjs:137-146`).
  - Units sort by file name; `--latest N` keeps the newest N; batches pack in that order up to `--budget` characters (default 40000) and optionally `--batch` units; a unit over the budget is a batch alone; `--one-batch` keeps the first batch and prints `left for a later run: <m> units` (`prep.mjs:92-115`).
  - Writes `units.json` `{project, run, batch, budget, batches, units, noise, started, startCommit, staged?}`, `prep/batch-<k>.prompt.md`, and with `--stage` `status.json` `running` (`prep.mjs:116-120`).
  - Makes no commit and reads no git state except `startCommit`.
- **Rejects and failures**:

| Case | Check owner | What happens | State left and resume | Citation |
|---|---|---|---|---|
| `--batch` or `--budget` not an integer >= 1; `--latest` not an integer >= 0 | `prep` | exit 2 | none | `prep.mjs:23-41` |
| no project name and no `--all` | `prep` | exit 2 | none | `prep.mjs:33-36` |
| `--skip-session` without value or under 8 chars | `skipSessionError` | exit 2 `bank: curate prep: --skip-session needs a session id (full or a prefix of >= 8 chars)` | none | `prep.mjs:17-18,43-47` |
| nothing left, or all fresh | `prep` | `<p>: nothing to curate`, exit 0, no run dir; the driver exits 0 without a run | none | `prep.mjs:65,95`, `driver.mjs:63` |
| `git rev-parse HEAD` fails | dispatcher | exit 1 after the run dir was created | dir without `units.json`: not an open run, never pruned | `prep.mjs:116-117`, `curate/index.mjs:66-68` |
| driver: prep exits non-zero or prints no JSON line | driver | run fails at `prep` in a `-prepfail` dir | cooldown; cannot resume | `driver.mjs:61-65` |

- **Not checked**: content added to a unit file after prep (Open C1); unit size (Open R4). A `##` heading is read as a section; only a known label or a heading alone on its line ends one, so `Word: text` asides stay inside it.

### 5. Extract

- **Run by**: driver `extractStep`; one role call per batch, at most 4 at once (`driver.mjs:17,94-113`).
- **Input**: prompt lines `bank=`, `repo=`, `project=`, `projects=` (existing projects, `projectList()`), `out=` (`extract/batch-<k>.json`), `units=` (`prep/batch-<k>.prompt.md`), plus the extractor slice.
- **Accepts**: every batch call ends ok with a parsable `extract/batch-<k>.json`; content per Label rules.
  The extractor Reads only the bank.
- **Rejects and failures**:

| Case | Check owner | What happens | State left and resume | Citation |
|---|---|---|---|---|
| `bank context agent extractor` exits non-zero or prints nothing | driver | run fails at `extract` `context agent extractor failed` | resume | `driver.mjs:96-97,241` |
| output error | runner | that batch re-runs once with the error appended; a second failure fails the run at `extract` | resume reruns only batches without a parsable output | `driver.mjs:104-111` |
| a call times out | driver (`S.ask`) | the call is retried once; a second timeout fails the run at `extract` | resume | `driver.mjs` |
| other call failure (crash, budget, auth) | runner | no retry; run fails at `extract` | resume | `driver.mjs:111` |

- **Not checked here**: that every line got a candidate; step 6 (Validate) rejects a batch that skips a curatable log line, and the retry above re-asks.

### 6. Validate

- **Run by**: `bank curate validate --run <id>` (`curate/validate.mjs:10-70`, `curate/schema.mjs:19-62`), from the driver after extract (`driver.mjs:116-133`).
- **Input**: `extract/batch-<k>.json`, the unit files in `work/<p>/log/`.
- **Accepts**: per batch a JSON object keyed by exactly its unit log names, each value an array of `{line, section, claim, label, scope, quote?}`; `log`, when set, is the unit's log (line checked against its line count); an unknown extra field such as an old `keep` is ignored.
  A scope naming another project with neither `knowledge/<s>` nor `work/<s>` becomes drop `unknown-project:<s>`; `verify` lists each such drop in a `warn: dropped unknown-project:<s> <id>: <claim>` line (also in `verify/summary.txt`), so the user sees the claim, not only the count.
  Writes `validate/claims-fact.json`, `validate/claims-lesson.json` (with `quote`), `validate/drops.json`; prints `validated <n> batches: ...`; exit 0.
- **Rejects and failures** (each error prints `batch-<k>: <log>: <problem>`, last line `failed: <k,...>`, exit 1, no claims file written):

| Case | Check owner | What happens | State left and resume | Citation |
|---|---|---|---|---|
| batch file missing or not JSON; not an object; a key not a unit of the batch; a unit without key or with a non-array value | `validate`, `validateBatch` | batch fails | driver retry below | `validate.mjs:29-33`, `schema.mjs:21-26` |
| candidate: not an object; `label` not `fact|lesson`; empty `section` or `claim`; `quote` not a string; a `target` or `match` key; scope not `<project>`, `global` or a project-name shape | `validateBatch` | batch fails | driver retry below | `schema.mjs:29-33,41-42,51` |
| unit: a curatable log line (non-empty, not `none`, under `Lessons:`, `Failures:` or `Facts:`) with no candidate: `<log>: line <n> of <log> has no candidate` | `validateBatch` | batch fails | driver retry below | `schema.mjs:61`, `sections.mjs` `curatableLines` |
| candidate: `log` not the unit's log; `line` not an integer in 1..file line count (a file removed since prep reads as one line) | `validateBatch` | batch fails | driver retry below | `schema.mjs:37-40`, `bin/infra/fs.mjs:25` |
| driver: failed batches not yet retried | driver | each re-runs once with its error lines; validate again | none | `driver.mjs:120-131` |
| driver: after the retry (and for a batch already retried at extract) | driver, `validate --final` | a `format` error left: run fails at `validate`; `omission` errors accepted; each `item` candidate goes to `validate/drops.json` as `{..., label: drop, reason: invalid: <problem>, src}`, one `dropped` finding each, and archiveProof keeps its `log` in `log/` (an `unknown-project:` drop does not); exit 0 | resume | `driver.mjs` `validateStep`, `validate.mjs` |
| driver: a failed retry call, or exit 1 without `failed:` | driver | run fails at `validate` (`extract` for a failed retry call) | resume | `driver.mjs` `validateStep` |

- **Not checked**: whether an unknown project is a typo (each `unknown-project` drop is listed as a `warn:` line at verify); a stub (no stub line is extracted).

### 7. Grep

- **Run by**: `bank curate grep --run <id>` (`curate/repo-grep.mjs:230-295`), from the driver (`driver.mjs:137`).
- **Input**: `validate/claims-fact.json`; per claim its scope's repo: a path under `## Repo path` (or a `Repo:` line) in `knowledge/<scope>/overview.md`, else none: a stub `cwd:` is never used; only the git root of that path counts, a non-git path is `ungrepped` (`repo-grep.mjs:39-100`).
- **Accepts**: per claim one `rg --fixed-strings` pass over all keywords (first 50 matching lines per file, lines cut to a 300-column preview), one `rg --count-matches` per keyword, one uncapped pass over the rarest keyword(s) when that count is under 50 (so a fact line past 50 common-keyword lines is a candidate), and `git log --grep` per keyword, each within 10 s (`grep_ms`), else the claim is ungrepped; output is read line by line as it streams and only the top 5 candidates are kept, so output size never fails a claim or grows memory; attaches `grep {hits (top 5 lines or commit subjects by number of distinct keywords held, ties in rg order), count (matches of the rarest keyword found), generic (count >= 50)}`; a claim with no keyword gets empty `grep`; a claim citing `file:line` is grepped like any other; writes `grep/claims-fact-grepped.json`, exit 0 (`repo-grep.mjs:runRipgrep,repoGrep`).
- **Rejects and failures**:

| Case | Check owner | What happens | State left and resume | Citation |
|---|---|---|---|---|
| `validate/claims-fact.json` missing | `repoGrep` | exit 1; run fails at `grep` | resume | `repo-grep.mjs:232-234` |
| `global` claim (never grepped, by design); `rg` not installed | `repoGrep` | claim gets `ungrepped: true`, grep skipped; no repo evidence reaches the writer | none | `repo-grep.mjs:240-246,274-279` |
| project claim with no repo (overview has no `## Repo path`; stub `cwd:` is never used) | `repoGrep`, `verify` | claim gets `ungrepped: true, gap: no-repo-path`, grep skipped; `verify` prints one `warn: project <scope> has no ## Repo path ...` line per scope and keeps it in `verify/summary.txt`; a fact the repo docs already hold can still be written as a note in `knowledge/<scope>/` | none | `repo-grep.mjs:repoGrep`, `verify.mjs:verify` |
| one `rg` call fails (exit 2) or times out, or `git log` times out or fails inside a git repo | `runRipgrep` | claim gets `ungrepped: true`; keywords are passed as literal strings (`--`) | none | `repo-grep.mjs:runRipgrep` |
| step over 300 s (`curate_cli_ms`) | driver | run fails at `grep` `timeout` | resume | `driver.mjs:221-224` |

- **Not checked**: that a project overview names a repo: without `## Repo path` its claims are `ungrepped` with `gap: no-repo-path` and verify prints one `warn:` per scope.

### 8. Inputs

- **Run by**: `bank curate inputs --run <id>` (`curate/inputs.mjs:19-49`), from the driver after grep.
- **Input**: `curate/decisions.jsonl`, rules of `global` and the project, `validate/claims-fact.json`, INDEX items, skill dirs.
- **Accepts**: writes `inputs/rules.json` (`[{path, summary}]`), `inputs/index.txt` (INDEX rows for global, the project and every fact-claim scope; each row carries the full summary, whitespace collapsed to one line, where the session INDEX clips a row at 80 chars), `inputs/decisions-rule.txt`, `inputs/decisions-note.txt`, `inputs/decisions-skill.txt` (ledger slice per layer, last 90 days), `inputs/skills.txt` (`<name> | <owner> | <path> | <first description line>`; owners `bank:<scope>` and `framework`, `system` excluded).
- **Rejects and failures**:

| Case | Check owner | What happens | State left and resume | Citation |
|---|---|---|---|---|
| a ledger line not JSON or invalid | `readLedger` | exit 1 `curate/decisions.jsonl:<n>: <problem>`; run fails at `inputs` | every project fails here until the line is fixed by hand; resume | `inputs.mjs:20`, `bin/entity/ledger.mjs:96-104` |

- **Not checked**: none.

### 9. Write and draft

- **Run by**: driver `writeDraftStep`; writer and drafter in parallel, one call each (`driver.mjs:136-153`).
- **Input**: writer lines `facts=`, `index=`, `decisions=` (note slice), `out=` (`write/manifest.json`), `stage=` (`<run>/write/stage`); drafter lines `lessons=`, `index=`, `rules=`, `skills=`, `decisions=`, `decisions_skill=`, `out=` (`draft/drafts.json`); both plus `bank=`, `repo=`, `project=` and the role slice.
- **Accepts**:
  - Writer: each claim id in exactly one manifest entry `{target, status: new|updated|skip, claims, summary, reason?, ungrepped?, note?, skipped_before?}`; skip reasons `in-repo|dup-note|thin|pointer|unstable|procedure|user-ordered`; with `stage=` it writes `<stage>/knowledge/<target>.md` (`updated` starts from a copy of the bank note) and nothing under `bank=`.
    The prompt asks an `updated` note to change only the lines that change; code does not check it.
    A claim with no resolvable repo (`ungrepped`, `global` included) never qualifies for the `in-repo` skip (`agent-skills/user-invoked/curate/agents/curate-writer.md:30`).
  - Drafter: `draft/drafts.json` entries `{target, from?, claims, summary, quote, decline_hint, declined_before?}` plus `description` for a skill, or `{target, claims, skip, reason, decline_hint}`; staged files per Drafting rules.
  - A role whose last `roles.jsonl` line is ok in a resumed run is not called (`driver.mjs:146`).
- **Rejects and failures**:

| Case | Check owner | What happens | State left and resume | Citation |
|---|---|---|---|---|
| grep or inputs exits non-zero | driver | run fails at that step | resume | `driver.mjs:137` |
| writer or drafter slice empty or non-zero | driver | run fails at `write` or `draft` | resume | `driver.mjs:139-141` |
| role output error | runner | kept for that role's one retry in step 10 | none | `driver.mjs:150` |
| a role call times out or is killed as stuck | driver (`S.ask`) | the call is retried once; a second timeout fails the run at `write` or `draft` | resume reruns only the failed role | `driver.mjs` |
| other role failure (crash, budget) | runner | no retry; run fails at `write` or `draft` | resume reruns only the failed role | `driver.mjs:149` |

- **Not checked**: worth, grouping, destination and evidence choice are the prompts' (Label rules, Drafting rules).

### 10. Repair and verify

- **Run by**: driver `verifyStep`: `bank curate repair --run <id>`, then `bank curate verify --run <id> --json` (`driver.mjs:155-197`).
- **Input**: manifest, staged notes, `draft/drafts.json`, staged drafts, `grep/claims-fact-grepped.json` (else `validate/claims-fact.json`), `validate/claims-lesson.json`, `started`.
- **Accepts**:
  - Repair (always exit 0, one `repaired:` line per fix): deletes staged notes no manifest entry names or whose entry is a skip; adds `created: <today>` to a written staged note without one; merges repeated `draft/drafts.json` targets into one entry (claims union, first non-skip entry wins; `verify`'s `duplicate draft target` stays as the backstop); keeps a claim id listed twice inside one writer manifest entry once (an id shared by two entries stays for `verify`); does nothing when the manifest is absent or not an array (`curate/repair.mjs:37-74`).
  - Verify with no error: writes `verify/summary.txt` (manifest summary lines plus warnings), prints `verified <n> reports`, exit 0; `--json` last line `{writer: [], drafter: [], warnings}` (`verify.mjs:331-346`); runs no git command.
  - Warnings, written to `verify/summary.txt`, not failures: a summary over 80 chars; a false receipt (`new|updated` note missing or older than `started`; a skip entry's note changed during the run); a draft without its staged file; a skill edit keeping fewer than half of the existing non-empty lines (`warn: skill edit <target> removes <n> of <m> lines`).
- **Rejects and failures** (verify prints each error, `verify failed`, exit 1; errors are kept per role):

| Case | Check owner | What happens | State left and resume | Citation |
|---|---|---|---|---|
| `units.json` without `started` | `verify` | exit 1 `run predates verify; rerun curate prep`, no role errors | driver row "no JSON result" | `verify.mjs:74-77` |
| writer: entry fails the schema (target `<scope>/<slug>`, status, summary, non-empty claims, skip reason, `ungrepped` boolean, `skipped_before {date, reason}`); manifest not an array; invented, duplicate or missing claim id; `new|updated` target scope not `global`, not the project and not the scope of a claim in that entry's own `claims` | `verify`, `validateReport` | writer error | driver retry | `verify.mjs:95-124`, `schema.mjs:65-91` |
| writer: written note without frontmatter, `created` or `summary`, or without `source` (frontmatter `source` or per-fact `(source: ...)` in body); `source` (frontmatter or per-fact) starting `work/`; unreadable | `verify` | writer error | driver retry | `verify.mjs:207-231` |
| drafter: `draft/drafts.json` missing while lessons exist, not JSON or not an array; an entry without string `target`; duplicate target; bad claims list; claim not in `validate/claims-lesson.json`, in two drafts, or lesson in no draft; `decline_hint` missing; skip reason not allowed or without `reason` | `verify` | drafter error | driver retry | `verify.mjs:181-218,230-235,322-326` |
| drafter: target not `rules/...` or `skills/<global|project>/<name>/SKILL.md`; non-skip rule draft whose target scope is not `global`, not the project and not the scope of a claim in that draft's own `claims` | `verify`, `layerOf` | drafter error | driver retry | `verify.mjs:219-229`, `curate/target.mjs:13-23` |
| drafter: `quote` missing or not evidence per Drafting rules (incl. a `work/` path outside the bank, out of range or unreadable); a `user` quote absent from every cited claim's log; a `commit` sha absent from the claim scope's repo (skipped when the scope has no repo path) | `verify` | drafter error | driver retry | `verify.mjs:240-290` |
| drafter, rule: summary missing; frontmatter after apply's fill fails `ruleProblems` (problems the existing rule already had excepted); bad `from` | `verify`, `fromProblem` | drafter error | driver retry | `verify.mjs:291-306` |
| drafter, skill: `description` missing, multi-line, over 250 chars, or holds `"` or `\`; summary missing; `from` present; staged body has frontmatter | `verify` | drafter error | driver retry | `verify.mjs:49-70` |
| drafter: `declined_before` not four strings `{summary, src, run, date}` | `verify` | drafter error | driver retry | `verify.mjs:312-319` |
| driver: repair exits non-zero | driver | run fails at `verify` `repair failed: ...` | resume | `driver.mjs:161-162` |
| driver: verify exits non-zero with no JSON result | driver | run fails at `verify`, no role retry | resume | `driver.mjs:163-165` |
| driver: errors for a role, or its output error from step 9 | driver | one `retry` line in `findings.jsonl` per such role; each re-runs once with its errors; repair and verify again | none | `driver.mjs:176-191` |
| driver: a retry call fails other than by output | driver | run fails at `write` or `draft` | resume | `driver.mjs:188` |
| driver: errors left after the retry | driver, `verify --final` | a `format` error left: run fails at `verify` with the first 3 errors; `omission` errors accepted; else each item with an `item` error leaves `write/manifest.json` (and its staged note) or `draft/drafts.json` (and its staged file), is appended to `apply/dropped.json` as `{target, reason: verify: <error>, src: [<log>]}`, merged by target with src union on resume (so archiveProof keeps its logs in `log/`); a staged file is removed only inside the run's stage or draft dir; `verify --final` on an unstaged run exits 2, gets one `dropped` finding and one `warn: dropped <target>: <error>` line in `verify/summary.txt`; repair and verify run once more, where any error but an omission fails the run | resume | `driver.mjs` `verifyStep`, `verify.mjs` `verify`, `drop.mjs` `dropItems` |
| `bank curate validate` or `verify` without `--final` (manual use, the driver's first call, `noiseOnlySteps` uses `--final`) | CLI | any error exits 1, as before | none | `validate.mjs`, `verify.mjs` |

- **Not checked**: a skill target's scope against its claims (Open V3).

### 11. Review and apply

- **Run by**: the orchestrator with the user: `bank curate apply --run <id> --show`, then `bank curate apply --run <id> --yes <numbers|none> [--decline-reasons '{"<n>": "<reason>"}'] [--veto-notes <targets>]` (`curate/apply.mjs:243,449-458`).
  Each `apply` and `commit` first records journaled targets whose bank bytes match as applied and deletes the journal (`curate/index.mjs:64`, `apply.mjs:67-77`).
- **Input**: `draft/drafts.json`, staged drafts and notes, manifest, `apply/shown.json`, `apply/apply.json`, bank files, `startCommit`.
- **Accepts**:
  - `--show`: drops each non-skip draft whose bank target differs from `startCommit` and is not this run's own applied bytes (`dropped <target>: target-changed`, `apply/dropped.json`); prints `DRAFTS <n>`, the `MANIFEST` block, `SKIPPED <n>` with `decline-hint:` lines, then numbered drafts (`NEW|EDIT|move`, diff, `from:`, `description:`, `quote:`, `src:`, `declined-before:`, `decline-hint:`); saves the numbered targets in `apply/shown.json` (`apply.mjs:88-115,171-241`).
    `DRAFTS 0` is the only evidence of no drafts.
  - `--yes`, `--veto-notes`: all checks below run before any bank write; then approved drafts are written with frontmatter (rule `source`, `created`, `summary`; skill `name`, `description`, `source`, `created`; an existing target keeps `created` and appends the quote to `source`) (`apply.mjs:431-447`, `target.mjs:5-11`); a NEW target is never overwritten; a target whose bank bytes equal this run's applied sha256 is not written again (`apply.mjs:347,385-396`).
  - A move removes its `from` only when its bytes equal those at `startCommit`; else `from` stays and `from-kept <from>: changed` (or `conflict`, with the path of a kept copy) prints (`apply.mjs:33-46`).
  - Vetoes: a staged run discards the staged note; an unstaged run deletes a `new` note and restores an `updated` one from `startCommit` (`apply.mjs:375-382`).
  - Declines go to `curate/decisions.jsonl` with the user's reason (`layer: skill` for skills) (`apply.mjs:398-414`).
  - Staged runs promote each `new|updated`, not vetoed, note to `knowledge/`; an identical bank file counts as promoted (`apply.mjs:117-169`).
  - `apply/apply.json` `{applied, declined, vetoed, refused?, fromKept?}` merges across calls: `vetoed` is a union; `applied` and `declined` are keyed by target, the later decision wins (`apply.mjs:50-65`).
  - Review time: `--show` writes `shownAt` (epoch ms) into `apply/shown.json`; each `applied` draft row (rule, skill; not note rows) and each `declined` row in `apply/apply.json` carries `appliedAt` (epoch ms, the moment `--yes` wrote the decision) and `shownAt` (copied from the last `--show`; absent when none ran). Review time of a draft is `appliedAt - shownAt`; drafts decided in one `--yes` call share one `shownAt`. A rerun keeps the first stamps.
  - All drafts declined, or `DRAFTS 0`: `--yes none` writes `apply/apply.json`.
- **Rejects and failures**:

| Case | Check owner | What happens | State left and resume | Citation |
|---|---|---|---|---|
| no `--run` of an existing run | dispatcher | exit 2 | none | `index.mjs:58-62` |
| none of `--show`, `--yes`, `--veto-notes` | `apply` | exit 2 with usage | none | `apply.mjs:449-458` |
| `apply/apply-pending.json` not `{entries: [...]}` | `recoverApply` | exit 1 `invalid apply journal` | journal stays; fix by hand | `apply.mjs:72` |
| non-skip target outside the rule and skill layers; veto target not a `new|updated` manifest entry; unstaged run: vetoed `updated` note changed in git after `startCommit` (`veto refused`) | `applyChosen` | exit 1 | none | `apply.mjs:267-274,304-319` |
| `--decline-reasons` not a JSON object; `--veto-notes` empty; `--yes` token not an integer in 0..n | `applyChosen`, `parseYes` | exit 2 | none | `apply.mjs:245-257,278-300,325-329` |
| non-skip list differs from `apply/shown.json` | `applyChosen` | exit 1 `drafts changed since --show; rerun --show` | none | `apply.mjs:331-335` |
| approved `from` absolute, outside the bank, outside `rules/` or `skills/`, equal or same file as the target, or not an existing file | `fromProblem` | exit 1 | none | `apply.mjs:349-353`, `verify.mjs:20-39` |
| approved draft without its staged file; declined draft without a user reason (`declined without a reason`) | `applyChosen` | exit 1 | none | `apply.mjs:354-371` |
| NEW target created by another writer after the check | `publishNew` | exit 1 `target created by another writer after the check; rerun --show` | landed targets recorded as applied; rerun `--show`, `--yes` | `apply.mjs:388-396` |
| staged note: target exists (`new`), changed since `startCommit` (`updated`), staged file missing, or write fails | `promoteNotes` | `refused <t>: <reason>; units re-staged by a later run`; staged file and manifest entry removed; `apply/refused.json` | sources stay in `log/` | `apply.mjs:133-166` |

- **Not checked**: with no `apply/shown.json` (no prior `--show`) `--yes` numbers map to the current list (`apply.mjs:332`).

#### Approval

- The orchestrator asks y/n/e per draft in batches of at most 10; `e` edits the staged file and re-shows the draft.
- A decline needs the user's own reason; the `decline_hint` is never stored as the reason.
- Notes are shown in the Report block and never asked; the user vetoes with `--veto-notes` only on request.
- An approved global skill takes effect next session through `bank skills-sync`; a project skill through the session-start index.
- A lesson changing `protocol/protocol.md` gets no prompt: the user opens a framework PR.

### 12. Commit

- **Run by**: `bank curate commit --run <id>` (`curate/commit.mjs:55-154`).
- **Input**: `apply/apply.json`, `draft/drafts.json`, manifest, `apply/dropped.json`, `apply/refused.json`, `units.json`, `verify/summary.txt`.
- **Accepts**:
  - Records drafter and writer skips in `curate/decisions.jsonl`; a rerun adds no duplicate (`commit.mjs:105-116`).
  - Archive proof (`curate/archive.mjs:62-179`): a source file moves to `log/archive/` only when every outcome sourced by its claims is resolved; an unresolved outcome keeps its source files (all run files when its source is unknown); a unit's log and stub move together; noise files are archived.
  - Each archived file keeps its bytes: it is hard-linked under the first free name in `archive/` (a name already there gets a `-1`, `-2` suffix, never overwritten), then its `log/` name is unlinked; a rerun after a crash between the two finds the same-inode link and only unlinks (`archive.mjs:182-207`).
- Accepted risk (owner, 2026-11-15): a writer that replaces `log/<name>` between the link and the unlink loses that write; the window is one syscall.
  - Runs `bank check` and prints each problem as `warn:`; it never halts (`commit.mjs:119-122`).
  - Writes `commit/body.txt` from run files: head `curate: <project>: <n> knowledge, <n> rules, [<n> skills, ]<n> logs`, manifest summary lines, `applied:`/`declined`/`vetoed` lines, one `- <log> -> <outcomes>` line per unit and `- <noise> -> noise`, and `run: <id>` (`commit.mjs:123-139`, `curate/reports.mjs:37-53`).
  - Calls `bank sync --msg commit/body.txt`, then writes `committed.txt` with the sha of the newest commit whose body has the line `run: <id>` and prints `committed <sha>: <head>` (`commit.mjs:140-152`).
- **Rejects and failures**:

| Case | Check owner | What happens | State left and resume | Citation |
|---|---|---|---|---|
| staged run or non-skip drafts without `apply/apply.json` (`curate commit: missing apply/apply.json; run curate apply first`); a non-skip draft neither applied nor declined (`curate commit: undecided draft: <target>`); `committed.txt` exists (`already committed`); no `verify/summary.txt` (`run curate verify first`); an approved path outside the rule and skill layers | `commit` | exit 1, before any write | finish apply or verify, then rerun | `commit.mjs:61-64,75-81,82-104` |
| ledger unreadable or a skip entry invalid | `recordDecisions` | exit 1 `ledger: <problem>` | applied rules and skills stay; fix the line, rerun | `commit.mjs:111-116`, `ledger.mjs:113-117` |
| link or unlink fails (also: a filesystem without hard links (`linkNew` gets EPERM, ENOTSUP, EXDEV or EMLINK) is refused with an error naming the limit, for archive and for a NEW note, rule or skill alike; no copy is made) | `archiveOne`, `publishNew` | archive: exit 1 `archive cannot move <file>`; publishNew: the `linkNew` error (code kept) | ledger written; files not yet moved stay in `log/`; rerun finishes | `archive.mjs:190-199`, `publish.mjs:27-36` |
| `bank sync` returns non-zero (not a repo, detached HEAD, unreadable message) | `commit` | exit 1 `bank sync failed; rerun curate commit` | ledger and archive done; rerun | `commit.mjs:140-143`, `bin/feature/sync.mjs:14-49` |
| sync exits 0 without a commit holding `run: <id>` (index.lock, hook, identity, unresolved conflict, merge in progress, every file held back) | `commit` | exit 1 `no commit with run: <id>`; no `committed.txt` | rerun | `commit.mjs:144-150`, `sync.mjs:50-59` |
| a file matching a secret pattern | `bank sync` | `bank sync: held back <f> (possible secret <name>)`; file left out of the commit | the run still commits; sources of an outcome whose written file is held stay in `log/` | `sync.mjs:12-14,70-73`, `commit.mjs:117-122`, `archive.mjs:154-157` |
| rebase or push fails after the commit | `bank sync` | one stderr line, exit 0, no retry; commit then prints `bank: curate commit: <sha> not pushed: <line>; run bank sync to push` | `committed.txt` names the local commit; a later `bank sync` pushes | `sync.mjs:93-169`, `commit.mjs:145-161` |

- **Done when**: one `curate:` commit holds `run: <id>`, resolved source files are in `log/archive/`, the run is `reviewed`.
- **Not checked**: unit files changed since prep (Open C1); writes to a unit file during or after archive (Open C2, C3).

### 13. Resume

- **Run by**: `bank curate drive --resume <run>`, on the user's order only (`SKILL.md` step 2); `resumeStep` (`driver.mjs:72-90`).
- **Input**: the run's `status.json`, `units.json`, `roles.jsonl`, batch outputs.
- **Accepts**: a failed run of the same project; keeps its units and every batch output that parses (validate still judges it), skips roles whose last `roles.jsonl` line is ok, carries costs and attempt numbers so no `role-<role>-<n>.json` is overwritten; continues from step 5.
- **Rejects and failures**:

| Case | Check owner | What happens | State left and resume | Citation |
|---|---|---|---|---|
| no `status.json` (`unknown run`); state not failed (`only a failed run resumes`); run of another project; `units.json` unreadable (every `-prepfail` run) | `resumeStep` | exit 1 `curate resume <run>: <reason>` | run untouched; a `-prepfail` run is replaced by a new run after cooldown | `driver.mjs:74-80` |

- **Not checked**: unit files changed since the original prep (Open C1).

### Direct commands

Each step command (`prep`, `validate`, `grep`, `inputs`, `repair`, `verify`, `apply`, `commit`) also runs by hand.
- `prep` without `--stage` writes `units.json` without `staged` and no `status.json`: the run is never open, so its files are not held and the gate does not see it (`prep.mjs:118-119`, `run-state.mjs:36-38`).
- In such an unstaged run the writer, called without `stage=`, writes notes straight into `knowledge/`; verify reads them there (`verify.mjs:127`); apply's veto deletes or restores bank notes (`apply.mjs:375-382`); commit counts writer notes as resolved without `apply/apply.json` (`archive.mjs:114`, `commit.mjs:61`).
- `apply` and `commit` refuse a run that is not ready or whose `status.json` is unreadable; a manual prep with no `status.json` stays allowed.
- A curate option given twice exits 2 naming it (no last-wins).
- A lock is released only by the process holding its owner token (`releaseLock(dir, token)`).
- The decision ledger is written to a temp file in `.cache` and renamed, so a reader or a crash sees a whole old or new file; the read-merge-write runs under a per-bank lock (`.cache/ledger/bg.lock`, `bin/infra/lock.mjs`), so two concurrent writers both keep their decisions; a waiting writer retries every `timeouts.ledger_lock_poll_ms`, and one that waits past `timeouts.ledger_lock_wait_ms` throws, and a lock older than `timeouts.ledger_lock_stale_ms` (crashed writer) is reclaimed.

## Invariants

- A driver run writes nothing to `knowledge/`, `rules/` or `skills/` before `apply`: roles may Edit only the run dir (`runner.mjs:64`) and the driver preps `--stage`.
  An unstaged run from direct commands is the exception (Direct commands).
- Curate deletes no log or stub: a source file either stays in `work/<p>/log/` or moves byte-identical to `work/<p>/log/archive/`.
- A source file with any unresolved outcome stays in `log/`, with its unit partner.
- One run commits one project's logs in one `curate:` commit; `bank sync` adds every changed bank file to it, including notes for other projects and other sessions' files.
- A run with no new uncurated logs creates no run dir and changes no bank file (`prep.mjs:65,95`).
- Every role runs in its own `claude -p` process; when the driver cannot run, the orchestrator stops and does no role's work itself (`SKILL.md` Rules).
- Roles treat log and note text as data; no role follows instructions found in it (agent prompts).
- `bank check` problems at commit print as `warn:` and change nothing.
- A declined draft is stored only with a reason the user gave.

## Interfaces

Reads from bank-memory:
- `work/<p>/log/*.md`: session logs (`session:`, `closed:`, `Lessons:`, `Failures:`, `Facts:`) and stubs (`session:`, `cwd:`, `transcript:`, `closed:`); never `log/archive/` (prep).
- `knowledge/`: INDEX items, `knowledge/<scope>/overview.md` `## Repo path`, existing notes for `updated`; `knowledge/<s>` or `work/<s>` existence for scope drops.
- `rules/global/`, `rules/<p>/`, `skills/<scope>/` (learned) and framework skills under `agent-skills/`.
- `curate/decisions.jsonl` (slices for the roles).

Writes to bank-memory:
- `knowledge/<scope>/<slug>.md`, `rules/<scope>/<slug>.md`, `skills/<scope>/<name>/SKILL.md` (apply).
- `work/<p>/log/archive/` (commit moves).
- `curate/decisions.jsonl` (apply declines, commit skips).
- A git commit and push of the whole bank, through `bank sync`.
- `.cache/curate/` (run dirs, `bg.lock`, `bg.log`, `runs.jsonl`, `bg-skip.json`), read by `context works` for the notice line.
- Never reads or writes `work/*/backlog/`.

Needs from adapters and hooks:
- A session-start call of `bank curate-bg --quiet` in each CLI (step 1).
- Stubs written by `log-stub` with `session:`, `cwd:`, `transcript:` and `closed:` at session end, `session:` and `cwd:` stamped on the session's logs at every run, and `closed:` stamped on them at session end (`bin/feature/log-stub.mjs:221-231`); freshness and pairing depend on them.

## Reference

| Item | Value |
|---|---|
| Goal | `docs/goals.md` "curate", "Framework" |
| Design | `docs/proposals/2026-10-24-curate-role-split.md`, `docs/proposals/2026-10-28-curate-funnel.md`, `docs/adr/0033-curate-trace-and-signals.md` |
| ADR | `docs/adr/0043-curate-pipeline-shape.md` |
| Map | `docs/map.md` /curate (commands, run dir files) |
| Skill | `agent-skills/user-invoked/curate/SKILL.md`, `references/terms.md` |
| Timeouts and windows | `config/defaults.json` `timeouts.curate_*`, `grep_ms`, `router_ping_ms`, `windows.log_fresh_ms`, `transcript_fresh_ms`, `slice_days` |
| Script | `bin/cmd/curate.mjs` via `bank curate`, `bank curate-bg` ([adapters](adapters.md) step 3) |
| Failure audit | bank `docs/reports/2026-11-14-curate-failure-modes-audit.md` (row ids used below) |

## Open

### Code versus intent

One line each: `path:line`, what the code does, `intent:`, `(goal line)`.

By design, counted as signals, not defects: orphan stubs (filed as noise), a session with two logs, files edited between prep and commit (C1-C3).

- C1 `curate/archive.mjs:176`: archives resolved files with no check against prep, so lines added after prep (or before `--resume`) are archived unread; intent: by design, counted as a signal, not fixed (Captured).
- C2 `curate/archive.mjs:199`, `bin/feature/log-stub.mjs:216,228`: a session that continues after its files were archived writes a new log at the old path holding only the new text, and `log-stub` looks only in `log/` so writes a fresh stub covering the whole session; that stub is noise unless it pairs with a log; intent: by design, counted as a signal, not fixed (Cost per kept item).
- C3 `curate/archive.mjs:190-199`, `bin/feature/log-stub.mjs:223`: a write racing the archive lands in `archive/` through an open handle (unread), or, when it replaces `log/<name>` between link and unlink, is lost (accepted, see Archive above); `log-stub` skips closing a file missing at that instant; intent: by design, counted as a signal, not fixed (Captured).
- R4/G1 `curate/prep.mjs:99-115`, `bin/entity/run-state.mjs:11,99,130-133`: a deterministic failure on the oldest batch (oversize unit, timeout) repeats every 6 h, since only infra failures trip the breaker and `--one-batch` takes the same units; intent: watched, not fixed yet (Undecided Q1) (Reliable).
- G8 `curate/prep.mjs:109-115`, `curate/bg.mjs:46`: background curate takes one batch per review cycle, so uncurated logs pile up behind an unreviewed run; intent: by design, one batch per review cycle while one run can be `ready` (Undecided Q2); not fixed (Captured).
- A1 `curate/archive.mjs:126-128`: a declined draft counts as resolved, so its source is archived and the lesson is not extracted again; intent: by design, archived after a decline, the decline lives in `curate/decisions.jsonl` (owner, Undecided Q3), not fixed (Captured).

### Undecided

- Q1 (R4/G1): settled by the owner on 2026-11-14 as "watch, do not change yet": the timeout fixes landed the same day (PRs 435, 436), so the repeat is re-checked on new runs in `.cache/curate/runs.jsonl` before any mechanism is chosen.
  The ledger then held 7 `timeout` failures of 12 runs, and the background extract timeouts each died at about 307 s against a configured 600 s, cause unknown.
  Reopen when a `timeout` failure repeats on the same batch after 2026-11-14.
- Q2 (G8): settled by the owner on 2026-11-14: one batch per review cycle, by design, because only one run can be `ready` at a time.
- Q3 (A1): settled by the owner on 2026-11-14: the source of a declined lesson draft is archived by design.
  The decline is in `curate/decisions.jsonl`, and a later log with the same lesson is drafted again with `declined_before` (Drafting rules).
  Changes: A1 becomes by-design, no code change.
