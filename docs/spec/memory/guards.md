# Memory: guards

## Purpose

Guards serve the goal in `docs/goals.md` section "bank-memory", mainly "Followed", also "No repeated mistakes" and "Every platform": a declared check runs on an event of the agent's work and blocks the action or puts its message in the agent's context, so a required behaviour holds without the agent recalling it.

## Terms

- **Guard**: definition and its three conditions in `protocol/glossary.md` "Guard"; witness defined there.
- **Bank guard**: a guard declared in the bank under `guards/<scope>/<id>/`; the subject of this spec.
  **Framework guard**: a check shipped in the framework code (`git-guard`, the `context-check` checks), changed by PR; its behaviour is in [adapters](adapters.md) steps "6. Before tool" and "8. Turn end: context check".
- **Guard folder**: `guards/<scope>/<id>/` holding `GUARD.md` (required), `check.mjs` (optional), `fixtures/` (optional); scope by folder as for rules (`protocol/glossary.md` "Scope").
  A dot-named scope or id folder is skipped, and a folder without `GUARD.md` is skipped (`bin/entity/guard.mjs:24,29-33`).
- **Declaration**: the `GUARD.md` frontmatter; the body is the **message**.
  Format owner: `protocol/guard.md`.
  Lint requires all seven fields: `id`, `behaviour`, `fact`, `source`, `created`, `event`, `effect` (`REQUIRED`, `bin/entity/guard-lint.mjs:8`).
  The dispatcher reads only `event`, `effect` and the match keys (`bin/feature/guard-dispatch.mjs:49,53,88`).
- **Version**: first 8 hex chars of the sha256 of `GUARD.md` with CRLF normalised (`declVersion`, `bin/entity/guard.mjs:22`); any edit makes a new version.
- **Id**: a slug (`GUARD_ID_RE`), at most 60 chars, equal to its folder name (`bin/entity/guard.mjs:16-17`, `bin/entity/guard-lint.mjs:47-52`).
- **Match keys**: `match-tool` (tool name), `match-path` (glob), `match-command` (regex), `match-content` (regex); no other `match*` key is valid (`MATCH_KEYS`, `bin/entity/guard.mjs:18`).
  Keys AND with each other, values inside one key are any-of, an empty key is absent (`bin/entity/guard-match.mjs:44-51`).
  `match-path` tests the tool's `file_path`, `path` or `notebook_path`, as given and relative to `cwd` (`guard-match.mjs:13-16,25-31`).
  It tests absolute paths, so a path outside the bank differs per machine (`guard-match.mjs:25-31`).
  `match-command` tests `tool_input.command`; `match-content` tests `content`, `new_string`, each `edits[].new_string` and `prompt` (`guard-match.mjs:17-21,32-39`).
  Regexes take no flags; a regex that throws at match time counts as no match (`guard-match.mjs:49`).
- **Check**: `check.mjs`, contract in `protocol/guard.md` "check.mjs(event, ctx)": it returns `boolean` or `{fire, detail?}` and performs nothing; the engine performs the effect.
- **Fact reading**: a guard has at least one match key or a check; with both, the match keys run first as a prefilter.
- **Effect**: `block` or `inject`, exactly one per guard (`EFFECTS`, `bin/entity/guard.mjs:19`); no other effect is valid for a guard.
- **Canonical event**: Claude Code hook JSON with Claude Code tool names (opencode `shell` arrives as `Bash`); adapters translate to and from it ([adapters](adapters.md)).
  Hooks fire in Claude Code subagents, and their input carries `agent_id` (`protocol/guard.md:57`).
- **Signal**: one JSON line `{ts, guard, version, kind, effect?, result?, agent_id?, detail?}` with kind `run`, `fire`, `error` or `dispatcher` (`bin/entity/guard-signal.mjs:11,19-30`); `detail` is clipped to 200 chars (`guard-signal.mjs:13,17`).
  `result` is `changed`, `unchanged` or `failed` (`guard-signal.mjs:12,23`); `list` and `show` count it per fire (`bin/entity/guard-view.mjs:21-24`).
  A dispatcher-level record has `guard: '-'`.
  A fire record names the guard and effect, never the fact's value.
  The effects `snapshot`, `fix` and `rewrite` are legacy: the engine routes none of them, and only `list` and `show` read them, as fires the agent never sees (`guard-view.mjs:2,23`, `guard-signal.mjs:12,23`, `guard-list.mjs:20,30`, `guard-show.mjs:32`).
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
  On pi it is shown to the user only when a UI exists, and the adapter never sends it to the model (`adapters/pi/bank.ts:104,254`; `docs/research/cli-effect-parity/matrix.md:38`; `protocol/guard.md:53` says `works` for pi and disagrees).
- A pre-compact block reason never reaches the model (`matrix.md:35`).
- opencode pre-compact block is not routed: a throw kills the run (`matrix.md:35`).
- pi pre-compact block on `overflow` is not routed (`adapters/pi/bank.ts:238`).
- pi subagent-start inject is not routed: pi gives a child session no marker (probed 2026-11-07).
- pi sends no `agent_id`, so a guard that reads it never fires on pi (`protocol/guard.md` "CLI limits").
- after-tool inject skips failed calls on pi and opencode; opencode recognises failure on the shell tool only ([adapters](adapters.md)).
- Claude Code auto-compact block is unverified; the smoke covers manual `/compact` only (`matrix.md:70-71`).
- pi without a UI (`-p`) shows no failure notice; the signal still records the error (`adapters/pi/bank.ts:104`).
- opencode shows the failure notice as a synthetic message in the session (`ctx.session.synthetic`, description `bank guard`); the plugin API has no toast, and plugin stderr reaches neither `opencode run` output nor the TUI (probed 2026-11-14 on 2.2.6, `adapters/opencode/bank.js:64-68`). The model also reads the message.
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
  Fixtures run only in `bank check` (`bin/feature/check.mjs:270-272`), not in `checkData()`, which setup, serve and curate commit use (`bin/feature/curate/commit.mjs:119`, `bin/feature/serve.mjs:92`).
- **Rejects and failures**:

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| `GUARD.md` | no frontmatter; a required field missing or falsy | error `missing frontmatter` or `missing frontmatter field '<k>'`; `bank check` exit 1 | `guard-lint.mjs:43-44`, `bin/entity/note.mjs:16` | guard unchanged; at run time it fails open with `unreadable` or runs on what parses (step 3) |
| `source` | not a witness: empty, a `CORRECTS` line, neither `user order` nor a `Lessons:`/`Failures:` line with a quote | error `source is not a witness (<why>)` | `guard-lint.mjs:11-37,45` | runtime ignores `source`; the guard still runs |
| `id` | differs from folder, not a slug, over 60 chars | error | `guard-lint.mjs:47-52` | runtime keys signals by folder name, not by `id` |
| `created` | not `YYYY-MM-DD` | error | `guard-lint.mjs:53` | absence check skips the guard (step 6) |
| `event` | empty list; unknown name | error | `guard-lint.mjs:55-61` | a guard with no known moment is never targeted and nothing is recorded (`guard-dispatch.mjs:88`) |
| `effect` | empty list; unknown name; more than one effect | error | `guard-lint.mjs:55-60,62-63` | runtime records `unknown-effect` (step 3) |
| match keys | unknown `match*` key; invalid regex | error | `guard-lint.mjs:65-70` | runtime records `bad-regex:<key>` |
| fact reading | no match key and no `check.mjs` | error `neither a match key nor check.mjs` | `guard-lint.mjs:71` | runtime records `check` (decide error `no-fact-reading`; `guard-dispatch.mjs:66`, `guard-check.mjs:85`) |
| (event, effect) | pair outside `CELLS` | error `<event> <effect> is not a routed cell` | `guard-lint.mjs:73-77` | runtime records a quiet `not-a-cell` |
| (event, effect) | pair in `UNROUTED` | warn `... is not routed on <cli>` | `guard-lint.mjs:78` | the guard does not run on that CLI |
| `cli` key | present | warn `cli is ignored` | `guard-lint.mjs:80` | one declaration runs on every CLI |
| body | empty, or over 2000 chars (`GUARD_BODY_MAX`) | error | `guard-lint.mjs:82-84` | no runtime cap; the full body is delivered |
| `check.mjs`, `fixtures/*.json` | secret pattern on a line | error `<path>:<line>: possible secret (<name>)` | `bin/feature/check.mjs:184-188` | file unchanged |
| fixtures (guards with `check.mjs` only) | none; a file not JSON or not `{expect: fire\|pass, event}`; decision error or mismatch; no `fire` or no `pass` fixture | error `fixtures failed: <names>` incl. `no-fixtures`, `missing-fire`, `missing-pass` | `bin/feature/guard-check.mjs:104-131`, `check.mjs:271-277` | fixtures run with a temp state dir, removed after (`guard-check.mjs:109,119,127`) |

- **Not checked**: fixtures of a guard without `check.mjs` (GD4); fixture file names and `env` value types (GD5); guards outside the scope filter (GD1); id uniqueness across scopes (GD2).

### 2. Dispatcher entry

- **Run by**: an adapter, once per event of a routed moment, as `bank guard run <moment> --cli <claude|opencode|pi>` with the canonical event on stdin ([adapters](adapters.md)).
- **Input**: argv, stdin JSON.
- **Accepts**: a moment in `CELLS`, a CLI in `CLIS`, and a JSON object (`bin/cmd/guard.mjs:21-28`, `bin/feature/guard-dispatch.mjs:106-108`).
  `session_id` missing reads as `unknown` (`guard-dispatch.mjs:109`).
- **Rejects and failures**:

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| argv | moment or `--cli` missing | exit 0, no output | `bin/cmd/guard.mjs:24` | fail open, nothing recorded |
| stdin | not JSON, or not an object | exit 0, no output | `guard.mjs:25-26,30` | fail open, nothing recorded |
| moment, CLI | outside `CELLS` or `CLIS` (a stale plugin calling `turn-end`) | no reply, exit 0 | `guard-dispatch.mjs:108` | fail open, nothing recorded |
| any | uncaught throw | stderr `bank guard: dispatcher: crash: <msg>`, exit 0 | `guard-dispatch.mjs:110`, `guard.mjs:30-31` | fail open |
| dispatcher process | fails to start, or exceeds `timeouts.adapter_ms` (5000 ms, env `BANK_ADAPTER_TIMEOUT_MS`, `config/defaults.json:16`) | no reply, nothing recorded | adapter or host | fail open; detected only by the absence check (step 6, GD8) |

`bank guard` with another sub prints the usage and exits 2; a sub that throws exits 1 (`guard.mjs:39-47`).

### 3. Target and decide

- **Run by**: `dispatch()` (`bin/feature/guard-dispatch.mjs:83-104`).
- **Input**: every guard folder in every scope (`readGuards`, `bin/entity/guard.mjs:26-42`), the event.
- **Accepts**: a guard is targeted when its `event` lists the moment, or when its frontmatter did not parse (`guard-dispatch.mjs:88`).
  With no targeted guard the dispatcher writes nothing and replies nothing (`guard-dispatch.mjs:89`).
  Each targeted guard writes a `run` signal, then is checked in order: readable, one known effect, effect in the moment's cell, valid regexes, match prefilter, then the check (`guard-dispatch.mjs:45-70`).
  All targeted guards run in parallel under one dispatch deadline of `timeouts.guard_dispatch_ms` (4000 ms, env `BANK_GUARD_DISPATCH_TIMEOUT_MS`) (`guard-dispatch.mjs:76,94`, `bin/feature/guard-limits.mjs:7,16-19`).
  A check runs in a detached child node process with the event on stdin, its stdout and stderr discarded, its result read from fd 3, and `ctx.state.dir` = `.cache/guard-state/<scope>/<id>/` (`guard-dispatch.mjs:57-64`, `bin/feature/guard-check.mjs:22-61`).
  Its timeout is 75% of the dispatch deadline, 3000 ms by default (`guard-dispatch.mjs:75`) (GD3).
  A guard with match keys and no `check.mjs` fires on a prefilter hit (`guard-check.mjs:85`).
  A fire carries the body, plus a newline and the check's `detail` (redacted, one line, 200 chars) when given (`guard-dispatch.mjs:37-43`, `guard-check.mjs:38,70`).
- **Rejects and failures**: every row fails open for that guard only; the error signal is the `detail` shown; the user notice is step 4.

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| `guards/` | read throws | `dispatcher` signal `read-declarations`, stderr line, no reply | `guard-dispatch.mjs:85-86` | every guard fails open for this event |
| `GUARD.md` | unreadable file or no frontmatter | `error` `unreadable` | `bin/entity/guard.mjs:35-36`, `guard-dispatch.mjs:48` | guard skipped on every moment |
| `effect` | not exactly one known effect | `error` `unknown-effect` | `guard-dispatch.mjs:49-50` | guard skipped |
| (moment, effect) | not a cell | `error` `not-a-cell`, quiet: never in the user notice | `guard-dispatch.mjs:32,52` | guard skipped; only stderr and `bank check` tell |
| match regex | invalid | `error` `bad-regex:<key>` | `guard-dispatch.mjs:53-54`, `bin/entity/guard-match.mjs:53-60` | guard skipped |
| event | prefilter miss | no fire, no error | `guard-dispatch.mjs:55` | counted as a run |
| state dir | mkdir fails | stderr `state-dir: <msg>`; check runs with `ctx.state.dir` `''` | `guard-dispatch.mjs:58-64` | check decides without state |
| `check.mjs` | absent with no match keys | `error` `check` (decide error `no-fact-reading`) | `guard-check.mjs:85`, `guard-dispatch.mjs:66` | guard skipped |
| `check.mjs` | spawn fails; load error; no default export; throws; exits without a result | `error` `check` | `guard-check.mjs:86-96` | guard skipped |
| `check.mjs` | runs past its timeout | process group SIGKILLed; `error` `check` | `guard-check.mjs:55-58,88` | guard skipped; state files may be half-written |
| `check.mjs` | returns neither boolean nor `{fire: boolean, detail?: string}` | `error` `check` (`bad-return`) | `guard-check.mjs:65-68` | guard skipped |
| guard step | throws | `error` `crash`, stderr line | `guard-dispatch.mjs:69` | guard skipped |
| all guards | dispatch deadline passes | `dispatcher` signal `timeout`, stderr line, no reply; later records dropped | `guard-dispatch.mjs:94-98,103` | every guard fails open for this event, fires already decided included (GD6) |
| flow | throws | `dispatcher` signal `crash`, stderr line, no reply | `guard-dispatch.mjs:99-102` | every guard fails open |

The specific decide error kind (`timeout`, `exit:<n>`, ...) is not recorded: the signal, the user notice and stderr say only `check` (`guard-dispatch.mjs:66`), so `bank guard show` cannot tell the kinds apart (GD10).
Only `spawn` and `throw` log through `dlog` (`guard-check.mjs:87,99`).

### 4. Reply

- **Run by**: `composeReply()` (`bin/feature/guard-reply.mjs:19-39`), then `flow()` (`guard-dispatch.mjs:72-81`).
- **Input**: the fires of this event, the per-guard errors.
- **Accepts**: one reply per event.
  Block wins over inject: with any block fire, every message, block lines first, goes into one block reason; each line is `<id>: <message>`, or `<id>: blocked` for an empty block message (`guard-reply.mjs:8,14-17,24-25`).
  before-tool block replies `hookSpecificOutput.permissionDecision: "deny"` with the reason; another moment's block replies `{decision: "block", reason}`; inject only replies `hookSpecificOutput.additionalContext` (`guard-reply.mjs:28-34`).
  The reply is never `allow`.
  A guard's first non-quiet error in a session adds `systemMessage` `guard <id>: <detail> (failed open; later errors are recorded only)`; "first" is a marker file `bank-guard-error-<sid>-<id>` in the OS temp dir (`guard-dispatch.mjs:79-80`, `bin/feature/guard-limits.mjs:11-14`).
  The reply is printed on stdout as one JSON line; exit is always 0 (`bin/cmd/guard.mjs:28-31`).
- **Rejects and failures**:

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| fires | an entry without id or with an effect outside the cell | dropped from the reply | `guard-reply.mjs:13,23` | that fire is recorded but not delivered |
| composer | throws | no reply | `guard-reply.mjs:36-38` | fail open |
| error marker | temp dir not writable, or `session_id` empty after sanitising | no notice | `guard-limits.mjs:12-13` | error recorded only |
| adapter | reply lost on the way (timeout, parse error) | per adapter ([adapters](adapters.md)) | adapter | fail open; the marker is already claimed, so that error is never told (GD7a) |

### 5. Record signals

- **Run by**: `appendSignal()` (`bin/entity/guard-signal.mjs:32-43`) from the dispatcher.
- **Input**: one record, project of the event's `cwd` (`bin/infra/git.mjs:15-19`), `session_id`.
- **Accepts**: a well-formed record is appended to `<bank>/.cache/guards/<project>/<local date>-<sid8>.jsonl`; an unresolved or invalid project name writes to `.cache/guards/global/` (`guard-signal.mjs:15,36`).
  Records carry `agent_id` when the event has one (`guard-dispatch.mjs:25`).
  An unresolved project adds one `dispatcher` record `no-project` per dispatch (`guard-dispatch.mjs:30`).
  Fire records are written after the reply is composed (`guard-dispatch.mjs:78`).
  `.cache/` is gitignored, so signals are per machine and never synced.
- **Rejects and failures**:

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| record | not an object, no guard, unknown kind | not written | `guard-signal.mjs:19-23,33` | counts miss it |
| bank | missing | not written | `guard-signal.mjs:34` | counts miss it |
| file | mkdir or append fails | not written, no message | `guard-signal.mjs:37-42` | counts are a lower bound |
| dispatch | already answered (deadline passed) | later records dropped | `guard-dispatch.mjs:29,103` | runs and fires after the deadline are not counted |

### 6. Read: list, show, absence

- **Run by**: `bank guard list [--scope s] [--json]`, `bank guard show <id> [--scope s]`, `bank ui` `GET /api/guards`, and `bank check` for absence.
- **Input**: all guard folders; signals from `.cache/guards/*/` and the legacy `work/*/guards/` files (`readSignals`, `bin/entity/guard-signal.mjs:45-63`).
- **Accepts**: `list` prints one row per guard: id, scope, effect, runs, fires, errors, last fire date, behaviour (60 chars) (`bin/feature/guard-list.mjs:10,14-35`).
  `show` prints id, scope, behaviour, witness, event, fact, effect, `agent sees fire` (`no` for a legacy effect, else `yes`), created, version, fixture count, counts for all versions and per version, the message, and the `check.mjs` source labelled trusted (`bin/feature/guard-show.mjs:21-42`; the `agent sees fire` line is `guard-show.mjs:32`).
  Counts tally signals by guard id across all scopes, from the `.cache/guards/` files on this machine and the legacy `work/*/guards/` files (`bin/entity/guard-view.mjs:14-28`).
  Absence: for each in-scope guard whose `event` has `before-tool` and whose `created` is a date, each session log of an in-scope project dated on or after `created` with no signal file ending `-<sid8>.jsonl` counts as missing (`bin/feature/check.mjs:95-99`); `bank check` warns `no dispatcher record in <n> session(s) since <created>` (`check.mjs:81-107,168`).
- **Rejects and failures**:

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| args | unknown flag; `show` with no id | usage on stderr, exit 2 | `guard-list.mjs:42`, `guard-show.mjs:49-51` | nothing printed |
| bank | missing | stderr no-bank message, exit 2 | `guard-list.mjs:45`, `guard-show.mjs:53` | nothing printed |
| id | unknown; in several scopes without `--scope` | stderr message, exit 2 | `guard-show.mjs:55-56` | nothing printed |
| signals | unreadable | stderr `signals unreadable`, counts 0, exit 0 | `guard-list.mjs:48`, `guard-show.mjs:58` | rows still print |
| signal file or line | unreadable file, bad JSON line | skipped | `guard-signal.mjs:48-56` | counts are a lower bound |
| no guards | none in scope | `no guards`, exit 0 | `guard-list.mjs:49` | none |
| absence | a session with no before-tool event, a session on a CLI without the plugin | warn, cannot tell the cases apart | `check.mjs:80-107` | warn only (GD8) |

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
- `config/defaults.json` `timeouts.guard_dispatch_ms`, `timeouts.guard_check_ms` (fixtures only, GD3).
- `work/<p>/log/*.md` `session:` lines, for absence (`bank check`).

Writes:
- stdout: one canonical reply; stderr: `bank guard: <where>: <detail>` lines (`guard-dispatch.mjs:19-20`).
- `.cache/guards/<project|global>/<date>-<sid8>.jsonl` (signals).
- `.cache/guard-state/<scope>/<id>/` (created for checks; content is the check's).
- `$TMPDIR/bank-guard-error-<sid>-<id>` (first-error markers, never removed).
- Never writes `guards/` itself.

Needs from adapters: one `guard run <moment> --cli <cli>` call per routed moment, a hook timeout equal to `timeouts.adapter_ms` (5000 ms, above the 4000 ms dispatch deadline; pinned by `bin/infra/config.test.mjs:169-178`), and the reply mapped to the CLI's block or context channel ([adapters](adapters.md)).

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

- GD1 `bin/feature/guard-dispatch.mjs:88`, `bin/entity/guard.mjs:26-41`: the dispatcher runs guards of every scope in every project, while `bank check` lints only `global` plus the current project (`bin/feature/check.mjs:149`); intent: a `<project>` guard runs only in that project, as scope means for rules (Followed: a block fires where its behaviour is not required, costing a user step).
- GD2 `bin/entity/guard-lint.mjs:47-52`, `bin/entity/guard-view.mjs:14`: nothing checks that an id is unique across scopes, and signals are keyed by id alone, so two same-id guards merge their counts; intent: one id namespace across scopes (Followed: counts cannot show which guard held).
- GD3 `bin/feature/guard-dispatch.mjs:75`, `bin/feature/guard-check.mjs:78`, `protocol/guard.md:37`: code (`guard-dispatch.mjs:75`, `guard-check.mjs:78`) and `protocol/guard.md:37` disagree on the runtime check timeout; the code runs a check for 75% of the dispatch deadline (3000 ms) and applies `timeouts.guard_check_ms` (2000 ms, `BANK_GUARD_CHECK_TIMEOUT_MS`) to fixtures only, while the doc says that variable bounds a check; intent: the code is right (runtime check at 75% of the dispatch deadline); `protocol/guard.md:37` is corrected to say so and to name `BANK_GUARD_CHECK_TIMEOUT_MS` as the fixtures bound (owner, U4) (Followed: the documented bound is not the applied one).
- GD4 `bin/feature/check.mjs:273`: fixtures run only for guards with `check.mjs`, so a match-only guard's regex is never tested against its fixtures; intent: every guard has a failing and a normal fixture that `bank check` runs (`protocol/guard.md:87`) (Followed: a wrong regex never fires, unnoticed).
- GD5 `bin/feature/guard-check.mjs:107,117-119`: fixture file names and `env` value types are not checked, unlike `protocol/guard.md:88`; intent: the lint enforces both (Followed).
- GD6 `bin/feature/guard-dispatch.mjs:94-98`: when the dispatch deadline passes, the whole event fails open with no notice to the user, including blocks already decided, and the dispatcher-level failures (`timeout`, `crash`, `read-declarations`) go only to stderr and signals; intent: the user is told once per session that guards failed open (Followed: a required block silently does not hold).
- GD7a `bin/feature/guard-limits.mjs:11-14`, `bin/feature/guard-dispatch.mjs:79`: the first-error marker is claimed before the reply is delivered, so a reply lost on the way consumes the notice; intent: a lost reply does not consume the user's one notice (Followed).
- GD8 `bin/feature/check.mjs:81-107`: absence covers before-tool guards only, and a session with no tool call, or one on a CLI that never routes guards, reads as a missing dispatcher; intent: the dispatcher writes one `dispatcher` heartbeat record per session even with no targeted guard, and absence reads that record on every event, so a dispatcher that cannot start is detected without false warnings (owner, U1) (Followed).
- GD9 `bin/entity/guard.mjs:33`: a guard folder with no `GUARD.md` (a misnamed `guard.md` on a case-sensitive disk) is skipped silently by the dispatcher and by `bank check`; intent: `bank check` reports a guard folder it cannot read (Followed).

- GD10 `bin/feature/guard-dispatch.mjs:66`, `bin/feature/guard-check.mjs:87,99`: a failed check is recorded as `check` whatever the cause, and the user notice names no cause; intent: the recorded detail names the error kind (`timeout`, `exit:<n>`, `bad-return`, ...) (Followed: the user cannot tell a slow check from a broken one).
- GD11 `bin/entity/guard-signal.mjs`: signal files in `.cache/guards/` are never pruned; intent: files older than 30 days are deleted (owner, U2) (Lean context).

### Undecided

- U1 Dispatcher absence: settled by the owner on 2026-11-14: the dispatcher writes one `dispatcher` heartbeat record per session, and absence reads it.
  Changes: GD8 intent updated; the check reads the heartbeat instead of a before-tool guard's `run` record.
- U2 Signal volume: settled by the owner on 2026-11-14: signal files older than 30 days are deleted; the `run` line per event stays.
  Today nothing prunes `.cache/guards/` (`bin/entity/guard-signal.mjs`); on 2026-11-14 it held 53 files, 8.8 MB, from two days (cmd `find`, `du`); the fix is GD11.
- U3 Mutation testing of match keys and `check.mjs`: settled by the owner on 2026-11-14: no mutation testing until GD4 is fixed.
  Changes: none; reopen after GD4, since match-only fixtures do not run yet.
- U4 Runtime check timeout (GD3): settled by the owner on 2026-11-14: the code is right, runtime stays at 75% of the dispatch deadline.
  Changes: GD3 intent updated; `protocol/guard.md:37` is corrected, and the fixtures-only note in Interfaces stays as written.
