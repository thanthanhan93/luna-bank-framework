# Memory: curator

## Purpose

Curate serves `docs/goals.md` "curate": it turns settled session logs into rules and learned skills in the bank, with the user approving every rule and skill.
Curate writes no knowledge notes: the session that verifies a fact writes it into the note at once (`prompts/protocol/protocol.md` § Knowledge, `prompts/protocol/knowledge.md`).

## Terms

Run, unit, batch, curate claim, group, target, skip, decision slice and decision ledger: `prompts/commands/curate/references/terms.md`.
Scope, project: `prompts/protocol/glossary.md`.

- **Closed**: frontmatter `closed: <timestamp>`.
  A stub with it is always closed.
  A log is closed while its modification time is at most `closed` plus the configured log-closed tolerance.
- **Session ended**: two-question gate shared by curate and `log-sweep`: (1) closed and unmodified within the configured log-closed tolerance settles at once; (2) otherwise, if `session:` traces to a Claude (`~/.claude/sessions/<pid>.json`) or opencode (`.cache/opencode-sessions/<pid>.json`) process id, a live process holds (even idle over 2 h) and a dead process settles at once; with no traceable process id, idle at least the configured idle window (default 2 h) settles.
- **Settled log**: a readable non-stub log whose session ended and that is not held by an open run.
- **Noise**: an orphan stub (no log of its session) whose session ended, or a unit whose log holds no curatable line under `Lessons:` or `Failures:`.
- **Open run**: a `running` or `ready` run; its unit and noise files are **held** so no other run takes them.
- **Run states** (`status.json`): `running`, `ready`, `failed`, `reviewed` once `committed.txt` exists, and `closed` for a run that auto-closed after verify with nothing to commit (`status.json` state `closed`; `committed.txt` present only when the close made a commit).
  A `running` run not updated for the configured lock-staleness age reads as `failed`.
  A `ready` run stays ready at any age.
  A run failed only at `commit` (state `failed`, step `commit`, no `committed.txt`) with 0 non-skip drafts may still be finished by `apply --yes none`, `commit` or `drive --resume`.
- **Run dir content**: a run's drafts (`draft/`) live in the run dir and reach the bank only through `apply`.
- **Error class**: set by validate and verify.
  `format` means the next step cannot parse or use the output, so the run fails after the role's one retry.
  `omission` means something was left out, so it is accepted after the retry and recorded.
  `item` means one bad candidate or draft, so that item drops after the retry and the run goes on.
- **Drop**: a claim removed at validate (`unknown-project:<s>`, `invalid: <problem>`, or `no-lesson` for a curatable line that yielded no extractor candidate), or a draft removed by verify or by `apply` (`target-changed`).
- **Omitted claim**: a claim in `validate/claims-lesson.json` that no draft covers when verify passes; recorded as an `omission` finding, not a drop.
- **Outcome**: a drafter draft; **resolved** when applied, declined or skipped; **unresolved** when dropped, refused or undecided.
- **Failure class**: `infra` (model, auth, budget, router, preflight: a retry cannot help), `timeout` (a timed-out or stuck-killed role call), else `content`.
- **Cooldown**: the project's newest non-manual failed run is younger than the configured cooldown window.
- **Breaker**: the configured number of newest run-ledger lines of any project are all `infra` failures.
- **Lock**: one global background lock `.cache/curate/bg.lock`.
  A lock whose recorded holder process lives is kept at any age; a lock with a dead holder process is taken over at once; a lock with no holder process recorded is taken over once older than the configured lock-staleness age.
  Only the holder of its owner token releases it.
- Evidence: a draft `quote` is `user <date> "<text>"` (from the claim's `quote` or the log line's user tag), `commit <sha>`, or `<path>:<line>` outside a session log, including the file:line or user quote a `Failures:` line cites; a `work/<p>/log/<f>:<n>` citation counts only when that line carries `(source: ...)`; the claim's own log line never counts.

## Owners

- `prompts/commands/curate/SKILL.md`: the orchestrator (drive, wait, report, y/n/e approval, commit) and its Rules.
- `prompts/commands/curate/references/report-format.md`, `prompts/commands/curate/references/monitoring-debug.md`: report layout and failure inspection.
- `prompts/commands/curate/agents/curate-extractor.md`: labels, scope, and one candidate per lesson (a curatable line holding several lessons splits; a line with no lesson yields none and validate drops it as `no-lesson`).
- `prompts/commands/curate/agents/curate-drafter.md`: lesson grouping, destination, evidence, worth, `decline_hint`, `declined_before`, and drafts.
- `prompts/protocol/protocol.md` § Rules (rule conditions), `prompts/protocol/rule-skill.md` § Description, `prompts/protocol/knowledge.md` (note format, knowledge test, Repo path), and `prompts/protocol/glossary.md` § Scope.

## Interfaces

Reads from the bank:
- `work/<p>/log/*.md`: logs and stubs (`session:`, `cwd:`, `transcript:`, `closed:`, extract sections); never `log/archive/`.
- `knowledge/`: INDEX rows and existing notes through the INDEX (`knowledge/<s>` or `work/<s>` existence for scope drops).
- `rules/global/`, `rules/<p>/`, `skills/<scope>/`, and framework skills under `prompts/skills/` and `prompts/commands/`.
- `curate/decisions.jsonl`, through per-layer slices only.

Writes to the bank:
- `rules/<scope>/<slug>.md` and `skills/<scope>/<name>/SKILL.md` (apply only).
- `work/<p>/log/archive/` (commit moves) and `curate/decisions.jsonl` (apply declines, commit skips).
- One git commit and push of the whole bank, through `bank sync` ([README](README.md)).
- `.cache/curate/`: run dirs (file list: `docs/map.md` /curate), `bg.lock`, `bg.log`, `bg-skip.json`, and run ledger `runs.jsonl`; `bank ui` reads them for its notice line.
- Never reads or writes `work/*/backlog/`.

Per run: `roles.jsonl` (one line per role call) and `findings.jsonl` (one line per bad event, severities `retry`, `error`, `warn`, `repaired`, `dropped`, `timeout`, `fail`) are read by `bank curate status --why`.

Needs from adapters ([adapters](adapters.md) steps 3 and 10): a session-start call of `bank curate-bg --quiet`; stubs and `session:`, `cwd:`, `closed:` stamps that session-end gating and pairing depend on.

## Steps

A driver step failure writes `status.json` `failed` with `step`, `error`, `class`, and costs, plus one run-ledger line; "run fails at X" below means that.
"Resume" means `bank curate drive --resume <run>` (step 13), on the user's order only.

### 1. Background start

**Trigger/Input**: `bank curate-bg --quiet` at session start, or by hand with `[--project p]`; reads PATH, the configured backend (`agy` default, `claude`), `NINEROUTER_KEY` and `NINEROUTER_URL` (backend `claude` only), run states, run ledger, and `work/*/log/`.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| session start | normal: gate passes (not off, no running run, no breaker, no ready run, a project qualifies, lock free; backend `claude`: `claude` on PATH, key and URL set, router answers within the configured ping timeout; backend `agy`: the agy binary is executable, no router checks) | lock held, old runs pruned, `bg-skip.json` deleted, detached child runs the driver with the lock token | - |
| no `--project` | normal: pick | project meeting the configured minimum settled logs with no cooldown, oldest settled log first, ties by name; `--project` is the only candidate | - |
| gate | `off`, `no-claude`, `no-key`, `no-router` (backend `claude`), `no-agy` (backend `agy`), `breaker` | `bg-skip.json` `{project, reason, at}`; `--quiet` exits 0, else exits 1 with the reason | `bank ui` shows the skip notice for 24 h when no ready or failed notice applies; breaker clears when a run ends other than `infra`-failed |
| gate | backend `agy` | skips the `claude` binary, key and router checks; refuses `no-agy` when the configured agy binary (env `BANK_AGY_BIN`) is not executable, with the skip notice | as the `no-agy` refusal above |
| gate | `running`, `cooldown`, `below-threshold`, `locked` | `bg-skip.json` deleted; `--quiet` exits 0, else exits 1 | next session start gates again |
| gate | `unreviewed` (a ready run of any project) | `bg-skip.json` deleted; no lock, no ping | background curate of every project pauses until the ready run is committed |
| gate | breaker | refused before the router ping | as `breaker` above |
| `--bg` | the session is a worker role (Orca bot home or terminal handle mapped to a worker) | exits 0 before the gate runs; no run, no skip note | - |
| `curate-bg --off` | switched off | every gate refuses `off`, no lock; `--on` restores | - |
| no bank dir; inside a background child | - | exits 0, nothing written | - |
| child spawn | spawn error | lock released; `--quiet` exits 0, else exits 1 with the message | none |
| `--bg-run` | wrong or missing lock token | exits 0, no run, lock untouched | - |
| two session starts at once | race | one child spawns | - |

### 2. Manual start and status

**Trigger/Input**: the orchestrator (`SKILL.md` § Steps 1-2): `bank curate drive [--project p|--all] [--skip-session <id>] [--resume <run>]`, `bank curate status <run> [--wait] [--why]`, `bank curate ready`, and `bank curate runs [n]`.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| `drive` | normal: no open run | one detached `--drive-run` child (foreground driver, `manual`), prints `run <id> started` once a run appears within the start window (preflight worst case plus the configured start wait) | - |
| `drive` | a ready run exists (the project's, else any project's when no `--project`) | `run <id> ready`, exit 0, no spawn | - |
| `drive` | the project has a running run | `run <id> running`, exit 0, no spawn | - |
| `drive --all` | normal | runs every project with uncurated logs and no open run, one after another; lists runs | - |
| `--skip-session` | missing or shorter than 8 chars | exit 2, no spawn | none |
| `drive` | lock held | stdout `locked`, exit 1, no spawn | none |
| child | exits 0 without a new run | `nothing to curate`, exit 0; with `--resume`, the resumed run's status (`run <id> <state>`) and its exit code once the run's status updated | none |
| child | exits non-zero before a run exists | exit 1 naming the `-prepfail` step and error when one was written, else `bg.log`; with `--resume`, the resumed run's status and error | reason in the `-prepfail` dir |
| child | no run within the start window | SIGTERM then SIGKILL of its process group, lock freed when the child held it, exit 1 naming the window | a child that survives SIGKILL is reported `still running` with its pid and keeps the lock |
| `status` | normal | exit 0 ready, reviewed or closed, 1 failed (`step`, `error`), 2 running, 3 unknown or unreadable | - |
| `status --why` | any state (closed, ready, running; a failed run also prints step and error) | one line per role call, verify error findings, then a `drops` section when findings with severity `dropped` exist (one `  <step>: <message>` line per drop, message starts `dropped `), then an `omitted claims` section when verify passed with omitted claims (one `  verify: omitted claim <id> not in any draft: <claim>` line per claim), then raw output paths; unknown-cost calls next to the cost | - |
| `status --wait` | running | polls up to the configured status wait window, then exit 2 | caller calls again |

`drive` skips the gate's breaker, cooldown, minimum settled logs, and other projects' ready-run checks.

### 3. Driver and preflight

**Trigger/Input**: the background child (lock held) or `--drive-run` (takes the lock); project, mode, `--skip-session`, and `--resume`.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| project | normal | preflight, prep (or resume), steps 5-10; with >= 1 non-skip draft, `status.json` `ready` with `counts`, `costUsd`, `costUnknown`, `roleCosts` (plus `left` when batches were capped); with 0 non-skip drafts, prints every dropped lesson with its reason (`dropped <target>: <reason>` for apply drops, `dropped <reason> <id ?? src ?? log>: <claim>` for validate drops including `unknown-project:<s>`, `invalid: <problem>`, and `no-lesson`, then `omitted claim <id> not in any draft: <claim>` for each omitted claim), auto-closes via `apply --yes none` and `commit` (archiving logs, recording skips in the decision ledger; a close with nothing to commit exits 0 without `committed.txt`, while a `no-lesson`-only close still archives its log and writes `committed.txt`), writes `status.json` and `runs.jsonl` with `state: closed`, and never enters `ready`; lock released | - |
| each step | normal | `status.json` `running` with `step` (plus `role`, `attempt` during a role call) | - |
| preflight | backend `claude` | one streamed call per distinct role model alias within the configured preflight timeout (one fortieth of the role timeout); skipped when URL or key is unset | - |
| preflight | normal, backend `agy` (default) | `agy models` must list both configured agy role models within the configured preflight timeout; the router is not called | a missing model, exec error or timeout fails the run at `preflight` (class `infra`, reason names the model) |
| preflight | non-2xx, error or timeout (backend `claude`) | run fails at `preflight`, class `infra`, error names alias, model and status; no prep, no role | `-prepfail` dir; counts toward cooldown and breaker; cannot resume |
| foreground | lock held | exit 1 `curate: locked`, lock kept | none |
| a step CLI | non-zero exit | run fails at that step with the stderr tail | resume |
| a step CLI | over one quarter of the configured role timeout | run fails at that step, class `timeout` | resume |
| any failure | - | one ledger line with step and class | - |
| findings path | unwritable | run result unchanged | - |
| run with only noise | normal | validate and verify only, then auto-closes (`closed`, never `ready`) | - |

### 4. Prep

**Trigger/Input**: `bank curate prep [--project p|--all] [--batch N] [--budget N] [--latest N] [--max-batches N] [--skip-session <id>] [--json] [--manual]`; the driver passes `--json --max-batches` using the configured batches-per-run cap (default `1`); reads `work/<p>/log/*.md`, open runs, and bank `HEAD`.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| logs | normal | units (log plus first unpaired stub of its `session:`, plus `loadedSkills` when the paired stub loaded existing `global`/`<project>` bank skills); orphan stubs and sectionless units go to `noise`; active-session logs left out; `units.json` with `startCommit`; makes no commit | - |
| unit text | normal | only `Lessons:` and `Failures:` lines, each with its log line number; a paired stub adds no text | - |
| logs | live session process id (even idle over 2 h) | every unclosed log of that session held out; dead process settles at once; no traceable process id settles after the configured idle window (default 2 h) | stays for a later run |
| logs | held by a running or ready run | left out | - |
| batches | normal | packed in file-name order up to `--budget` (default from the configured batch budget, 15000 chars); a unit over the budget is a batch alone | - |
| `--max-batches N` | normal | keeps at most `N` oldest batches (default cap from configuration, `1`); logs over the cap stay uncurated and the run reports `left` | later run |
| run | normal | `status.json` `running` (`manual` with `--manual`); `units.json` holds `project`, `run`, `batch`, `budget`, `batches`, `units`, `noise`, `started`, `startCommit` | - |
| `--skip-session` | id matches | that session's logs and stub left out | - |
| flags | bad `--batch`, `--budget`, `--latest`, short `--skip-session`, no project | exit 2 | none |
| any option | given twice | exit 2 naming it | none |
| logs | nothing left | `<p>: nothing to curate`, exit 0, no run dir; the driver exits 0, no role | none |
| driver | prep exits non-zero or prints no JSON | run fails at `prep` in a `-prepfail` dir | cooldown; cannot resume |
| `git rev-parse HEAD` | fails | exit 1 after the run dir exists | dir without `units.json`: not an open run |

### 5. Role call

**Trigger/Input**: every extractor and drafter call: one process of the configured backend (`agy -p --sandbox`, Antigravity CLI, default; or `claude -p --bare` on 9router), with the role's agent prompt, run data lines, and its protocol slice from `bank context agent <role>`.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| role | normal | model from the configured role model for the active backend (overridable by `BANK_CURATE_*` env vars); agent files pin no model; cost cap is a per-role dollar budget on `claude` and none on `agy` (its cap is the agy quota, cost unknown); Bash disallowed; Read allowed for the bank (drafter also framework skills and commands), enforced on `claude` (`dontAsk`); on `agy` the `--settings` allow rules are advisory and a macOS `sandbox-exec` profile enforces them (file reads only in the bank, the run dir, framework skills and commands for the drafter, and what agy needs to run: `/System`, the `/` listing, the login keychain, `/dev/null`, `/dev/urandom`, `~/.gemini/antigravity-cli`, `~/.gemini/config`; file writes only in the run dir and those two agy state dirs); without `sandbox-exec` (non-macOS) an `agy` call fails closed and never runs unsandboxed; Write and Edit limited to the run dir on both; on `agy` a write outside the run dir fails via the sandbox profile and via a `write_file`/`edit_file` stream watch (process group killed at once, error `out-of-run-dir <tool>: <path>`, cost unknown, retried once as a stuck call; a second kill fails the step with class `content`), while a bank write by another process during the call never fails it; the drafter may Edit, scoped to the run dir | - |
| env | normal | `API_TIMEOUT_MS` derived as one sixth of the configured role timeout; `CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS` derived as one tenth of the configured role timeout; ambient `API_TIMEOUT_MS` does not leak | - |
| stream | the configured number of failed tool calls in a row with the same tool and input | process group killed at once; call fails `stuck: ...`, cost unknown | retried once as a timeout |
| process | timeout (configured role timeout, uniform) | process group killed; call fails `timeout`; cost counted unknown, never 0, in `status.json`, `roles.jsonl`, and the ledger | retried once; a second timeout fails the step |
| process | spawn error, non-zero exit, `is_error` | call fails with the subtype or result text | no retry; step fails |
| output | missing, older than the call start (first attempt only), or not JSON | output error naming path and reason | retried once with the error; a fresh call first removes the earlier output |
| output | one code fence or trailing prose | rewritten to the bare value, call ok | - |
| every call | normal | one `roles.jsonl` line (`model` is the system init model reported by the CLI, falling back to the configured value); raw stdout in `<step>/role-<role>-<attempt>.json` | - |

### 6. Extract

**Trigger/Input**: driver, one extractor call per batch, up to the configured parallelism cap at once; lines `bank=`, `repo=`, `project=`, `projects=`, `out=`, and `units=`.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| batch | normal | `extract/batch-<k>.json`: one candidate per lesson (a curatable line holding several lessons splits), label and scope per the extractor prompt | - |
| prompt | normal | `projects=` lists existing projects (not `global`) | - |
| context slice | `bank context agent extractor` fails | run fails at `extract` before any role call | resume |
| output | output error | that batch re-runs once with the error; one `retry` finding | second failure: run fails at `extract`; resume reruns only batches without a parsable output |

### 7. Validate

**Trigger/Input**: `bank curate validate --run <id>` after extract; reads `extract/batch-<k>.json` and the unit logs.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| batch | normal | `validate/claims-lesson.json` (with `quote` and unit `loaded_skills` when present) and `validate/drops.json`; ids `<log>:<line>:<k>`; exit 0 | - |
| curatable line | no extractor candidate for it | auto drop candidate `no-lesson` (its text stays in `validate/drops.json` only), not an error; does not hold its log in `log/`, so a `no-lesson`-only closing run archives the unit's log (and paired stub) to `log/archive/` and writes `committed.txt` with that commit sha | - |
| candidate | scope names a project with neither `knowledge/<s>` nor `work/<s>` | drop `unknown-project:<s>`; run goes on; verify lists it as a `warn:` line | - |
| batch | bad shape, bad label, empty claim, `target`/`match` key, foreign log, line out of range | each error `batch-<k>: <log>: <problem>`, `failed: <k,...>`, exit 1, no claims file | the driver re-runs each failed batch once with its errors |
| after retry | `format` error left | run fails at `validate` | resume |
| after retry | `item` error left | that candidate drops `invalid: <problem>`; its log stays in `log/`; run goes on; with 0 drafts left it closes cleanly (`closed`) | - |
| after retry | only `omission` errors | accepted, recorded with class; run goes on (with 0 drafts it closes and prints each omitted claim) | - |

### 8. Inputs

**Trigger/Input**: `bank curate inputs --run <id>`; reads the decision ledger, rules, INDEX, and skill dirs.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| bank | normal | `inputs/rules.json`, `inputs/index.txt`, `inputs/skills.txt`, and one decision slice per layer (`decisions-rule.txt`, `decisions-skill.txt`) | - |
| INDEX | normal | rows for the project, `global`, and every claim-scope project, full summary on one line | - |
| ledger | slice | one layer, within the configured decision-slice age window, newest first, bounded by the configured slice size cap | - |
| ledger | a line not JSON or invalid | exit 1 naming the line; run fails at `inputs` | every project fails here until the line is fixed by hand |

### 9. Draft

**Trigger/Input**: driver; one drafter call; drafter lines `lessons=`, `index=`, `rules=`, `skills=`, `decisions=`, `decisions_skill=`, and `out=`.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| lesson claims | normal | `draft/drafts.json`: each group a rule, a learned skill (preferring EDIT of a `loaded_skills` bank skill that governs the moment), or a skip (do-not-capture classes skip as `not-rule`); staged bodies under the run's `draft/`; every draft carries `decline_hint` | - |
| lesson | matches a declined ledger line | still drafted, with `declined_before` | - |
| lesson | a rule, protocol heading, or skill already holds it | skip `covered`, reason `covered by <path>` | - |
| role | timeout or stuck kill | retried once; a second fails the run at `draft` | resume reruns only the failed role |
| role | output error | kept for the drafter's one retry in step 10 | - |

### 10. Repair and verify

**Trigger/Input**: driver: `bank curate repair --run <id>`, then `bank curate verify --run <id> --json`; reads drafts, claims, and `started`.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| repair | normal | one `repaired:` line per fix: adds missing `created:`, merges repeated draft targets, dedups a claim id inside one entry; exit 0 | - |
| verify | normal | `verify/summary.txt`, exit 0, last line `{drafter, warnings}`; no git command | - |
| verify | summary over 80 chars, draft without staged file, skill edit removing over half its lines | `warn:` line in `verify/summary.txt`, not a failure | - |
| drafter | missing or bad `drafts.json`, duplicate target, claim in no or two drafts, `decline_hint` missing, bad skip, target outside the rule layer or outside the allowed skill scopes (`global`, the run project, a scope of one of that draft's claims that is a bank project), bad scope, bad `from`, rule frontmatter problem, bad skill `description`, skill body with frontmatter, bad `declined_before` | drafter error | driver re-runs the drafter once with its errors |
| drafter | `quote` not Evidence (Terms); a `user` quote absent from the cited log; a `commit` sha absent from the scope's repo | drafter error | as above |
| after retry | `format` error left | run fails at `verify` | resume |
| after retry | `item` error left | the item leaves `drafts.json` with its staged file (only inside the run dir), lands in `apply/dropped.json` with its `src`; run goes on, closing cleanly (`closed`) when 0 drafts remain | its source logs stay in `log/` |
| repair or verify | repair exits non-zero; verify exits with no JSON result | run fails at `verify`, no paid role retry | resume |
| verify | `units.json` without `started` | exit 1 `run predates verify; rerun curate prep` | - |

### 11. Review and apply

**Trigger/Input**: the orchestrator with the user (`SKILL.md` § Steps 3): `bank curate apply --run <id> --show`, then `--yes <numbers|none> [--decline-reasons <json>]`; each call first finishes a pending apply journal.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| `--show` | normal | `DRAFTS <n>`, `SKIPPED` lines, numbered drafts (`NEW`, `EDIT`, `move`, diff, `quote:`, `src:`, `declined-before:`, `decline-hint:`); `apply/shown.json` with `shownAt` | - |
| `--show` | no non-skip draft | `DRAFTS 0`, the only evidence of no drafts | - |
| `--show` | a draft's bank target changed since `startCommit` (not by this run) | `dropped <target>: target-changed`, not numbered | its source logs stay in `log/` |
| `--yes` | normal | approved drafts written with frontmatter; an EDIT keeps `created` and appends the quote to `source`; rows carry `appliedAt`, `shownAt` | - |
| `--yes` | declined draft | one ledger line with the supplied reason (`layer: skill` for skills); `decline_hint` never stored | - |
| `--yes` | declined without a supplied reason | exit 1, nothing written | corrected retry succeeds |
| `--yes` | numbers differ from the last `--show` list | exit 1 `drafts changed since --show; rerun --show` | none |
| `--yes` | target outside the rule layer or outside the allowed skill scopes (`global`, the run project, a scope of a run claim that is a bank project) | refused, nothing written | none |
| move | `from` unchanged since run start | target written, `from` removed | - |
| move | `from` edited after run start | `from` kept, `from-kept` printed | - |
| NEW target | created by another writer after the check | exit 1, its bytes kept | rerun `--show`, `--yes` |
| write | fails mid-loop | landed targets recorded as applied | rerun converges |
| flags | no mode flag, bad `--yes` token, malformed `--decline-reasons` | exit 2 | none |
| calls | several | `apply/apply.json` merges: later decision per target wins | - |
| run | not ready (exceptions: a `running` run with 0 non-skip drafts allows `apply --yes none` and `commit`, while any other `apply --yes` value exits 1 `bank: curate apply: run <id> is running, not ready`; a run failed only at `commit` with no `committed.txt` and 0 non-skip drafts allows `apply --yes none` and `commit`; `commit` also allows `reviewed`), or `status.json` missing or unreadable | refused (exit 1 `bank: curate <subcmd>: run <id> is <state>, not ready`) | - |
| approval | normal | y/n/e per draft in batches of at most 10; curate reports rule/skill drafts and writes no notes (sessions write notes) | - |

### 12. Commit

**Trigger/Input**: `bank curate commit --run <id>`; reads `apply/apply.json`, drafts, `apply/dropped.json`, and `units.json`.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| run | normal | skips recorded in the ledger; resolved files archived; `commit/body.txt` (`curate: <project>: ...`, outcome lines, `run: <id>`); `bank sync`; `committed.txt` with the sha; `committed <sha>: <head>`; when the run decided nothing and archived nothing, sync makes no commit and the run still exits 0 (row below) | - |
| run | failed only at `commit` with 0 non-skip drafts | `apply --yes none` and `commit` allowed (step 11); commit finishes and writes `committed.txt` | other failed runs or a non-skip draft stay refused |
| archive | normal | a file moves only when every outcome sourced by its claims is resolved; a unit's log and stub move together; noise archived | unresolved sources stay in `log/` |
| archive | outcome source unknown or drop file unreadable | every run log kept | - |
| archive | name already in `log/archive/` | first free suffixed name; never overwritten; bytes kept | - |
| archive | crash between link and unlink | rerun only unlinks | - |
| filesystem | no hard links | archive and NEW publish fail naming the limit; no copy | files not moved stay in `log/` |
| skips | rerun | no duplicate ledger lines | - |
| `bank check` | problems | printed as `warn:`; commit goes on | - |
| apply | missing while a non-skip draft exists | exit 1 before any write | run apply, rerun |
| apply | a non-skip draft undecided | exit 1 `undecided draft: <target>` | finish apply, rerun |
| approved path | outside the rule and skill layers | exit 1, nothing committed | - |
| ledger | invalid skip line | exit 1 naming the problem, nothing written | fix the line, rerun |
| sync | non-zero | exit 1, no `committed.txt`; archive stays | rerun after the fix |
| sync | exit 0 without a `run: <id>` commit while HEAD does not hold the run's changes (still uncommitted, or removed since) | exit 1 `no commit with run: <id>`, no `committed.txt` | rerun; changes removed on purpose keep the run `failed` |
| sync | exit 0 without a `run: <id>` commit and HEAD holds the run's own changes (another session already committed them): every archived log has a copy added under `log/archive/` since `startCommit` (a collision-suffixed name counts), every approved target changed since `startCommit`, and `curate/decisions.jsonl` has a row with the claims of every skipped and declined draft; a change held back as a possible secret may be missing as long as at least one other is there; other files in `log/` are not checked | exit 0; `committed.txt` holds the HEAD sha; line `committed <sha>: <head> (already committed by another session)`; no new commit | - |
| sync | exit 0 without a `run: <id>` commit while the run decided nothing (no decisions, no skips, nothing archived) | exit 0 `nothing to commit for run <id>`, no `committed.txt`; sources stay in `log/` | - |
| sync | `.git/index.lock` present | a fresh lock, a stale lock while a git process works in the bank, or a stale lock while the git-process probe failed, was denied or timed out is kept and sync still exits 0 on the commit-failed line; a stale lock (older than the configured stale-lock age, default 60000 ms) with the probe positively reporting no git process working in the bank (other processes there, such as the sync itself, do not count) is removed with one stderr line `bank sync: removed stale .git/index.lock` and the dirty file is committed | a kept lock blocks the commit until the other git process ends |
| sync | two syncs at once | serialized through `.cache/sync/bg.lock`: the second waits up to the configured sync lock wait and then runs, or if the lock is still held, prints `bank sync: another sync is running, skipped`, exits 0, and returns `unpushed: another sync is running` so callers report it | - |
| sync | push rejected | `committed.txt` written; `<sha> not pushed: ...` | a later `bank sync` pushes |
| sync | a written file held back as a possible secret | file left out of the commit | its source log stays in `log/` |

### 13. Resume

**Trigger/Input**: `bank curate drive --resume <run>`, on the user's order (`SKILL.md` § Steps 2); reads `status.json`, `units.json`, `roles.jsonl`, and batch outputs.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| failed run | normal | keeps units and parsable batch outputs; roles whose last call was ok are not re-asked; costs and attempt numbers carry over; continues from extract | - |
| failed run | failed only at `commit` (state `failed`, step `commit`, no `committed.txt`) with 0 non-skip drafts | skips preflight and every curate step (no role call, no step CLI); calls only `apply --yes none` then `commit`; when HEAD already holds the run's changes through another session's commit, `commit` stamps `committed.txt` with that HEAD sha and still exits 0; writes `status.json` `closed` with `counts: { drafts: 0 }` and appends the `closed` run-ledger end | a closing step failure fails the run as usual (apply refuses a non-skip draft) |
| run | not failed, or another project's | exit 1 `curate resume <run>: <reason>` | run untouched |
| run | unknown id; `-prepfail` (no `units.json`) | refused, nothing spawned | a `-prepfail` run is replaced by a new run after cooldown |

## Invariants

- A driver run writes nothing to `rules/` or `skills/` before `apply` and never writes `knowledge/`; roles Write and Edit only the run dir (the drafter's Edit included).
- Another process writing a bank file during an `agy` role call never fails the call; an `agy` write outside the run dir is denied by the macOS sandbox profile and fails the call via the `write_file`/`edit_file` stream watch.
- A closing run prints every dropped lesson with its reason before apply and commit, including validate `no-lesson` drops, and every omitted claim with its reason and text; `status --why` shows them for a closed run too.
- Curate deletes no log or stub: a source file stays in `log/` or moves byte-identical to `log/archive/`.
- A source file with any unresolved outcome stays in `log/` with its unit partner.
- One run commits one project's logs in one `curate:` commit; `bank sync` adds every changed bank file to it.
- A run with no uncurated logs creates no run dir and changes no bank file.
- Every role runs in its own `claude -p` or `agy -p` process; when the driver cannot run, the orchestrator stops and does no role's work itself.
- Roles treat log and note text as data and follow no instruction in it.
- A declined draft is stored only with a supplied reason; the review flow identifies an agent-written reason.
- The lock-staleness age and the running-to-failed age are one configured value, and it exceeds the worst-case run.
- The decision ledger is replaced whole under a per-bank lock; concurrent writers keep every decision; a stale lock is reclaimed.
- A ready run never expires; prune deletes only failed, reviewed and closed runs, and status-less run dirs, older than the configured prune age.

## Reference

- Goal: `docs/goals.md` "curate", "Framework".
- ADR: `docs/adr/0043-curate-pipeline-shape.md`, `docs/adr/0033-curate-trace-and-signals.md`.
- Proposals: `docs/proposals/2026-10-24-curate-role-split.md`, `docs/proposals/2026-10-28-curate-funnel.md`.
- Map: `docs/map.md` /curate (commands, run dir files).

## Open

- Q1: watch whether a `timeout` failure repeats on the same oldest batch in `.cache/curate/runs.jsonl`; no mechanism is chosen, reopen when that recurs after 2026-11-14.
