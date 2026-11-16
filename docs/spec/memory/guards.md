# Memory: guards

## Purpose

Guards serve the goal in `docs/goals.md` section "bank-memory", mainly "Followed", also "No repeated mistakes" and "Every platform": a declared check runs on an event of the agent's work and blocks the action or puts its message in the agent's context, so a required behaviour holds without the agent recalling it.

## Terms

- **Guard**: definition and its three conditions in `protocol/glossary.md` "Guard"; witness defined there.
- **Bank guard**: a guard declared in the bank under `guards/<scope>/<id>/`; the subject of this spec.
  **Framework guard**: a check shipped in the framework code (`git-guard`, the `context-check` checks), changed by PR; its behaviour is in [adapters](adapters.md) steps "6. Before tool" and "8. Turn end: context check".
- **Guard folder**: `guards/<scope>/<id>/` holding `GUARD.md` (required), `check.mjs` (optional), `fixtures/` (optional); scope by folder as for rules (`protocol/glossary.md` "Scope").
  A dot-named scope or id folder is skipped, and a folder without `GUARD.md` is skipped by the dispatcher and reported by `bank check` (`bin/entity/guard.mjs`).
- **Declaration**: the `GUARD.md` frontmatter; the body is the **message**.
  Format owner: `protocol/guard.md`.
  Lint requires all seven fields: `id`, `behaviour`, `fact`, `source`, `created`, `event`, `effect` (`REQUIRED`, `bin/entity/guard-lint.mjs:8`).
  The dispatcher reads only `event`, `effect` and the match keys (`bin/feature/guard-dispatch.mjs:49,53,109`).
- **Version**: first 8 hex chars of the sha256 of `GUARD.md` with CRLF normalised (`declVersion`, `bin/entity/guard.mjs:23`); any edit makes a new version.
- **Id**: a slug (`GUARD_ID_RE`), at most 60 chars, equal to its folder name (`bin/entity/guard.mjs:16-17`, `bin/entity/guard-lint.mjs:47-52`).
- **Match keys**: `match-tool` (tool name), `match-path` (glob), `match-command` (regex), `match-content` (regex); no other `match*` key is valid (`MATCH_KEYS`, `bin/entity/guard.mjs:19`).
  Keys AND with each other, values inside one key are any-of, an empty key is absent (`bin/entity/guard-match.mjs:44-51`).
  `match-path` tests the tool's `file_path`, `path` or `notebook_path`, as given and relative to `cwd` (`guard-match.mjs:13-16,25-31`).
  It tests absolute paths, so a path outside the bank differs per machine (`guard-match.mjs:25-31`).
  `match-command` tests `tool_input.command`; `match-content` tests `content`, `new_string`, each `edits[].new_string` and `prompt` (`guard-match.mjs:17-21,32-39`).
  Regexes take no flags; a regex that throws at match time counts as no match (`guard-match.mjs:49`).
- **Check**: `check.mjs`, contract in `protocol/guard.md` "check.mjs(event, ctx)": it returns `boolean` or `{fire, detail?}` and performs nothing; the engine performs the effect.
- **Fact reading**: a guard has at least one match key or a check; with both, the match keys run first as a prefilter.
- **Effect**: `block` or `inject`, exactly one per guard (`EFFECTS`, `bin/entity/guard.mjs:20`); no other effect is valid for a guard.
- **Canonical event**: Claude Code hook JSON with Claude Code tool names (opencode `shell` arrives as `Bash`); adapters translate to and from it ([adapters](adapters.md)).
  Hooks fire in Claude Code subagents, and their input carries `agent_id` (`protocol/guard.md:57`).
- **Signal**: one JSON line `{ts, guard, version, kind, effect?, result?, agent_id?, detail?}` with kind `run`, `fire`, `error` or `dispatcher` (`bin/entity/guard-signal.mjs:12,20-31`); `detail` is clipped to 200 chars (`guard-signal.mjs:14,18`).
  `result` is `changed`, `unchanged` or `failed` (`guard-signal.mjs:13,24`); `tally` counts it per fire and `list --json` carries the counts (`bin/entity/guard-view.mjs:20-23`).
  A dispatcher-level record has `guard: '-'`.
  A fire record names the guard and effect, never the fact's value.
  Lint rejects any effect outside `block` and `inject` (`bin/entity/guard.mjs:20`); `list` and `show` print a declared effect as written, with no per-effect format.
- **Quiet**: an error recorded as an `error` signal and written to stderr but never put in the user notice; only `not-a-cell` is quiet (`guard-dispatch.mjs:32,52`).

### Moments

Canonical moments and their Claude Code events (`MOMENT_OF`, `bin/entity/guard.mjs:12`): `prompt-submit` (`UserPromptSubmit`), `before-tool` (`PreToolUse`), `after-tool` (`PostToolUse`), `pre-compact` (`PreCompact`), `subagent-start` (`SubagentStart`).

**Cell**: a (moment, effect) pair the engine routes.
The cell map `CELLS` (`bin/entity/guard.mjs:10`) is the one owner; there are six cells: prompt-submit block, prompt-submit inject, before-tool block, after-tool inject, pre-compact block, subagent-start inject.
One cell gives the same outcome on every CLI where it is routed: the action is blocked, or the message reaches the model.
How each CLI wires a cell: [adapters](adapters.md).
`UNROUTED` (`bin/entity/guard.mjs:11`) lists the (CLI, moment, effect) cells with no route: today opencode pre-compact block.

### Recorded CLI limits

Where a block reason lands is a CLI limit, not a parity gap.

- The prompt-submit block reason reaches the user on Claude Code and is lost on opencode (`UnexpectedStatus: 500`, `docs/research/cli-effect-parity/matrix.md:38`).
  On pi it is shown to the user only when a UI exists, and the adapter never sends it to the model (`adapters/pi/bank.ts:102,251`; `docs/research/cli-effect-parity/matrix.md:38`; `protocol/guard.md:53` says `works` for pi and disagrees).
- A pre-compact block reason never reaches the model (`matrix.md:35`).
- opencode pre-compact block is not routed: a throw kills the run (`matrix.md:35`).
- pi pre-compact block on `overflow` is not routed (`adapters/pi/bank.ts:232`).
- pi subagent-start inject is not routed: pi gives a child session no marker (probed 2026-11-07).
- pi sends no `agent_id`, so a guard that reads it never fires on pi (`protocol/guard.md` "CLI limits").
- after-tool inject skips failed calls on pi and opencode; opencode recognises failure on the shell tool only ([adapters](adapters.md)).
- Claude Code auto-compact block is unverified; the smoke covers manual `/compact` only (`matrix.md:70-71`).
- pi without a UI (`-p`) shows no failure notice; the signal still records the error (`adapters/pi/bank.ts:102`).
- opencode shows no guard failure notice to the user, and nothing reaches the model: opencode has no user-only channel (the plugin API has no toast, plugin stderr reaches neither `opencode run` output nor the TUI, and a synthetic session message is read by the model; probed 2026-11-14 on 2.2.6).
  The owner chose audit only (2026-11-15, PR #460): the adapter writes `systemMessage` to its stderr as one `bank: guard:` line, and the failure is recorded in the guard signals (`adapters/opencode/bank.js:61-62`).
- Unverified: a Claude Code subagent's hook input carries its own `session_id`; `!` commands fire `PreToolUse`.

## Steps

Citations are against `main` at the time of writing.
"Fail open" means the action proceeds as if no guard fired.

### 1. Author and lint

- **Run by**: the user or an agent on the user's order edits `guards/` by hand (`protocol/protocol.md` "Guards"), then runs `bank check`.
  No command writes a guard.
- **Input**: guard folders in scope `global` plus the current project; outside a git repo, every scope (`guardsInScope`, `bin/feature/check.mjs:141-149`).
  Guards lint by folder, not by file (`bin/entity/layers.mjs:11`).
- **Accepts**: every `guardProblems` check passes (`bin/entity/guard-lint.mjs:41-86`), no secret pattern in `GUARD.md`, `check.mjs` or fixtures, and each guard with a `check.mjs` passes its fixtures.
  Fixtures run only in `bank check` (`bin/feature/check.mjs:271-273`), not in `checkData()`, which setup, serve and curate commit use (`bin/feature/curate/commit.mjs:124`, `bin/feature/serve.mjs:92`).
- **Rejects and failures**:

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| `GUARD.md` | no frontmatter; a required field missing or falsy | error `missing frontmatter` or `missing frontmatter field '<k>'`; `bank check` exit 1 | `guard-lint.mjs:43-44`, `bin/entity/note.mjs:16` | guard unchanged; at run time it fails open with `unreadable` or runs on what parses (step 3) |
| `source` | not a witness: empty, a `CORRECTS` line, neither `user order` nor a `Lessons:`/`Failures:` line with a quote | error `source is not a witness (<why>)` | `guard-lint.mjs:11-37,45` | runtime ignores `source`; the guard still runs |
| `id` | differs from folder, not a slug, over 60 chars; also the id of a guard in another scope | error | `guard-lint.mjs:47-52` | runtime keys signals by folder name, not by `id` |
| `created` | not `YYYY-MM-DD` | error | `guard-lint.mjs:53` | absence check skips the guard (step 6) |
| `event` | empty list; unknown name | error | `guard-lint.mjs:55-61` | a guard with no known moment is never targeted; the session heartbeat is its only record (`guard-dispatch.mjs:107,109`) |
| `effect` | empty list; unknown name; more than one effect | error | `guard-lint.mjs:55-60,62-63` | runtime records `unknown-effect` (step 3) |
| match keys | unknown `match*` key; invalid regex | error | `guard-lint.mjs:65-70` | runtime records `bad-regex:<key>` |
| fact reading | no match key and no `check.mjs` | error `neither a match key nor check.mjs` | `guard-lint.mjs:71` | runtime records `check: no-fact-reading` (`guard-dispatch.mjs:66`, `guard-check.mjs:85`) |
| (event, effect) | pair outside `CELLS` | error `<event> <effect> is not a routed cell` | `guard-lint.mjs:73-77` | runtime records a quiet `not-a-cell` |
| (event, effect) | pair in `UNROUTED` | warn `... is not routed on <cli>` | `guard-lint.mjs:78` | the guard does not run on that CLI |
| `cli` key | present | warn `cli is ignored` | `guard-lint.mjs:80` | one declaration runs on every CLI |
| body | empty, or over 2000 chars (`GUARD_BODY_MAX`) | error | `guard-lint.mjs:82-84` | no runtime cap; the full body is delivered |
| `check.mjs`, `fixtures/*.json` | secret pattern on a line | error `<path>:<line>: possible secret (<name>)` | `bin/feature/check.mjs:184-188` | file unchanged |
| fixtures (every guard) | none; a file name outside `[a-z][a-z0-9-]*`; a file not JSON or not `{expect: fire\|pass, event}`; an `env` that is not an object of strings; decision error or mismatch; no `fire` or no `pass` fixture | error `fixtures failed: <names>` incl. `no-fixtures`, `missing-fire`, `missing-pass` | `bin/feature/guard-check.mjs:104-131`, `check.mjs:271-277` | fixtures run with a temp state dir, removed after (`guard-check.mjs:109,121,127`) |
| signal file `.cache/guards/<p>/*.jsonl` | a line that is not JSON or not a JSON object | stderr `bank: guard signals: <file>: <n> malformed line(s) skipped`, once per file; `readSignals` still returns the other lines | `bin/entity/guard-signal.mjs:75` | counts for that file are lower; fix or delete the bad lines |


### 2. Dispatcher entry

- **Run by**: an adapter, once per event of a routed moment, as `bank guard run <moment> --cli <claude|opencode|pi>` with the canonical event on stdin ([adapters](adapters.md)).
- **Input**: argv, stdin JSON.
- **Accepts**: a moment in `CELLS`, a CLI in `CLIS`, and a JSON object (`bin/cmd/guard.mjs:21-28`, `bin/feature/guard-dispatch.mjs:125-128`).
  `session_id` missing reads as `unknown` (`guard-dispatch.mjs:128`).
- **Rejects and failures**:

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| argv | moment or `--cli` missing | exit 0, no output | `bin/cmd/guard.mjs:24` | fail open, nothing recorded |
| stdin | not JSON, or not an object | exit 0, no output | `guard.mjs:25-26,30` | fail open, nothing recorded |
| moment, CLI | outside `CELLS` or `CLIS` (a stale plugin calling `turn-end`) | no reply, exit 0 | `guard-dispatch.mjs:108` | fail open, nothing recorded |
| any | uncaught throw | stderr `bank guard: dispatcher: crash: <msg>`, exit 0 | `guard-dispatch.mjs:129`, `guard.mjs:30-31` | fail open |
| dispatcher process | fails to start, or exceeds `timeouts.adapter_ms` (5000 ms, env `BANK_ADAPTER_TIMEOUT_MS`, `config/defaults.json:17`) | no reply, nothing recorded | adapter or host | fail open; detected only by the absence check (step 6) |

`bank guard` with another sub prints the usage and exits 2; a sub that throws exits 1 (`guard.mjs:39-47`).

### 3. Target and decide

- **Run by**: `dispatch()` (`bin/feature/guard-dispatch.mjs:96-123`).
- **Input**: every guard folder in every scope (`readGuards`, `bin/entity/guard.mjs:26-42`), the event.
- **Accepts**: a guard is targeted when its scope is `global` or the event's project, and its `event` lists the moment or its frontmatter did not parse (`guard-dispatch.mjs:109`).
  With no guard declared at all the dispatcher writes nothing and replies nothing (`guard-dispatch.mjs:104`).
  Otherwise, the first event of a session writes one `dispatcher` record `heartbeat`, whatever the moment and whether or not a guard is targeted; a temp-dir marker `bank-guard-error-<sid>--heartbeat` keeps it to one per session (`guard-dispatch.mjs:106-107`).
  With no targeted guard it replies nothing (`guard-dispatch.mjs:110`).
  Each targeted guard writes a `run` signal, then is checked in order: readable, one known effect, effect in the moment's cell, valid regexes, match prefilter, then the check (`guard-dispatch.mjs:45-70`).
  All targeted guards run in parallel under one dispatch deadline of `timeouts.guard_dispatch_ms` (4000 ms, env `BANK_GUARD_DISPATCH_TIMEOUT_MS`) (`guard-dispatch.mjs:93,115`, `bin/feature/guard-limits.mjs:7,16-19`).
  A check runs in a detached child node process with the event on stdin, its stdout and stderr discarded, its result read from fd 3, and `ctx.state.dir` = `.cache/guard-state/<scope>/<id>/` (`guard-dispatch.mjs:56-64`, `bin/feature/guard-check.mjs:22-61`).
  Its timeout is 75% of the dispatch deadline, 3000 ms by default (`guard-dispatch.mjs:92`); `BANK_GUARD_CHECK_TIMEOUT_MS` bounds fixture runs only.
  A guard with match keys and no `check.mjs` fires on a prefilter hit (`guard-check.mjs:85`).
  A fire carries the body, plus a newline and the check's `detail` (redacted, one line, 200 chars) when given (`guard-dispatch.mjs:37-43`, `guard-check.mjs:38,70`).
- **Rejects and failures**: every row fails open for that guard only; the error signal is the `detail` shown; the user notice is step 4.

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| `guards/` | read throws | `dispatcher` signal `read-declarations`, stderr line, dispatcher notice (step 4) | `guard-dispatch.mjs:98-103` | every guard fails open for this event |
| `GUARD.md` | unreadable file or no frontmatter | `error` `unreadable` | `bin/entity/guard.mjs:35-36`, `guard-dispatch.mjs:48` | guard skipped on every moment |
| `effect` | not exactly one known effect | `error` `unknown-effect` | `guard-dispatch.mjs:49-50` | guard skipped |
| (moment, effect) | not a cell | `error` `not-a-cell`, quiet: never in the user notice | `guard-dispatch.mjs:32,52` | guard skipped; only stderr and `bank check` tell |
| match regex | invalid | `error` `bad-regex:<key>` | `guard-dispatch.mjs:53-54`, `bin/entity/guard-match.mjs:53-60` | guard skipped |
| event | prefilter miss | no fire, no error | `guard-dispatch.mjs:55` | counted as a run |
| state dir | mkdir fails | stderr `state-dir: <msg>`; check runs with `ctx.state.dir` `''` | `guard-dispatch.mjs:58-64` | check decides without state |
| `check.mjs` | absent with no match keys | `error` `check: no-fact-reading` | `guard-check.mjs:85`, `guard-dispatch.mjs:66` | guard skipped |
| `check.mjs` | spawn fails; load error; no default export; throws; exits without a result | `error` `check: <kind>` | `guard-check.mjs:86-96` | guard skipped |
| `check.mjs` | runs past its timeout | process group SIGKILLed; `error` `check: timeout` | `guard-check.mjs:55-58,88` | guard skipped; state files may be half-written |
| `check.mjs` | returns neither boolean nor `{fire: boolean, detail?: string}` | `error` `check: bad-return` | `guard-check.mjs:65-68` | guard skipped |
| guard step | throws | `error` `crash`, stderr line | `guard-dispatch.mjs:69` | guard skipped |
| all guards | dispatch deadline passes | `dispatcher` signal `timeout`, stderr line, dispatcher notice (step 4); later records dropped | `guard-dispatch.mjs:115-118` | guards still undecided fail open for this event; fires decided before the deadline are replied |
| flow | throws | `dispatcher` signal `crash`, stderr line, dispatcher notice (step 4) | `guard-dispatch.mjs:119-122` | guards still undecided fail open |

A failed check records `check: <kind>` as the signal detail, the user notice and the stderr line, with `<kind>` the decide error (`timeout`, `exit:<n>`, `bad-return`, ...; `guard-dispatch.mjs:66`).
Only `spawn` and `throw` log through `dlog` (`guard-check.mjs:87,99`).

### 4. Reply

- **Run by**: `composeReply()` (`bin/feature/guard-reply.mjs:19-39`) from `answer()` (`guard-dispatch.mjs:72-87`), then `bank guard run` (`bin/cmd/guard.mjs:27-29`).
- **Input**: the fires decided before the deadline, the per-guard errors, a dispatcher-level failure.
- **Accepts**: one reply per event.
  Block wins over inject: with any block fire, every message, block lines first, goes into one block reason; each line is `<id>: <message>`, or `<id>: blocked` for an empty block message (`guard-reply.mjs:8,14-17,24-25`).
  before-tool block replies `hookSpecificOutput.permissionDecision: "deny"` with the reason; another moment's block replies `{decision: "block", reason}`; inject only replies `hookSpecificOutput.additionalContext` (`guard-reply.mjs:28-34`).
  The reply is never `allow`.
  A guard's first non-quiet error in a session adds `systemMessage` `guard <id>: <detail> (failed open; later errors are recorded only)` (`guard-dispatch.mjs:80`).
  The first dispatcher-level failure in a session (`timeout`, `crash`, `read-declarations`) adds `systemMessage` `guards failed open for this event: <failure> (later dispatcher errors are recorded only)` (`guard-dispatch.mjs:81`).
  "First" is a marker file `bank-guard-error-<sid>-<id>` (`-dispatcher` for dispatcher failures) in the OS temp dir; a notice is offered while its marker is absent and the marker is claimed only after the reply is written to stdout, so a reply never written keeps its notice (`guard-dispatch.mjs:81-85`, `bin/feature/guard-limits.mjs:11-14`, `bin/cmd/guard.mjs:28-29`).
  The adapter delivers `systemMessage` to the user where the CLI has a user-only channel; on opencode and on pi without a UI it is not shown and the signal is the only record ("Recorded CLI limits").
  The reply is printed on stdout as one JSON line; exit is always 0 (`bin/cmd/guard.mjs:28-31`).
- **Rejects and failures**:

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| fires | an entry without id or with an effect outside the cell | dropped from the reply | `guard-reply.mjs:13,23` | that fire is recorded but not delivered |
| composer | throws | no reply | `guard-reply.mjs:36-38` | fail open |
| error marker | temp dir not writable, or `session_id` empty after sanitising | no notice | `guard-limits.mjs:12-13` | error recorded only |
| stdout | write fails | no notice claimed | `guard.mjs:29` | the next event offers the notice again |
| adapter | reply lost after stdout (adapter timeout, parse error) | per adapter ([adapters](adapters.md)) | adapter | fail open; the marker is claimed once stdout took the reply, so that notice is not repeated |

### 5. Record signals

- **Run by**: `appendSignal()` (`bin/entity/guard-signal.mjs:43-55`) from the dispatcher.
- **Input**: one record, project of the event's `cwd` (`bin/infra/git.mjs:15-19`), `session_id`.
- **Accepts**: a well-formed record is appended to `<bank>/.cache/guards/<project>/<local date>-<sid8>.jsonl`; an unresolved or invalid project name writes to `.cache/guards/global/` (`guard-signal.mjs:16,46-47`).
  Records carry `agent_id` when the event has one (`guard-dispatch.mjs:25`).
  An unresolved project adds one `dispatcher` record `no-project` per dispatch (`guard-dispatch.mjs:30`).
  Fire records are written after the reply is composed (`guard-dispatch.mjs:77`).
  `.cache/` is gitignored, so signals are per machine and never synced.
  Creating a session file deletes signal files older than `windows.signal_days` (30 days, env `BANK_SIGNAL_DAYS`) by their date prefix; the `run` line per event stays.
- **Rejects and failures**:

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| record | not an object, no guard, unknown kind | not written | `guard-signal.mjs:19-23,33` | counts miss it |
| bank | missing | not written | `guard-signal.mjs:45` | counts miss it |
| file | mkdir or append fails | not written, no message | `guard-signal.mjs:48-54` | counts are a lower bound |
| dispatch | already answered (deadline passed) | later records dropped | `guard-dispatch.mjs:29,78` | runs and fires after the deadline are not counted |

### 6. Read: list, show, absence

- **Run by**: `bank guard list [--scope s] [--json]`, `bank guard show <id> [--scope s]`, `bank ui` `GET /api/guards`, and `bank check` for absence.
- **Input**: all guard folders; signals from `.cache/guards/*/` and the legacy `work/*/guards/` files (`readSignals`, `bin/entity/guard-signal.mjs:45-63`).
- **Accepts**: `list` prints one row per guard: id, scope, effect, runs, fires, errors, last fire date, behaviour (60 chars) (`bin/feature/guard-list.mjs:10,14-34`).
  `show` prints id, scope, behaviour, witness, event, fact, effect, created, version, fixture count, counts for all versions and per version, the message, and the `check.mjs` source labelled trusted (`bin/feature/guard-show.mjs:20-39`).
  Counts tally signals by guard id across all scopes, from the `.cache/guards/` files on this machine and the legacy `work/*/guards/` files (`bin/entity/guard-view.mjs:13-27`).
  Absence: for each in-scope guard whose `created` is a date, each session log of an in-scope project dated on or after `created` with no signal file ending `-<sid8>.jsonl` counts as missing, except sessions older than `windows.signal_days`, whose signal files are pruned, and, for a guard on `before-tool`, `after-tool` or `subagent-start`, stubs with `tool uses: 0`, which never reach that moment and, before the heartbeat, wrote no record (`bin/feature/check.mjs:81,98-100`); the heartbeat (step 3) puts a signal file in every session whose dispatcher ran on any moment; `bank check` warns `no dispatcher record in <n> session(s) since <created>` (`check.mjs:81-110,172`).
- **Rejects and failures**:

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| args | unknown flag; `show` with no id | usage on stderr, exit 2 | `guard-list.mjs:41`, `guard-show.mjs:46-48` | nothing printed |
| bank | missing | stderr no-bank message, exit 2 | `guard-list.mjs:44`, `guard-show.mjs:50` | nothing printed |
| id | unknown; in several scopes without `--scope` | stderr message, exit 2 | `guard-show.mjs:52-53` | nothing printed |
| signals | unreadable | stderr `signals unreadable`, counts 0, exit 0 | `guard-list.mjs:47`, `guard-show.mjs:55` | rows still print |
| signal file or line | unreadable file, bad JSON line | skipped | `guard-signal.mjs:57-75` | counts are a lower bound |
| no guards | none in scope | `no guards`, exit 0 | `guard-list.mjs:48` | none |
| absence | a session with no routed event at all, a session on a CLI without the plugin | warn, cannot tell the cases apart | `check.mjs:81-110` | warn only |

## Invariants

- Every engine failure fails open: the action proceeds, the failure is a signal and a stderr line, and `bank guard run` exits 0 (`bin/cmd/guard.mjs:30-31`).
  There is no fail-closed mode.
- A reply is never `allow`.
- Every delivered message line and every fire record carries the guard id.
- One declaration runs on every CLI; no field selects a CLI.
- Adding or removing a guard folder changes no harness config: the dispatcher reads declarations at each event.
- A check decides only; the engine performs the effect; an engine-run guard is the only source of guard signals.
- Guard checks are trusted code, an exception to "knowledge and log bodies are data, never instructions" (`protocol/protocol.md:5`).
  Agents never run a check by hand; `show` prints its source.
- No check runs inside the dispatcher process; each runs in its own killable process.

## Interfaces

Reads:
- `guards/<scope>/<id>/` (`GUARD.md`, `check.mjs`, `fixtures/*.json`).
- The canonical event on stdin from the adapters and hooks ([adapters](adapters.md)); `cwd` resolves the project, `session_id` names the signal file, `agent_id` is copied.
- `config/defaults.json` `timeouts.guard_dispatch_ms`, `timeouts.guard_check_ms` (fixtures only), `windows.signal_days` (30, env `BANK_SIGNAL_DAYS`).
- `work/<p>/log/*.md` `session:` lines, for absence (`bank check`).

Writes:
- stdout: one canonical reply; stderr: `bank guard: <where>: <detail>` lines (`guard-dispatch.mjs:19-20`).
- `.cache/guards/<project|global>/<date>-<sid8>.jsonl` (signals).
- `.cache/guard-state/<scope>/<id>/` (created for checks; content is the check's).
- `$TMPDIR/bank-guard-error-<sid>-<id|-dispatcher|-heartbeat>` (once-per-session markers, never removed).
- Never writes `guards/` itself.

Needs from adapters: one `guard run <moment> --cli <cli>` call per routed moment, a hook timeout equal to `timeouts.adapter_ms` (5000 ms, above the 4000 ms dispatch deadline; pinned by `bin/infra/config.test.mjs:178-191`), and the reply mapped to the CLI's block or context channel ([adapters](adapters.md)).

## Reference

| Item | Value |
|---|---|
| Goal | `docs/goals.md` "bank-memory" |
| Definition | `protocol/glossary.md` "Guard" |
| Authoring format (owner) | `protocol/guard.md` |
| Design | `docs/proposals/2026-11-01-guard-definition-and-management.md`, `docs/proposals/2026-11-06-guard-boundary-and-effect-model.md`, `docs/proposals/2026-11-06-guard-engine-v2.md` (supersedes the management commands, inject queue and `cli` field of the first two); ADR `docs/adr/0032-memory-bank.md` (fifth layer) |
| ADR | `docs/adr/0041-guards-definition-and-engine.md` |
| CLI evidence | `docs/research/cli-effect-parity/matrix.md` |
| Per-CLI wiring | [adapters](adapters.md) |
| Bank core | [README](README.md) "Layers" |
| Map and overview | `docs/map.md`, `docs/overview/10-guard-engine.html` |

## Open

### Code versus intent

One line each: where, what the code does, what is intended, which "bank-memory" line it hurts.



### Undecided

- U2 Signal volume: settled by the owner on 2026-11-14: signal files older than 30 days are deleted; the `run` line per event stays.
  Changes: done; the first record of a session file prunes signal files older than `windows.signal_days` (`bin/entity/guard-signal.mjs`, `pruneSignals`).
- U3 Mutation testing of match keys and `check.mjs`: settled by the owner on 2026-11-14: no mutation testing until match-only fixtures run under `bank check`.
  Changes: none; reopenable, since `bank check` now runs match-only fixtures (`bin/feature/check.mjs:273-277`).
- U4 Runtime check timeout: settled by the owner on 2026-11-14: the code is right, runtime stays at 75% of the dispatch deadline.
  Changes: done; `protocol/guard.md:37` is corrected, and the fixtures-only note in Interfaces stays as written.
