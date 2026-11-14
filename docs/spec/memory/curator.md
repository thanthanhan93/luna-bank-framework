# Memory: curator

## Purpose

Curate serves the goal in `docs/goals.md` section "curate": it turns session logs into knowledge notes, rules and skills in the bank.

## Terms

- **Run**: one pass over one project's logs; id `<yyyymmdd-hhmmss>-<project>` (UTC), suffix `-<n>` from 2 when the dir exists (`bin/entity/run.mjs:18-24`); files in `.cache/curate/<run>/` (the run dir, file list in `docs/map.md` /curate).
- **Unit**: a log plus the first unpaired stub with the same `session:`, or a lone (orphan) stub; a second log of one session gets no stub (`bin/feature/curate/sections.mjs:104-113`).
  An orphan stub is a signal that its log is missing.
  A session with two logs is a signal of possible lost information; no mechanism acts on it.
- **Noise**: a stub marked noise (one turn, no tools, no bank writes, no signals; `bin/entity/stub.mjs:73-79`), or a unit whose extract sections hold no line other than headings and `- none`.
- **Fresh**: a log or stub modified in the last 45 min (`windows.log_fresh_ms`) and not closed.
  **Live transcript**: a stub not closed whose transcript (or, without one, the stub itself) was modified in the last hour (`windows.transcript_fresh_ms`).
  **Closed**: frontmatter `closed: <timestamp>`; a stub with it is always closed; a log is closed while its mtime is at most `closed + 5s` (`bin/entity/log-list.mjs:22-34`).
- **Settled log**: a readable non-stub log that is not fresh and not held by an open run (`log-list.mjs:37-46`).
- **Staged run**: a run prepped with `--stage`; the driver always passes it (`bin/feature/curate/driver.mjs:59`).
  Its notes are written under `<run>/stage/knowledge/` and reach `knowledge/` only through `apply`.
- **Claim**: one candidate the extractor emits; id `<log>:<line>:<k>`, k = order among claims on one line.
- **Drop**: a claim removed at validate: `not-durable` (`keep: false`) or `unknown-project:<s>`.
- **Outcome**: a writer manifest entry or a drafter draft; it is **resolved** when applied, declined or skipped, **unresolved** when dropped, refused, vetoed or undecided.

### Run states and windows

Owner: `bin/entity/run-state.mjs`, `bin/infra/lock.mjs`.

- **States** in `status.json`: `running`, `ready`, `failed`; `reviewed` when `committed.txt` exists (`run-state.mjs:36-43`).
  A `running` status not updated for 3 h reads as `failed`.
  A `ready` run stays ready at any age.
  Prune (at a passing gate) deletes failed and reviewed runs older than 30 days; run dirs without `status.json` stay (`run-state.mjs:106-112`).
- **Open run**: a running or ready run; its unit and noise files are **held** (`run-state.mjs:45-57`).
- **Failure class** (`run-state.mjs:18-23`): `infra` for an error matching `/^preflight:|unrecognized_model|selected model|authenticate|invalid api key|error_max_budget|empty or malformed|ECONNREFUSED|fetch failed/i`; `timeout` for exactly `timeout`; else `content`.
- **Run ledger** `.cache/curate/runs.jsonl`: one line per run end `{run, project, state, step?, class?, costUsd, durationMs, manual?, at}`; a write failure is ignored (`driver.mjs:232-235`).
- **Cooldown**: the project's newest non-manual failed run is younger than 6 h (`run-state.mjs:94-103`).
- **Breaker**: the 2 newest ledger lines of any project, manual included, are both failed with class `infra` (`run-state.mjs:128-133`).
- **Lock** `.cache/curate/bg.lock`: one global lock; a lock older than 3 h is taken over (`lock.mjs:9-21`).

### Roles

| Role | Input | Decides | Writes |
|---|---|---|---|
| Extractor (haiku, one per batch, at most 4 at once) | `batch-<k>.prompt.md`; agent `curate-extractor` | label (`fact`, `lesson`), scope, `keep` per point | `batch-<k>.json` |
| Writer (sonnet, one per run) | `claims-fact-grepped.json`, `index.txt`, `decisions-note.txt`; agent `curate-writer` | grouping, worth, note content, `new`, `updated`, `skip` + reason | notes under `stage=` (else `knowledge/`), `writer/manifest.json` |
| Drafter (sonnet, one per run) | `claims-lesson.json`, `index.txt`, `rules.json`, `skills.txt`, `decisions-rule.txt`, `decisions-skill.txt`; agent `curate-drafter` | grouping, destination (rule, skill, skip), worth, evidence, body, skill `description`, `decline_hint` | `<run>/rules/<scope>/<slug>.md`, `<run>/skills/<scope>/<name>/SKILL.md`, `drafts.json` |
| Script (`bank curate`, driver) | run dir files | sequence, retries, format and id checks, archive proof, commit body | `knowledge/`, `rules/`, `skills/` (via `apply`), `log/archive/`, `curate/decisions.jsonl` |
| Orchestrator (`agent-skills/user-invoked/curate/SKILL.md`) | `drive`, `status`, `apply --show` output | report, y/n/e per draft, the user's decline reasons | staged draft files on the user's `e`; nothing else |

Agent prompts: `agent-skills/user-invoked/curate/agents/curate-{extractor,writer,drafter}.md`.
The task prompt carries run data lines plus the role's protocol and glossary slice from `bank context agent <role>` (`bin/feature/curate/role-prompt.mjs:6-20`).

**Role call** (`runRole`, `bin/feature/curate/runner.mjs:109-162`): one `claude -p --bare` process on 9router; Bash disallowed; Read limited to the bank (plus the batch's stub transcripts for the extractor and framework skills for the drafter); Edit and Write limited to the run dir (`runner.mjs:57-66`); budget $5 and a timeout per role (`config/defaults.json` `curate_extractor_ms` 600 s, `curate_writer_ms` and `curate_drafter_ms` 900 s).

| Case | Check owner | What happens | State left and resume | Citation |
|---|---|---|---|---|
| spawn error; timeout (process group SIGKILLed, no `costUsd`); non-zero exit; exit 0 with `is_error` or an `error*` subtype | runner | call fails with `timeout`, the subtype, result text or stderr tail | caller decides | `runner.mjs:91-96,118-135` |
| output file missing, older than the call start (`stale`), or not JSON | runner | call fails as an output error `output <path>: <why>; result: <text>` | caller retries once | `runner.mjs:136-157` |
| output JSON inside one code fence or followed by prose | runner | rewritten to the bare value, call ok; two fences or a second `[`/`{` value stay an output error | caller retries once | `runner.mjs:146-149`, `repair.mjs:22-35` |

### Label rules

Owner: the extractor prompt; validate checks only the schema (step 6).
- Labels are `fact` and `lesson`; an ephemeral stub `signals:` point gets `keep: false`; there is no todo label.
- Candidate sources: every line under `Facts:`, `Lessons:` and `Failures:`, every stub `signals:` line, every user correction, pushback or interrupt-redirect quote.
- A `signals:` error stating a stable tool rule is a fact; a circumstantial one is `keep: false`.
- Scope: `<project>`, another project, or `global` (`protocol/glossary.md` Scope).
- The extractor never judges `in-repo`.

### Drafting rules

Owner: the drafter prompt; verify checks the formats (step 10).
- Each lesson group gets one destination: a rule, a learned skill, or a skip (`no-evidence`, `not-rule`, `user-ordered`, `covered`, each with a non-empty `reason`).
- Evidence: `quote` is `user <date> "<text>"` (from the claim's `quote` or the log line's user tag), `commit <sha>`, or `<path>:<line>` outside a session log, including the file:line or user quote a `Failures:` line cites (no `(source: ...)` needed); a `work/<p>/log/<f>:<n>` citation counts only when that line carries `(source: ...)`; the claim's own log line never counts.
- A lesson a rule, protocol heading or skill already holds skips `covered`, reason `covered by <path>`.
- A `(bank: <target>)` log line whose target exists skips `user-ordered`, no staged file.
- Every draft, skips included, carries a non-empty `decline_hint`, shown to the user and never stored as a reason.
- A lesson matching a declined ledger entry (root cause, or same edit to same target) in `decisions-rule.txt` or `decisions-skill.txt` (last 90 days) is still drafted, with `declined_before: {summary, src, run, date}`.
- Skills: the drafter edits a `bank:<scope>` skill whose `description` owns the moment, never a `framework` skill; a framework skill that holds the lesson gives `skip: covered` with the learned-skill path as target; otherwise a new learned skill.
- A rule edit or skill edit stages the full new body; a skill body has no frontmatter.
- Rule budget is not enforced here; `bank check` reports it.

## Steps

Every step uses one shape: **Run by**, **Input**, **Accepts**, **Rejects and failures** (case | check owner | what happens | state left and resume | citation), **Not checked**.
Citations are against `main` at the time of writing; `curate/` stands for `bin/feature/curate/`.
A driver step failure always writes `status.json` failed with `step`, `error` (first 300 chars), `class`, `costUsd` when a role was called, and one ledger line (`driver.mjs:236`, `run-state.mjs:25-29`); the rows below say "run fails at `<step>`" for that, and "resume" means `bank curate drive --resume <run>` (step 13).

### 1. Background start

- **Run by**: `bank curate-bg --quiet` at session start (Claude Code `SessionStart` in `hooks/hooks.json`, pi `session_start` in `adapters/pi/bank.ts`, opencode once per main session in `adapters/opencode/bank.js`), or by hand with `[--project p]` (`curate/bg.mjs:100-140`).
  No session-end trigger exists.
- **Input**: PATH, `NINEROUTER_KEY`, `NINEROUTER_URL`, run states, `runs.jsonl`, `work/*/log/`.
- **Accepts**: the gate passes every check in this order (`gate()`, `bg.mjs:39-55`): `claude` on PATH; key and URL set; no running run of any project; no breaker; no ready run of any project; a project qualifies; the router answers any HTTP response within 2 s; the lock is free.
  A project qualifies with at least 5 settled logs (`CURATE_AT`) and no cooldown; the one whose oldest settled log is oldest wins, ties by name; `--project` is the only candidate (`bg.mjs:24-36`).
  Then the lock is held, old runs are pruned, a passing gate deletes `bg-skip.json`, and a detached child runs the driver (step 3) with stderr to `.cache/curate/bg.log` (`bg.mjs:124-133`).
  The child chains: after a run that ends `ready` it gates again and runs the next pick; it stops when the gate refuses, a run fails or ends without a new ready run, or `--project` was given (`bg.mjs:63-72`).
  In practice the chain stops after the first `ready` run.
- **Rejects and failures**:

| Case | Check owner | What happens | State left and resume | Citation |
|---|---|---|---|---|
| no bank dir; called inside a background child | `curateBg` | exit 0, nothing | none | `bg.mjs:102,113` |
| `--project` without value | `curateBg` | exit 2 | none | `bg.mjs:103` |
| refusal `no-claude`, `no-key`, `no-router`, `breaker` | `gate()` | writes `bg-skip.json` `{project, reason, at}`; a write error is ignored and the earlier file stays; `--quiet` exit 0, else exit 1 with the reason | `context works` shows `bg curate skipped: <reason>` for 24 h when no ready or failed notice applies; breaker clears when a run ends other than infra-failed | `bg.mjs:15,57-60,117-123`, `bin/feature/context.mjs:64,69-80` |
| refusal `running`, `cooldown`, `below-threshold`, `locked` | `gate()` | no skip file written; an earlier `bg-skip.json` stays and keeps showing; `--quiet` exit 0, else exit 1 | next session start gates again | `bg.mjs:117-122` |
| refusal `unreviewed` (with count) | `gate()` | deletes `bg-skip.json`; `--quiet` exit 0, else exit 1 | background curate of every project pauses until the ready run is committed | `bg.mjs:45-46,119` |
| refusal inside the chain | `runChain` | as above for the reason, but `bg-skip.json` is never deleted; exit 0 | as above | `bg.mjs:68-69` |
| child spawn error | `curateBg` | lock released; `--quiet` exit 0, else exit 1 | none | `bg.mjs:130-137` |
| child without the current lock token | `curateBg --bg-run` | exit 0, no run | none | `bg.mjs:109` |

- **Not checked**: the router ping proves reachability only; model and key are checked by preflight (step 3).

### 2. Manual start and status

- **Run by**: the orchestrator: `bank curate drive [--project p|--all] [--skip-session <id>] [--resume <run>]`, `bank curate status <run> [--wait] [--why]`, `bank curate ready`, `bank curate runs [n]` (`curate/drive.mjs`).
- **Input**: flags, run states, the lock.
- **Accepts**: `drive` prints `run <id> ready` (exit 0) when a ready run exists (of the project; of any project when `--project` is absent), `run <id> running` for the project's running run, else probes the lock and starts a detached `curate --drive-run` child (output to `bg.log`) and prints `run <id> started` once a new open run appears within the start window (preflight worst case + 30 s) (`drive.mjs:79-123`).
  The child runs the driver in foreground mode with `manual: true`; `--all` runs every project with uncurated logs and no open run, one after another (`drive.mjs:147-161`).
  `status` exits 0 ready or reviewed, 1 failed (prints `step`, `error`; with `--why` the `roles.jsonl` lines and raw output paths), 2 running, 3 unknown; `--wait` polls up to 540 s (`drive.mjs:185-207`).
- **Rejects and failures**:

| Case | Check owner | What happens | State left and resume | Citation |
|---|---|---|---|---|
| `--skip-session` without value or under 8 chars | `skipSessionError` | exit 2 `bank: curate drive: --skip-session needs a session id (full or a prefix of >= 8 chars)`, checked before the lock probe and the spawn; no child spawned | none | `prep.mjs:17-18`, `drive.mjs:84-85` |
| `--resume` without a valid id or with `--all`; no project | `drive` | exit 2 | none | `drive.mjs:90-95` |
| lock held, before spawn or after the child exited | `drive` | exit 1, stdout `locked`; with `--all` and open runs, lists them, exit 0 | none | `drive.mjs:106-111,126-130` |
| child spawn throws or emits `error` | `drive` | exit 1 | none | `drive.mjs:116,124` |
| child exits 0 without a new run | `drive` | `nothing to curate`, exit 0 | none | `drive.mjs:125` |
| no run within the window, child alive | `drive` | SIGTERM, then SIGKILL of its process group; lock freed only when held by the child's pid; exit 1 `no run created within <ms> ms; driver stopped`; when the pid is unknown (`driver pid unknown, not stopped`) or the child outlives SIGKILL (`driver pid <pid> still running after SIGKILL`), nothing is stopped or freed and the lock is kept | a `-prepfail` dir may exist; a kept lock blocks curate until released or 3 h old | `drive.mjs:131-137`, `bin/infra/lock.mjs:13,28` |
| child exits non-zero before a run exists | `drive` | with `--resume` and the resumed run's status written at or after drive's start: prints that run's status (`run <id> failed`, `step <step>`, `error <error>`), exit 1; else exit 1 `driver exited <n> before creating a run; see <bg.log>` | reason in the `-prepfail` dir | `drive.mjs:139-143,198-204` |
| `status` of an unknown run or bad id | `status` | exit 3 | none | `drive.mjs:188-191` |

- **Not checked**: `drive` skips the gate's breaker, cooldown, `CURATE_AT` and other projects' ready runs.

### 3. Driver and preflight

- **Run by**: `runDriver()` (`curate/driver.mjs:210-276`) from the background child (lock held) or `--drive-run` (takes the lock).
- **Input**: project, mode, `--skip-session`, `--resume`.
- **Accepts**: preflight passes, then prep (step 4) or resume (step 13), then steps 5 to 10; a run with only noise runs validate and verify only (`driver.mjs:199-207,261-263`).
  Preflight: one streamed call with `max_tokens: 16` per distinct role model alias, each within 30 s (`curate_preflight_ms`); skipped when URL or key is unset (`curate/preflight.mjs:14-36`).
  Success writes `status.json` `ready` with `counts {drafts, updates, newNotes}`, `costUsd`, `roleCosts`, and a ledger line (`driver.mjs:265-270`).
  Each step writes `status.json` `running` with `step` (plus `role`, `attempt` during a role call); each role call appends one `roles.jsonl` line (`driver.mjs:237,242-254`).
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
  - Kept: a unit whose log is readable, not fresh, and not of a session with a live transcript; an orphan stub that is readable, not fresh, not live and not noise (`prep.mjs:68-77`).
    Every log of a session whose stub has a live transcript is left out of the run, including a log with no stub (`prep.mjs:58,68-74`).
  - Noise: noise stubs and kept units with no curatable line; listed in `units.json` `noise`, sent to no role, archived at commit (`prep.mjs:78-91`).
  - Unit text holds only log `Lessons:`, `Failures:`, `Facts:` and stub `signals:` lines (an orphan stub yields its `signals:` lines only; a stub paired with the first log of its session adds its `signals:` to that unit only), each prefixed with its file line number (`sections.mjs:115-129`).
  - Units sort by file name; `--latest N` keeps the newest N; batches pack in that order up to `--budget` characters (default 40000) and optionally `--batch` units; a unit over the budget is a batch alone; `--one-batch` keeps the first batch and prints `left for a later run: <m> units` (`prep.mjs:92-115`).
  - Writes `units.json` `{project, run, batch, budget, batches, units, noise, started, startCommit, staged?}`, `batch-<k>.prompt.md`, and with `--stage` `status.json` `running` (`prep.mjs:116-120`).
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

- **Not checked**: content added to a unit file after prep (Open C1); `##` headings and `Word:` lines inside a section (Open R2, R3); unit size (Open R4).

### 5. Extract

- **Run by**: driver `extractStep`; one role call per batch, at most 4 at once (`driver.mjs:17,94-113`).
- **Input**: prompt lines `bank=`, `repo=`, `project=`, `out=` (`batch-<k>.json`), `units=` (`batch-<k>.prompt.md`), plus the extractor slice.
- **Accepts**: every batch call ends ok with a parsable `batch-<k>.json`; content per Label rules.
  The extractor may Read each unit's stub transcript; a missing or unreadable stub gives no transcript for that unit, and the other units of the batch keep theirs (`runner.mjs:42-55`).
- **Rejects and failures**:

| Case | Check owner | What happens | State left and resume | Citation |
|---|---|---|---|---|
| `bank context agent extractor` exits non-zero or prints nothing | driver | run fails at `extract` `context agent extractor failed` | resume | `driver.mjs:96-97,241` |
| output error | runner | that batch re-runs once with the error appended; a second failure fails the run at `extract` | resume reruns only batches without a parsable output | `driver.mjs:104-111` |
| other call failure (timeout, crash, budget, auth) | runner | no retry; run fails at `extract` | resume | `driver.mjs:111` |

- **Not checked**: that every line got a candidate (Open E2).

### 6. Validate

- **Run by**: `bank curate validate --run <id>` (`curate/validate.mjs:10-70`, `curate/schema.mjs:19-62`), from the driver after extract (`driver.mjs:116-133`).
- **Input**: `batch-<k>.json`, the unit files in `work/<p>/log/`.
- **Accepts**: per batch a JSON object keyed by exactly its unit log names, each value an array of `{line, section, claim, label, scope, keep, quote?}`; `log` is the unit's log or its stub (line checked against that file).
  `keep: false` on a stub `signals:` line becomes drop `not-durable`; a scope naming another project with neither `knowledge/<s>` nor `work/<s>` becomes drop `unknown-project:<s>`.
  Writes `claims-fact.json`, `claims-lesson.json` (with `quote`), `drops.json`; prints `validated <n> batches: ...`; exit 0.
- **Rejects and failures** (each error prints `batch-<k>: <log>: <problem>`, last line `failed: <k,...>`, exit 1, no claims file written):

| Case | Check owner | What happens | State left and resume | Citation |
|---|---|---|---|---|
| batch file missing or not JSON; not an object; a key not a unit of the batch; a unit without key or with a non-array value | `validate`, `validateBatch` | batch fails | driver retry below | `validate.mjs:29-33`, `schema.mjs:21-26` |
| candidate: not an object; `label` not `fact|lesson`; empty `section` or `claim`; `keep` not boolean; `quote` not a string; a `target` or `match` key; scope not `<project>`, `global` or a project-name shape | `validateBatch` | batch fails | driver retry below | `schema.mjs:29-33,41-42,51` |
| candidate: `keep: false` off a stub `signals:` line; `log` neither the unit's log nor its stub; `line` not an integer in 1..file line count (a file removed since prep reads as one line) | `validateBatch` | batch fails | driver retry below | `schema.mjs:37-40`, `bin/infra/fs.mjs:25` |
| driver: failed batches not yet retried | driver | each re-runs once with its error lines; validate again | none | `driver.mjs:120-131` |
| driver: second failure, a retried batch failing again, a failed retry call, or exit 1 without `failed:` | driver | run fails at `validate` (`extract` for a failed retry call) | resume | `driver.mjs:121-132` |

- **Not checked**: whether an unknown project is a typo (Open E4).

### 7. Grep

- **Run by**: `bank curate grep --run <id>` (`curate/repo-grep.mjs:230-295`), from the driver (`driver.mjs:137`).
- **Input**: `claims-fact.json`; per claim its scope's repo: a path under `## Repo path` (or a `Repo:` line) in `knowledge/<scope>/overview.md`, else, for a run-project claim from a stub, the stub's `cwd:` without `.worktrees/<branch>`; the git root of that path, else the path (`repo-grep.mjs:39-100`).
  The `cwd:` fallback is today's behaviour and is the X4 defect (Open X4).
- **Accepts**: per claim `rg --fixed-strings` per keyword and `git log --grep`, each within 10 s (`grep_ms`); attaches `grep {hits (top 5), count (matches of the rarest keyword found), generic (count >= 50)}`; a claim citing `file:line`, or with no keyword, gets empty `grep`; writes `claims-fact-grepped.json`, exit 0 (`repo-grep.mjs:149-227,249-293`).
- **Rejects and failures**:

| Case | Check owner | What happens | State left and resume | Citation |
|---|---|---|---|---|
| `claims-fact.json` missing | `repoGrep` | exit 1; run fails at `grep` | resume | `repo-grep.mjs:232-234` |
| `global` claim (never grepped, by design); `rg` not installed | `repoGrep` | claim gets `ungrepped: true`, grep skipped; no repo evidence reaches the writer | none | `repo-grep.mjs:240-246,274-279` |
| project claim with no repo (no `## Repo path`, no run-project stub `cwd:`) | `repoGrep` | claim gets `ungrepped: true`, grep skipped, nothing reported to the user; a fact the repo docs already hold can still be written as a note in `knowledge/<scope>/`; it should be reported (Open X4) | none | `repo-grep.mjs:240-246` |
| one `rg` or `git log` call fails or times out | `runRipgrep` | counted as zero hits; claim not flagged | none | `repo-grep.mjs:175,197,216` |
| step over 300 s (`curate_cli_ms`) | driver | run fails at `grep` `timeout` | resume | `driver.mjs:221-224` |

- **Not checked**: keywords starting with `-` (Open X1); size of a non-git fallback tree (Open X2); a project overview without `## Repo path` (Open X4).

### 8. Inputs

- **Run by**: `bank curate inputs --run <id>` (`curate/inputs.mjs:19-49`), from the driver after grep.
- **Input**: `curate/decisions.jsonl`, rules of `global` and the project, `claims-fact.json`, INDEX items, skill dirs.
- **Accepts**: writes `rules.json` (`[{path, summary}]`), `index.txt` (INDEX rows for global, the project and every fact-claim scope), `decisions-rule.txt`, `decisions-note.txt`, `decisions-skill.txt` (ledger slice per layer, last 90 days), `skills.txt` (`<name> | <owner> | <path> | <first description line>`; owners `bank:<scope>` and `framework`, `system` excluded).
- **Rejects and failures**:

| Case | Check owner | What happens | State left and resume | Citation |
|---|---|---|---|---|
| a ledger line not JSON or invalid | `readLedger` | exit 1 `curate/decisions.jsonl:<n>: <problem>`; run fails at `inputs` | every project fails here until the line is fixed by hand; resume | `inputs.mjs:20`, `bin/entity/ledger.mjs:96-104` |

- **Not checked**: none.

### 9. Write and draft

- **Run by**: driver `writeDraftStep`; writer and drafter in parallel, one call each (`driver.mjs:136-153`).
- **Input**: writer lines `facts=`, `index=`, `decisions=` (note slice), `out=` (`writer/manifest.json`), `stage=` (`<run>/stage`); drafter lines `lessons=`, `index=`, `rules=`, `skills=`, `decisions=`, `decisions_skill=`, `out=` (`drafts.json`); both plus `bank=`, `repo=`, `project=` and the role slice.
- **Accepts**:
  - Writer: each claim id in exactly one manifest entry `{target, status: new|updated|skip, claims, summary, reason?, ungrepped?, note?, skipped_before?}`; skip reasons `in-repo|dup-note|thin|pointer|unstable|procedure|user-ordered`; with `stage=` it writes `<stage>/knowledge/<target>.md` (`updated` starts from a copy of the bank note) and nothing under `bank=`.
    The prompt asks an `updated` note to change only the lines that change; code does not check it.
    A claim with no resolvable repo (`ungrepped`, `global` included) never qualifies for the `in-repo` skip (`agent-skills/user-invoked/curate/agents/curate-writer.md:30`).
  - Drafter: `drafts.json` entries `{target, from?, claims, summary, quote, decline_hint, declined_before?}` plus `description` for a skill, or `{target, claims, skip, reason, decline_hint}`; staged files per Drafting rules.
  - A role whose last `roles.jsonl` line is ok in a resumed run is not called (`driver.mjs:146`).
- **Rejects and failures**:

| Case | Check owner | What happens | State left and resume | Citation |
|---|---|---|---|---|
| grep or inputs exits non-zero | driver | run fails at that step | resume | `driver.mjs:137` |
| writer or drafter slice empty or non-zero | driver | run fails at `write` or `draft` | resume | `driver.mjs:139-141` |
| role output error | runner | kept for that role's one retry in step 10 | none | `driver.mjs:150` |
| other role failure (timeout, crash, budget) | runner | no retry; run fails at `write` or `draft` | resume reruns only the failed role | `driver.mjs:149` |

- **Not checked**: worth, grouping, destination and evidence choice are the prompts' (Label rules, Drafting rules).

### 10. Repair and verify

- **Run by**: driver `verifyStep`: `bank curate repair --run <id>`, then `bank curate verify --run <id> --json` (`driver.mjs:155-197`).
- **Input**: manifest, staged notes, `drafts.json`, staged drafts, `claims-fact-grepped.json` (else `claims-fact.json`), `claims-lesson.json`, `started`.
- **Accepts**:
  - Repair (always exit 0, one `repaired:` line per fix): deletes staged notes no manifest entry names or whose entry is a skip; adds `created: <today>` to a written staged note without one; does nothing when the manifest is absent or not an array (`curate/repair.mjs:37-74`).
  - Verify with no error: writes `summary.txt` (manifest summary lines plus warnings), prints `verified <n> reports`, exit 0; `--json` last line `{writer: [], drafter: [], warnings}` (`verify.mjs:331-346`); runs no git command.
  - Warnings, written to `summary.txt`, not failures: a summary over 80 chars; a false receipt (`new|updated` note missing or older than `started`; a skip entry's note changed during the run); a draft without its staged file; a skill edit keeping fewer than half of the existing non-empty lines (`warn: skill edit <target> removes <n> of <m> lines`).
- **Rejects and failures** (verify prints each error, `verify failed`, exit 1; errors are kept per role):

| Case | Check owner | What happens | State left and resume | Citation |
|---|---|---|---|---|
| `units.json` without `started` | `verify` | exit 1 `run predates verify; rerun curate prep`, no role errors | driver row "no JSON result" | `verify.mjs:74-77` |
| writer: entry fails the schema (target `<scope>/<slug>`, status, summary, non-empty claims, skip reason, `ungrepped` boolean, `skipped_before {date, reason}`); manifest not an array; invented, duplicate or missing claim id; `new|updated` target scope not `global`, not the project and not the scope of a claim in that entry's own `claims` | `verify`, `validateReport` | writer error | driver retry | `verify.mjs:95-124`, `schema.mjs:65-91` |
| writer: written note without frontmatter, `source`, `created` or `summary`; `source` starting `work/`; unreadable | `verify` | writer error | driver retry | `verify.mjs:145-168` |
| drafter: `drafts.json` missing while lessons exist, not JSON or not an array; an entry without string `target`; duplicate target; bad claims list; claim not in `claims-lesson.json`, in two drafts, or lesson in no draft; `decline_hint` missing; skip reason not allowed or without `reason` | `verify` | drafter error | driver retry | `verify.mjs:181-218,230-235,322-326` |
| drafter: target not `rules/...` or `skills/<global|project>/<name>/SKILL.md`; non-skip rule draft whose target scope is not `global`, not the project and not the scope of a claim in that draft's own `claims` | `verify`, `layerOf` | drafter error | driver retry | `verify.mjs:219-229`, `curate/target.mjs:13-23` |
| drafter: `quote` missing or not evidence per Drafting rules (incl. a `work/` path outside the bank, out of range or unreadable) | `verify` | drafter error | driver retry | `verify.mjs:240-290` |
| drafter, rule: summary missing; frontmatter after apply's fill fails `ruleProblems` (problems the existing rule already had excepted); bad `from` | `verify`, `fromProblem` | drafter error | driver retry | `verify.mjs:291-306` |
| drafter, skill: `description` missing, multi-line, over 250 chars, or apostrophe with `"` or `\`; summary missing; `from` present; staged body has frontmatter | `verify` | drafter error | driver retry | `verify.mjs:49-70` |
| drafter: `declined_before` not four strings `{summary, src, run, date}` | `verify` | drafter error | driver retry | `verify.mjs:312-319` |
| driver: repair exits non-zero | driver | run fails at `verify` `repair failed: ...` | resume | `driver.mjs:161-162` |
| driver: verify exits non-zero with no JSON result | driver | run fails at `verify`, no role retry | resume | `driver.mjs:163-165` |
| driver: errors for a role, or its output error from step 9 | driver | `kind: verify` line in `roles.jsonl`; each such role re-runs once with its errors; repair and verify again | none | `driver.mjs:176-191` |
| driver: a retry call fails other than by output | driver | run fails at `write` or `draft` | resume | `driver.mjs:188` |
| driver: errors left after the second verify | driver | run fails at `verify` with the first 3 errors | resume | `driver.mjs:193-196` |

- **Not checked**: that a `user` quote or `commit` sha exists (Open W3); a skill target's scope against its claims (Open V3).

### 11. Review and apply

- **Run by**: the orchestrator with the user: `bank curate apply --run <id> --show`, then `bank curate apply --run <id> --yes <numbers|none> [--decline-reasons '{"<n>": "<reason>"}'] [--veto-notes <targets>]` (`curate/apply.mjs:243,449-458`).
  Each `apply` and `commit` first records journaled targets whose bank bytes match as applied and deletes the journal (`curate/index.mjs:64`, `apply.mjs:67-77`).
- **Input**: `drafts.json`, staged drafts and notes, manifest, `shown.json`, `apply.json`, bank files, `startCommit`.
- **Accepts**:
  - `--show`: drops each non-skip draft whose bank target differs from `startCommit` and is not this run's own applied bytes (`dropped <target>: target-changed`, `dropped.json`); prints `DRAFTS <n>`, the `MANIFEST` block, `SKIPPED <n>` with `decline-hint:` lines, then numbered drafts (`NEW|EDIT|move`, diff, `from:`, `description:`, `quote:`, `src:`, `declined-before:`, `decline-hint:`); saves the numbered targets in `shown.json` (`apply.mjs:88-115,171-241`).
    `DRAFTS 0` is the only evidence of no drafts.
  - `--yes`, `--veto-notes`: all checks below run before any bank write; then approved drafts are written with frontmatter (rule `source`, `created`, `summary`; skill `name`, `description`, `source`, `created`; an existing target keeps `created` and appends the quote to `source`) (`apply.mjs:431-447`, `target.mjs:5-11`); a NEW target is never overwritten; a target whose bank bytes equal this run's applied sha256 is not written again (`apply.mjs:347,385-396`).
  - A move removes its `from` only when its bytes equal those at `startCommit`; else `from` stays and `from-kept <from>: changed` (or `conflict`, with the path of a kept copy) prints (`apply.mjs:33-46`).
  - Vetoes: a staged run discards the staged note; an unstaged run deletes a `new` note and restores an `updated` one from `startCommit` (`apply.mjs:375-382`).
  - Declines go to `curate/decisions.jsonl` with the user's reason (`layer: skill` for skills) (`apply.mjs:398-414`).
  - Staged runs promote each `new|updated`, not vetoed, note to `knowledge/`; an identical bank file counts as promoted (`apply.mjs:117-169`).
  - `apply.json` `{applied, declined, vetoed, refused?, fromKept?}` merges across calls: `vetoed` is a union; `applied` and `declined` are keyed by target, the later decision wins (`apply.mjs:50-65`).
  - All drafts declined, or `DRAFTS 0`: `--yes none` writes `apply.json`.
- **Rejects and failures**:

| Case | Check owner | What happens | State left and resume | Citation |
|---|---|---|---|---|
| no `--run` of an existing run | dispatcher | exit 2 | none | `index.mjs:58-62` |
| none of `--show`, `--yes`, `--veto-notes` | `apply` | exit 2 with usage | none | `apply.mjs:449-458` |
| `apply-pending.json` not `{entries: [...]}` | `recoverApply` | exit 1 `invalid apply journal` | journal stays; fix by hand | `apply.mjs:72` |
| non-skip target outside the rule and skill layers; veto target not a `new|updated` manifest entry; unstaged run: vetoed `updated` note changed in git after `startCommit` (`veto refused`) | `applyChosen` | exit 1 | none | `apply.mjs:267-274,304-319` |
| `--decline-reasons` not a JSON object; `--veto-notes` empty; `--yes` token not an integer in 0..n | `applyChosen`, `parseYes` | exit 2 | none | `apply.mjs:245-257,278-300,325-329` |
| non-skip list differs from `shown.json` | `applyChosen` | exit 1 `drafts changed since --show; rerun --show` | none | `apply.mjs:331-335` |
| approved `from` absolute, outside the bank, outside `rules/` or `skills/`, equal or same file as the target, or not an existing file | `fromProblem` | exit 1 | none | `apply.mjs:349-353`, `verify.mjs:20-39` |
| approved draft without its staged file; declined draft without a user reason (`declined without a reason`) | `applyChosen` | exit 1 | none | `apply.mjs:354-371` |
| NEW target created by another writer after the check | `publishNew` | exit 1 `target created by another writer after the check; rerun --show` | landed targets recorded as applied; rerun `--show`, `--yes` | `apply.mjs:388-396` |
| staged note: target exists (`new`), changed since `startCommit` (`updated`), staged file missing, or write fails | `promoteNotes` | `refused <t>: <reason>; units re-staged by a later run`; staged file and manifest entry removed; `refused.json` | sources stay in `log/` | `apply.mjs:133-166` |

- **Not checked**: the run state (Open AP1); with no `shown.json` (no prior `--show`) `--yes` numbers map to the current list (`apply.mjs:332`).

#### Approval

- The orchestrator asks y/n/e per draft in batches of at most 10; `e` edits the staged file and re-shows the draft.
- A decline needs the user's own reason; the `decline_hint` is never stored as the reason.
- Notes are shown in the Report block and never asked; the user vetoes with `--veto-notes` only on request.
- An approved global skill takes effect next session through `bank skills-sync`; a project skill through the session-start index.
- A lesson changing `protocol/protocol.md` gets no prompt: the user opens a framework PR.

### 12. Commit

- **Run by**: `bank curate commit --run <id>` (`curate/commit.mjs:55-154`).
- **Input**: `apply.json`, `drafts.json`, manifest, `dropped.json`, `refused.json`, `units.json`, `summary.txt`.
- **Accepts**:
  - Records drafter and writer skips in `curate/decisions.jsonl`; a rerun adds no duplicate (`commit.mjs:105-116`).
  - Archive proof (`curate/archive.mjs:67-179`): a source file moves to `log/archive/` only when every outcome sourced by its claims is resolved; an unresolved outcome keeps its source files (all run files when its source is unknown); a unit's log and stub move together; noise files are archived.
  - Each archived file keeps its bytes; a name already in `archive/` gets a `-1`, `-2` suffix; a rerun finishes an interrupted move (`archive.mjs:183-220`).
  - Runs `bank check` and prints each problem as `warn:`; it never halts (`commit.mjs:119-122`).
  - Writes `body.txt` from run files: head `curate: <project>: <n> knowledge, <n> rules, [<n> skills, ]<n> logs`, manifest summary lines, `applied:`/`declined`/`vetoed` lines, one `- <log> -> <outcomes>` line per unit and `- <noise> -> noise`, and `run: <id>` (`commit.mjs:123-139`, `curate/reports.mjs:37-53`).
  - Calls `bank sync --msg body.txt`, then writes `committed.txt` with the sha of the newest commit whose body has the line `run: <id>` and prints `committed <sha>: <head>` (`commit.mjs:140-152`).
- **Rejects and failures**:

| Case | Check owner | What happens | State left and resume | Citation |
|---|---|---|---|---|
| staged run or non-skip drafts without `apply.json` (`curate commit: missing apply.json; run curate apply first`); a non-skip draft neither applied nor declined (`curate commit: undecided draft: <target>`); `committed.txt` exists (`already committed`); no `summary.txt` (`run curate verify first`); an approved path outside the rule and skill layers | `commit` | exit 1, before any write | finish apply or verify, then rerun | `commit.mjs:61-64,75-81,82-104` |
| ledger unreadable or a skip entry invalid | `recordDecisions` | exit 1 `ledger: <problem>` | applied rules and skills stay; fix the line, rerun | `commit.mjs:111-116`, `ledger.mjs:113-117` |
| receipt names a missing archive file; rename or link fails (also: no hard links, Open C4) | `archiveOne` | exit 1 `archive cannot safely move|publish <file>` | ledger written; file may sit as `archive/.<run>.<file>.moving`; rerun resumes | `archive.mjs:192-195,199-211` |
| `bank sync` returns non-zero (not a repo, detached HEAD, unreadable message) | `commit` | exit 1 `bank sync failed; rerun curate commit` | ledger and archive done; rerun | `commit.mjs:140-143`, `bin/feature/sync.mjs:14-48` |
| sync exits 0 without a commit holding `run: <id>` (index.lock, hook, identity, unresolved conflict, merge in progress, every file held back) | `commit` | exit 1 `no commit with run: <id>`; no `committed.txt` | rerun | `commit.mjs:144-150`, `sync.mjs:49-58` |
| a file matching a secret pattern | `bank sync` | `bank sync: held back <f> (possible secret <name>)`; file left out of the commit | the run still commits and archives its sources (Open C5) | `sync.mjs:61-73` |
| rebase or push fails after the commit | `bank sync` | one stderr line, exit 0, no retry | `committed.txt` names an unpushed commit; a later `bank sync` pushes | `sync.mjs:113-175` |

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
- In such an unstaged run the writer, called without `stage=`, writes notes straight into `knowledge/`; verify reads them there (`verify.mjs:127`); apply's veto deletes or restores bank notes (`apply.mjs:375-382`); commit counts writer notes as resolved without `apply.json` (`archive.mjs:114`, `commit.mjs:61`).
- No step command checks the run state (Open AP1).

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
- `work/<p>/log/*.md`: session logs (`session:`, `closed:`, `Lessons:`, `Failures:`, `Facts:`) and stubs (`session:`, `cwd:`, `transcript:`, `closed:`, `signals:`); never `log/archive/` (prep).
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
- Stubs written by `log-stub` with `session:`, `cwd:`, `transcript:`, `signals:` and `closed:` at session end, and `closed:` stamped on the session's logs (`bin/feature/log-stub.mjs:221-226`); freshness and pairing depend on them.

## Reference

| Item | Value |
|---|---|
| Goal | `docs/goals.md` "curate", "Framework" |
| Design | `docs/proposals/2026-10-24-curate-role-split.md`, `docs/proposals/2026-10-28-curate-funnel.md`, `docs/adr/0033-curate-trace-and-signals.md` |
| Map | `docs/map.md` /curate (commands, run dir files) |
| Skill | `agent-skills/user-invoked/curate/SKILL.md`, `references/terms.md` |
| Timeouts and windows | `config/defaults.json` `timeouts.curate_*`, `grep_ms`, `router_ping_ms`, `windows.log_fresh_ms`, `transcript_fresh_ms`, `slice_days` |
| Script | `bin/cmd/curate.mjs` via `bank curate`, `bank curate-bg` ([adapters](adapters.md#script)) |
| Failure audit | bank `work/luna-bank-framework/docs/2026-11-14-curate-failure-modes-audit.md` (row ids used below) |

## Open

### Code versus intent

One line each: `path:line`, what the code does, `intent:`, `(goal line)`.

By design, counted as signals, not defects: orphan stub units, a session with two logs, files edited between prep and commit (C1-C3).

- E5 `agent-skills/user-invoked/curate/agents/curate-extractor.md:39-40`: the extractor assigns `scope` from the text alone, with no list of existing projects; intent: it picks the scope from the existing projects plus `global` (Captured).
- X4 `curate/repo-grep.mjs:77-91,240-246`: a project scope whose `knowledge/<scope>/overview.md` has no `## Repo path` falls back to the stub's `cwd:`, else is flagged `ungrepped` and not reported; intent: a project scope whose overview has no `## Repo path` is reported to the user as a gap and no repo is guessed from stub `cwd:`; `global` is never grepped by design (Survives).
- V3 `curate/verify.mjs:224-229`: the claim-scope check runs for rule targets only; intent: a skill target's scope (project or `global`) is checked against its claims as for rules (Survives).
- C1 `curate/archive.mjs:176`: archives resolved files with no check against prep, so lines added after prep (or before `--resume`) are archived unread; intent: by design, counted as a signal, not fixed (Captured).
- C2 `curate/archive.mjs:200`, `bin/feature/log-stub.mjs:216,228`: a session that continues after its files were archived writes a new log at the old path holding only the new text, and `log-stub` looks only in `log/` so writes a fresh stub whose signals cover the whole session; the next run extracts those signals again; intent: by design, counted as a signal, not fixed (Cost per kept item).
- C3 `curate/archive.mjs:200-207`, `bin/feature/log-stub.mjs:223`: a write racing the archive rename lands either in `archive/` through an open handle (unread) or in a new `log/<name>` holding only the new text; `log-stub` skips closing a file missing at that instant; intent: by design, counted as a signal, not fixed (Captured).
- R1 `bin/entity/log-list.mjs:33`: a live session idle over 45 min without `closed:` is curated and archived while the user is still in it; intent: a log of a session still in use is not curated (Captured).
- R2 `curate/sections.mjs:17`: a log with `## Lessons` headings reads as blank, goes to noise and is archived; intent: lines under a `## Lessons`, `## Failures` or `## Facts` heading are read as that section (Captured).
- R3 `curate/sections.mjs:17`: any `Word:` line ends the current section and hides the bullets after it; intent: only a section label line (`Lessons:`, `Failures:`, `Facts:` or another known log label) ends a section (Captured).
- R4/G1 `curate/prep.mjs:99-115`, `bin/entity/run-state.mjs:11,99,130-133`: a deterministic failure on the oldest batch (oversize unit, timeout) repeats every 6 h, since only infra failures trip the breaker and `--one-batch` takes the same units; intent: owner decides (Undecided Q1) (Reliable).
- G8 `curate/prep.mjs:109-115`, `curate/bg.mjs:46`: background curate takes one batch per review cycle, so uncurated logs pile up behind an unreviewed run; intent: owner decides (Undecided Q2) (Captured).
- R5 `curate/index.mjs:34`: a repeated `--skip-session` keeps only the last value; intent: a repeated `--skip-session` keeps all values, or errors (Reliable).
- E1 `curate/runner.mjs:129`, `curate/driver.mjs:104-111,147-149`: a role that times out is not retried and fails the run; intent: a timed-out role call is retried once (Reliable).
- W1 `curate/runner.mjs:129`, `curate/driver.mjs:249-251`: a timed-out role returns no `costUsd`, so its spend is recorded as 0 and the ledger understates spend; intent: a timed-out role's cost is recorded in `status.json` and the run ledger (Cost per kept item).
- W2 `curate/runner.mjs:140`: a retry whose output file already exists can fail `stale` although the model reports writing it; cause unconfirmed; intent: a retry never fails `stale` when the model wrote the file; first step: reproduce (Cost per kept item).
- E2 `curate/schema.mjs:23-26`: a line the extractor skipped is lost without an error; intent: a unit whose log line has no candidate is reported as an error (Captured).
- E4 `curate/schema.mjs:53-54`: a typo or not-yet-onboarded project scope is dropped as `unknown-project:<s>`, shown only as a count; intent: a dropped unknown-project claim is listed to the user, not only counted; after E5, such a drop means extractor error (Captured).
- X1 `curate/repo-grep.mjs:171,193`: a keyword starting with `-` reaches `rg` as a flag; `rg` exits 2, read as zero hits; intent: every keyword is searched as a literal string (Survives).
- X1b `curate/repo-grep.mjs:175,197`: any `rg` error or timeout reads as zero hits instead of `ungrepped`; intent: a claim whose grep call errors or times out is flagged `ungrepped` (Survives).
- X2 `curate/repo-grep.mjs:67-68,90-91`: a non-git repo path (stub `cwd:` of `~`) is scanned whole, up to 10 s per call, risking the 300 s step cap; intent: a non-git repo path is not scanned (Reliable).
- X3 `bin/entity/ledger.mjs:69-73`: the ledger is rewritten whole with no temp file or lock; one bad line then fails `inputs`, `apply` declines (after bank writes, `curate/apply.mjs:414`) and `commit` for every project; intent: a ledger write is atomic and never leaves a partial or interleaved line (Reliable).
- W3 `curate/verify.mjs:244-247`: a `user` or `commit` quote passes on shape alone, so an invented quote reaches the reviewer; intent: a `user` quote is found in the cited log and a `commit` sha exists in the cited repo (Good drafts).
- A1 `curate/archive.mjs:132-134`: a declined draft counts as resolved, so its source is archived and the lesson is not extracted again; intent: owner decides (Undecided Q3) (Captured).
- G4 `bin/infra/util.mjs:9-12`, `curate/drive.mjs:206`: `status.json` is written in place; a poll mid-write reads state null, prints `run <id> null` and exits 0, which the skill reads as ready; intent: a reader never sees a partly written `status.json`, and an unreadable state is never reported as ready (Reliable).
- G5 `bin/infra/lock.mjs:30`: `releaseLock` has no owner check, so a driver whose lock was taken over removes the new owner's lock; intent: a process releases the lock only while it owns it (Reliable).
- G6 `bin/infra/lock.mjs:13`: a write error after `mkdir` leaves the lock dir, blocking curate for 3 h; intent: a failed lock take leaves no lock dir (Reliable).
- G7 `curate/bg.mjs:83`, `bin/entity/run-state.mjs:106`: `TEXT.budget` names a removed spend cap; run dirs without `status.json` are never pruned; intent: every refusal text names a check that exists, and a run dir without `status.json` is pruned by age (Reliable).
- G9 `curate/drive.mjs:141-142`, `curate/driver.mjs:51-55`: after a preflight or prep failure `drive` points to `bg.log`, but the reason is only in the `-prepfail` dir; intent: `drive` prints the failure reason or the path that holds it (Reliable).
- N1 `curate/bg.mjs:59,117-120`: a failed skip-notice write is ignored, and refusals other than `unreviewed` keep an earlier notice, so the user may see a stale reason for up to 24 h; intent: the skip notice shows the latest refusal reason or none (Reliable).
- K1 `bin/feature/context.mjs:226`, `curate/driver.mjs:241`: `bank context agent <role>` prints its failure on stdout and exits 0, so the driver passes the error text as the role's slice; intent: a failed slice exits non-zero and the run fails at that step (Reliable).
- C4 `curate/archive.mjs:207-210`: archive has no fallback without hard links (unlike `curate/publish.mjs:33-38`); commit fails on every rerun after the ledger and rules were written; intent: archive completes on a file system without hard links (Reliable).
- C5 `bin/feature/sync.mjs:113-175`, `curate/commit.mjs:118`: push and rebase failures return 0, so `committed.txt` names an unpushed commit; a file held back as a secret leaves the commit while its sources are archived; intent: commit reports an unpushed commit to the user, and a source whose outcome was held back from the commit stays in `log/` (Reliable).
- AP1 `curate/index.mjs:58-65`: no step command checks the run state; `apply --yes` on a failed run can promote notes; intent: `apply` and `commit` act only on a ready run (Reliable).

### Undecided

- Q1 (R4/G1): when the oldest batch fails the same way on every run (a unit too big, a role timeout), what stops the repeat every 6 h?
  Options: (a) the breaker also trips on the `timeout` class; (b) an oversize unit is split, or the failing unit is skipped to a later run and reported to the user; (c) both.
  Recommendation: (b), since the breaker stops curate for every project while the cause is one unit.
- Q2 (G8): should background curate take more than one batch per review cycle, or one batch by design?
  Options: (a) one batch per cycle by design, later logs wait for the review; (b) every settled log of the project in one run, batches extracted in parallel; (c) one batch per run, with several ready runs allowed at once.
  Recommendation: (b), since drafts are grouped across batches, so one review covers all pending logs.
- Q3 (A1): when the user declines a lesson draft, does its source log stay in `log/` or is it archived by design?
  Options: (a) archived by design (today): the decline is in `curate/decisions.jsonl`, and a later log with the same lesson is drafted again with `declined_before` (Drafting rules); (b) stays in `log/`, re-extracted and re-drafted on every run.
  Recommendation: (a), since (b) shows the same declined draft on every run.
