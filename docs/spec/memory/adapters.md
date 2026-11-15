# Memory: adapters

## Purpose

The adapters serve the goal in `docs/goals.md` section "bank-memory", mainly "Every platform", "Lean context" and "Used": they bring the bank into each session on Claude Code, opencode and pi, and record each session for curate.

## Terms

- **CLI**: one of Claude Code, opencode, pi.
- **Adapter**: the per-CLI wiring that maps a host event to one bank command and maps the reply back.
  Claude Code: plugin hooks in `hooks/hooks.json`.
  opencode: plugin `adapters/opencode/bank.js` (in-process, `setup(ctx)`).
  pi: extension `adapters/pi/bank.ts` (in-process, `pi.on(event)`).
- **Bank command**: `node bin/bank.mjs <command>`, one process per call; an adapter never imports `bin/` (`rules/HOOK_STANDARDS.md` rule 1).
  Payload and reply are Claude Code hook JSON; opencode and pi adapters translate.
- **Main session** and **child session**: a child is a Claude Code subagent (Agent tool, `SubagentStart`); an opencode session with `parentID` or in a process with `BANK_DISPATCH=1` (`adapters/opencode/bank.js:27,70`); a pi process with `--pstack-depth` >= 1 in argv (`adapters/pi/bank.ts:144-155`).
  A dispatched opencode session with no `parentID` is a **top-level worker**: treated as a child, and its guard payloads carry `top_level_worker: true` (`bank.js:70,75`).
- **Main inject**: the outputs of `context glossary`, `context protocol`, `context rules`, `context skills`, `context index`, `context works`, added to a main session's context at start.
- **Subagent inject**: the output of `context subagent --cli <cli>`: project rules (plus global rules on opencode and pi) and the project skill index, minus parts switched off by `bank context off --subagent` (`bin/feature/context.mjs:195-212`).
  Only the Claude Code form is capped (`context.mjs:204-208`).
- **Adapter deadline**: `timeouts.adapter_ms` in `config/defaults.json` (5000 ms, env `BANK_ADAPTER_TIMEOUT_MS`), the bound on each awaited opencode and pi call (`bank.js:13-28`, `bank.ts:18-31,113-128`).
- **Detached spawn**: a bank command started with `detached: true`, stdio ignored, `unref()`, never awaited (`bank.js:55-57`, `bank.ts:131-140`).
- **Fail open**: on any failure the host action proceeds unchanged and the session gets no bank context for that call.
  The one exception is the error line `bank: context <sub> failed: <msg>`, which a `context` command prints on stdout and the adapter injects (`bin/feature/context.mjs:247`).
- **Stub**: the file `work/<project>/log/<date>-<HHMM>-stub-<id>.md` that `log-stub` writes for a session, pointing at the session record and listing user excerpts, files and signals; its content is owned by `bin/feature/log-stub.mjs`.
- **Closed**, **fresh**: defined in [curator](curator.md) Terms.
- **End event**: a `hook_event_name` in `END_EVENTS`: `SessionEnd`, `pi SessionEnd`, `sweep`, `pi sweep` (`bin/feature/log-stub.mjs:28`).

## Steps

Every step names, per CLI, the host event and what runs, then **Input**, **Accepts**, and one failure table: Input | Rejects/failure | How (exit, message, skip) | Check owner | On failure (state left, what resumes, what the user sees).
Citations are against `main` at the time of writing; `oc` stands for `adapters/opencode/bank.js`, `pi` for `adapters/pi/bank.ts`.

Failures shared by every step:

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| `config/defaults.json` (opencode, pi) | missing, unparsable, or no `adapter_ms` (pi: or no `warn_tokens`) | one `bank: config:` stderr line per process; every later call returns `''` and spawns nothing | adapter (`oc:13-23`, `pi:18-30`) | broken checkout; the session runs with no bank; fixed by repairing the checkout and restarting the CLI |
| `config/defaults.json` (any CLI) | missing or unparsable when `bin/bank.mjs` starts | stderr message, exit 1 | `bin/bank.mjs:7-11`; Claude Code doc (https://code.claude.com/docs/en/hooks, opened this run): "Non-blocking error: your hook exits with any other code, or fails in some other way, such as not starting or printing invalid JSON. The action goes ahead, except for hooks whose failure blocks the action" | Claude Code shows a non-blocking hook error and goes on; opencode and pi log and return `''` |
| awaited call (opencode, pi) | spawn error, non-zero exit, timeout at the adapter deadline | stderr `bank: <message>`, result `''` | adapter (`oc:28`, `pi:113-128`) | fail open for that call; next event calls again |
| detached spawn | spawn throws or emits `error` | stderr `bank: <name>: <message>` | adapter (`oc:55-58,83-86,91-94,188-193`, `pi:131-140`) | job not run this time; next trigger retries |
| hook stdout (Claude Code) | over 10,000 chars | Claude Code saves it to a file and passes a 2,000-char preview (hooks doc "JSON output") | `cap()` keeps each capped output under `OUT_MAX` 10,000 (`bin/infra/fs.mjs:29-34`) | text past the cap is cut with `[truncated to output cap]` |

### 1. Install

- **Run by**: the user, `bank setup [--dry]` (`bin/feature/setup.mjs`).
- **Input**: the framework checkout, `$HOME`, `claude` on PATH, `~/.config/opencode`, `~/.pi`, `BANK_DEPENDENCY_FETCH`.
- **Accepts**:
  - Bank skeleton: when the bank dir is absent, `git init` with the global layer dirs and the work dir (`setup.mjs:121-129`); `~/.config/luna-bank/{framework,bank}` links and `~/.local/bin/bank` linked to `bin/bank.mjs`, with a PATH hint when `~/.local/bin` is not on PATH (`setup.mjs:130-136`).
  - Claude Code: skills linked into `skillsHome()` (`setup.mjs:144`), curate agents into `~/.claude/agents/` (`setup.mjs:147`), `~/.claude/rules/bank` linked to `rules/global/` of the bank (`setup.mjs:148`), plugin `luna-bank` installed, or updated when listed (`setup.mjs:150-161`).
  - opencode, only when `~/.config/opencode` exists: plugin link `plugins/memory-bank.js`, `agents/*.md` and curate agents, `commands/{handoff,log,overview,shot}.md` linked to the skills (`setup.mjs:163-173`).
  - opencode agent files: opencode drops an agent file whose `tools:` is a list string (Claude Code style) or that has no `mode`; the shared agents carry `mode: subagent` and no `tools:` (`agents/reviewer.md:6`, `agents/thinker.md:6`, `agents/implementer.md:5`, `agents/researcher.md:5`; curate agents `agent-skills/user-invoked/curate/agents/curate-*.md:6`).
    The fact rests on bank note `knowledge/global/opencode-v2.md:13` (probed on 2.x); no code in `bin/` or `adapters/` checks it.
  - opencode skills: a skill with `disable-model-invocation: true` is hidden from the model and loses its `/name`, so such skills reach the user as `commands/*.md` links (bank note `knowledge/global/opencode-v2.md:32`, probed on 2.0.26).
    The bank reads the same flag in `bin/entity/skill.mjs:114-115` to leave the skill out of the description budget (`skill.mjs:81`).
  - pi, only when `~/.pi` exists: `~/.pi/agent/extensions/bank.ts` linked to `adapters/pi/bank.ts`, user level only (`setup.mjs:175-178`; ADR 0038).
  - Git hooks: `post-checkout` and `post-merge` of `hooks/git/` linked into the checkout's hooks dir, `paths.git_hooks_dir` (env `BANK_GIT_HOOKS_DIR`) or the repo's own (`setup.mjs:179-184`).
  - Dependency skills: `9router-web-search` and `9router-web-fetch` downloaded into `skillsHome()` (`setup.mjs:186-212`, list in `bin/entity/dependency-skill.mjs:5-12`).
    Each prints `dependency skill <name>: <status>, overwritten: <bool>, source: <url>`; `overwritten` is true when the skill dir existed before the write (`bin/feature/dependency-install.mjs:40,97`).
    `BANK_DEPENDENCY_FETCH=off` skips the section, `fail` simulates a network failure (`setup.mjs:188-204`).
  - Final `check`: `bank check` runs when the bank exists; setup exits 1 on a conflict, a failed check or a failed dependency fetch (`setup.mjs:214-217`).
- **Live after**: `hooks/hooks.json` reaches Claude Code through the plugin cache, so a hook change needs `bank setup` again; `agent-skills/` links are live on merge (`CLAUDE.md`).

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| `claude` | not on PATH | prints `claude not found; run:` and the commands | `setup.mjs:159` | no plugin; Claude Code gets no hooks until the user runs them |
| `claude plugin ...` | non-zero exit | prints `bank setup: claude <args> failed`, counts a conflict | `setup.mjs:152-157` | setup exits 1; rerun after fixing |
| a link path | an existing entry that is not the wanted link | prints `conflict <path>`, never overwrites | `setup.mjs:113` | entry left as is; setup exits 1 |
| a link path | a dangling link whose target is under `agent-skills/` of the framework | removed and recreated, prints `relinked <path>` (`would relink` with `--dry`) | `setup.mjs:95-98,107-111` | link repaired; not a conflict |
| two framework skills | same name | prints `conflict`, exit 1 before any skill link | `setup.mjs:140-143` | nothing linked after the Core section; rename one skill |
| dependency skill | an entry that is neither a dir nor a link | status `conflict`, never overwritten | `bin/feature/dependency-install.mjs:41-44` | setup exits 1 |
| dependency skill | download fails, a valid copy exists | status `preserved` with a warning; the old copy stays | `dependency-install.mjs:100-108` | setup goes on, exit code unchanged |
| dependency skill | download fails, no valid copy | status `failed` with the error | `dependency-install.mjs:109-118` | setup exits 1; rerun with network |
| `bank check` | any failed check | check output | `setup.mjs:216-217` | setup exits 1 |
| `~/.config/opencode`, `~/.pi` | absent | section skipped, no message | `setup.mjs:164,175` | that CLI has no bank until setup runs after the CLI is installed |

### 2. Session start: main inject

| CLI | Event | What runs |
|---|---|---|
| Claude Code | `SessionStart` matcher `startup\|clear\|compact` | `context glossary`, `context protocol`, `context index` (`hooks/hooks.json:4-20`) |
| Claude Code | `SessionStart` matcher `startup\|resume\|clear\|compact` | `context rules`, `context works`, `context skills` (`hooks.json:21-37`) |
| opencode | `session.hook('context')`, first call per session | the six outputs in order glossary, protocol, `rules --global`, skills, index, works, run in parallel, joined, cached per session, pushed to `e.system` on every call (`oc:76-104`) |
| pi | `before_agent_start`, first run per session | the same six, cached per session, appended to the returned `systemPrompt` on every run (`pi:169-185`) |

- **Input**: cwd of the session (opencode: the session's directory from `session.get`, `oc:64-73`; pi and Claude Code: the process cwd), the bank, the context switch file.
- **Accepts**:
  - Each output is one bounded block; what each prints and its bound:

| Command | Prints | Bound |
|---|---|---|
| `context glossary` | `protocol/glossary.md` with resolved paths | `cap()` |
| `context protocol` | `protocol/protocol.md` with resolved paths | `cap()` |
| `context rules` | `# Bank rules: ...` then project rule bodies; `--global` adds `rules/global/*` first | `cap()` without `--global`; `--global` uncapped (`context.mjs:241`) |
| `context skills` | `# SKILLS: ...` then one line per project skill (`SKILL_DESC_MAX` 250 chars per description) | `SKILLS_MAX` 40 lines and under 9,000 chars (`context.mjs:153-169`) |
| `context index` | `# INDEX: ...` then notes of `knowledge/global/` and `knowledge/<project>/` | `INDEX_MAX` 120 lines; over it, one line per scope (`context.mjs:142-150`) |
| `context works` | `# Bank works: ...`: claimed item, uncurated count, one curate notice line (ready over failed over skipped), backlog list, cleanup block | `BACKLOG_MAX` 30 items, `CLEANUP_MAX` 10 lines, then `cap()` (`context.mjs:100-127`) |

  - The curate notice line of `context works` (`context.mjs:64-78`), one line, first match wins:
    - `curate run <id> ready (<age>)` followed by ` - run /curate review - background curate paused` (`READY_NOTICE_TAIL`, `bin/entity/run-state.mjs:71`); with two or more ready runs, `<n> curate runs ready (projects <list>)` and the same tail.
    - `bg curate failed: <step> (<age> ago)`.
    - `bg curate skipped: <reason> (<age> ago)`, shown only within 24 h of the skip (`SKIP_NOTICE_MS`, `context.mjs:64`).
    - A run or skip of another project adds the suffix ` (project <p>)` (`context.mjs:72`); `<age>` is minutes under 1 h, hours under 1 day, else days (`context.mjs:66`).
  - Claude Code loads `rules/global/*` natively through `~/.claude/rules/bank`, so its `context rules` prints project rules only; opencode and pi pass `--global` (`oc:99`, `pi:178`).
  - `resume` re-runs only rules, works and skills on Claude Code (`hooks.json:5,22`).
  - The `fork` source (a session started with `--fork-session`, hooks doc "SessionStart") matches no entry, so it runs none of steps 2 and 3 (`hooks.json:5,22,39`; Open AD10).
  - opencode and pi drop empty outputs and any output starting with `bank: no bank at ` (`oc:101`, `pi:180`).
  - A child session gets the subagent inject instead (step 4); opencode and pi run it here in place of the six (`oc:99`, `pi:176-178`).

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| bank dir | missing | `context rules` prints the `NO_BANK` line, exit 0; glossary, protocol, works print nothing (`context.mjs:236-237`); index and skills print nothing | `bin/feature/context.mjs:236-237` | Claude Code: the `NO_BANK` line reaches the model (Open AD7); opencode and pi: filtered, nothing injected |
| a layer switched off | `bank context off <name>` | prints nothing, exit 0 | `context.mjs:235` | applies at the next session start, `/clear` or `/compact` |
| unknown subcommand | not a context layer | usage on stderr, exit 0 | `context.mjs:231-233` | nothing injected |
| any error while building | exception | one line `bank: context <sub> failed: <msg>` on stdout, exit 0 | `context.mjs:247` | that line is injected in place of the block: the one case where fail open still adds text |
| opencode session lookup | `session.get` throws or has no directory | stderr `bank: session dir:`; uses `ctx.location.directory` or `process.cwd()`, treats the session as main, does not cache | `oc:64-73,102` | the next `context` call looks up again and recomputes |
| Claude Code session source `fork` | no `SessionStart` matcher lists it | no hook runs | `hooks.json:5,22,39` | the forked session gets no main inject and no background job (Open AD10) |
| pi cache | none: computed on the first run, kept for the session | `session_start` clears it (`pi:163`) | adapter | a new session recomputes; compaction does not (Open AD5) |

- **Not checked**: the total size of the main inject at load time; `bank check` warns only (Interfaces).

### 3. Session start: background jobs

| CLI | Event | What runs |
|---|---|---|
| Claude Code | `SessionStart` all four matchers | `skills-sync --hook` (a plain hook command, not `async`: Claude Code waits for it, `hooks.json:43`); `log-sweep --bg`, `backlog sync --bg`, `audit snapshot --due --bg`, `curate-bg --quiet \|\| true` (`hooks.json:38-61`) |
| opencode | plugin `setup` | `log-sweep --bg` (`oc:54-58`) |
| opencode | first `context` call, once the session lookup succeeded | `backlog sync --bg` in the session dir (`oc:82-86`); `curate-bg --quiet` and `audit snapshot --due --bg` once per main session id (`oc:88-101`); `skills-sync` main session only, awaited, output discarded (`oc:98-100`); the others are detached |
| pi | `session_start` | `backlog sync --bg`; main session only: `log-sweep --bg`, `audit snapshot --due --bg`, `curate-bg --quiet` (`pi:162-168`) |
| pi | `resources_discover` | returns `skillPaths`: `<checkout>/agent-skills`, `skillsHome()`, `<bank>/skills/global` when it exists; no `skills-sync` (`pi:278-282`) |

- **Input**: cwd, the bank, the skills dirs.
- **Accepts**:
  - `skills-sync --hook` links each `skills/global/<name>` into the skills dir and, in a git checkout of a project with `skills/<project>/`, into `<checkout>/.claude/skills/` with a `info/exclude` line per name; it prints `created`, `relinked`, `conflict`, `removed` lines on stderr and, when the checkout holds a project link, `{"hookSpecificOutput":{"hookEventName":"SessionStart","reloadSkills":true}}` on stdout (`bin/cmd/skills-sync.mjs:10-19`, `bin/feature/skills-sync.mjs:14-78`).
    `reloadSkills` makes Claude Code re-scan skills after the SessionStart hooks (hooks doc "SessionStart" output).
  - `log-sweep --bg` re-spawns itself detached and returns at once; the sweep replays idle Claude Code and pi sessions whose end hook never ran through the stub writer as an end event (`bin/cmd/log-sweep.mjs:10-19`, `bin/feature/log-sweep.mjs:88-116`).
  - The sweep picks a session when all hold (`bin/feature/log-sweep.mjs:16-19,98-103`):
    - Its transcript has been idle longer than `windows.transcript_fresh_ms` (2 h; the file mtime serves only this gate).
    - It is not in the seen ledger `.cache/sweep-seen` at its current mtime.
    - It has no stub yet, or its stub's `closed:` plus 5 s (`CLOSED_TOLERANCE`, `bin/entity/log-list.mjs:15`) is before the last transcript record timestamp, so a resumed session is reopened.
    - Its transcript changed within `windows.sweep_days` (7); at most `windows.sweep_cap_sessions` (20) per run, oldest first.
    - A session that yields no record goes into the seen ledger by mtime (`log-sweep.mjs:104-112`).
    - The sources are fixed to Claude Code and pi (`log-sweep.mjs:91`).
  - `curate-bg --quiet` is specified in [curator](curator.md) step 1.
- `audit snapshot --due --bg` checks the newest `snapshot` row of the audit history against `audit.snapshot_days` and, when due, spawns a detached `audit snapshot` that takes the lock `.cache/audit/bg.lock`; it always exits 0 and prints nothing (`bin/feature/audit-snapshot.mjs`). Parity: all three CLIs, main session only on opencode and pi; Claude Code runs it in every session start like `curate-bg`, and a fresh history makes the extra runs no-ops.
  - `backlog sync --bg` is specified in [README](README.md).

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| a skills link | entry exists and is not ours | `conflict <path>` on stderr; entry untouched | `skills-sync.mjs:29,34` | the bank skill is not linked; user sees the line only in the hook log |
| a link of ours | target gone | link removed, `removed <path>` | `skills-sync.mjs:17-20` | none |
| any error in a scope | exception | swallowed; exit 0 | `skills-sync.mjs:35-37,76` | that scope is skipped this session |
| sweep lock | held, younger than `timeouts.sweep_lock_stale_ms` (600 s) | sweep exits without writing | `log-sweep.mjs:75-86` | next session start sweeps |
| sweep error | exception | stderr `bank: log-sweep:`, exit 0 | `bin/cmd/log-sweep.mjs:18` | next session start sweeps |
| opencode sessions | no `list()` in `bin/source/opencode.mjs` | never swept | source module | an opencode session without end stays unclosed (Open AD2) |
| opencode lookup failed | session dir unknown | `backlog sync` and `curate-bg` not spawned this call | `oc:82,88` | spawned on the first later call whose lookup succeeds; `curate-bg` at most once per session id (`oc:62,88-89`) |

### 4. Subagent start

| CLI | Event | What runs |
|---|---|---|
| Claude Code | `SubagentStart` | `context subagent --cli claude` (timeout 10 s), then `guard run subagent-start --cli claude` (timeout 5 s) (`hooks.json:94-113`) |
| opencode | first `context` call of a child session | `context subagent --cli opencode` in place of the six (`oc:99`); `guard run subagent-start --cli opencode` once per child `sessionID`, context pushed to `e.system` (`oc:108-116`) |
| pi | `before_agent_start` in a child process | `context subagent --cli pi` in place of the six (`pi:176-178`); no subagent-start guard |

- **Input**: cwd, the subagent switch set, the guard payload (step 5 shape) with `agent_id` and `agent_type` on opencode.
- **Accepts**:
  - Claude Code: project rules and skills as `hookSpecificOutput.additionalContext` JSON; global rules reach the subagent through `~/.claude/rules/bank`.
  - opencode and pi: plain text, rules with global.
  - Works, glossary, protocol and index never go to a child (`context.mjs:179,195-212`).
- **Guards**: behaviour per moment is in [guards](guards.md) "Moments"; this spec owns only where the call is wired.

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| `--cli` | missing or not in `CLIS` | usage on stderr, exit 0 | `context.mjs:197` | no inject |
| bank | missing | nothing printed, exit 0 | `context.mjs:198` | no inject |
| text | Claude Code text at or over `OUT_MAX` | drops skills, then caps rules; one stderr warning | `context.mjs:204-208` | subagent gets rules only |
| any error | exception | Claude Code: stderr only (stdout stays empty or JSON); opencode, pi: one stdout line | `context.mjs:210` | no inject on Claude Code; the error line on opencode and pi |
| pi child marker | pi gives a child no marker other than pstack's `--pstack-depth` | a child started another way runs as a main session | `pi:144-155` | it gets the main inject, writes stubs and starts background jobs |

### 5. Prompt submit

| CLI | Event | What runs |
|---|---|---|
| Claude Code | `UserPromptSubmit` | `context-check`; `guard run prompt-submit --cli claude` (timeout 5 s) (`hooks.json:114-132`) |
| opencode | `session.hook('prompt')` | `guard run prompt-submit --cli opencode`; block throws, inject appends to `e.prompt.text` (`oc:120-132`) |
| pi | `input`, source `interactive` or `rpc` only | `guard run prompt-submit --cli pi`; block notifies the user and returns `{action:'handled'}`, inject returns `transform` (`pi:247-258`; pi `types.d.ts:917,922`) |

- **Input**: hook JSON with `session_id`, `cwd`, `prompt`; Claude Code adds `transcript_path`.
- **Accepts**: `context-check` on `UserPromptSubmit` counts user turns per session and, every `context.turn_nudge_turns` (10) turns with no work log written since session start, adds a log nudge; it also warns when the context reaches `context.warn_tokens` (step 8) (`bin/feature/context-check.mjs:14-28,42-63`).

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| hook JSON | not JSON | `context-check` returns, no output | `context-check.mjs:31` | prompt goes on |
| `context-check` entry | runs longer than the `UserPromptSubmit` default of 30 s (no `timeout` set at `hooks.json:117-121`) | hooks doc "Defaults: 600 for `command` ... Claude Code lowers the `command` ... default to 30 on `UserPromptSubmit`" (https://code.claude.com/docs/en/hooks, opened this run) | host | the host cancels the command; the prompt goes on |
| prompt (opencode) | empty or not a string | handler returns | `oc:124` | prompt goes on |
| guard reply | empty, not JSON, timeout, crash | verdict `none` | `oc:43-47,131`, `pi:78-100` | fail open, prompt goes on |
| guard block (opencode) | reply `deny` or `block` | the adapter throws | `oc:129` | prompt dropped; what the user sees is Undocumented here, the recorded limit is in [guards](guards.md) "Recorded CLI limits" |
| guard block (pi) | reply `deny` or `block` | `ctx.ui.notify` when `ctx.hasUI`, returns `handled` | `pi:104,254` | prompt dropped; no notice without a UI |
| pi source `extension` | prompt from an extension | not guarded | `pi:249` | goes on unguarded |

### 6. Before tool

| CLI | Event | What runs |
|---|---|---|
| Claude Code | `PreToolUse` | matcher `Bash`: `git-guard`; matcher `Agent`: `agent-isolation`; all tools: `guard run before-tool --cli claude` (timeout 5 s); three separate entries (`hooks.json:154-182`) |
| opencode | `tool.hook('execute.before')` | `git-guard` (bash or shell tool only) and `guard run before-tool --cli opencode` in parallel; `git-guard` deny wins; a block throws and is cached for `permission.hook('evaluate')`, which sets `effect='deny'` on the matching call (`oc:138-158,173-180`) |
| pi | `tool_call` | `git-guard` (bash only) and `guard run before-tool --cli pi` in parallel; `git-guard` deny wins; block returns `{block:true, reason}` (`pi:288-306`) |

- **Input**: hook JSON `{tool_name, tool_input, cwd}` plus `session_id` and, on an opencode child, `agent_id`, `agent_type`, `top_level_worker`.
  Tool names are canonical: `shell` or `bash` is `Bash`, others first letter upper-cased (`oc:39`, `pi:72`); opencode input keys become snake case, pi `path` becomes `file_path` (`oc:40`, `pi:74-75`).
- **Accepts**:
  - `git-guard` denies `git checkout`/`switch` to another branch in the main checkout and `git push` on a branch whose PR is merged with none open; on `git worktree add -b <b>` with no claiming item it adds a reminder, not a deny; deny is `hookSpecificOutput.permissionDecision = 'deny'` (`bin/feature/git-guard.mjs:13-71`).
  - `agent-isolation` (Claude Code only) answers `updatedInput` without `isolation` when the Agent call carries `tool_input.isolation` and names a read-only or implementer type or a brief naming `.worktrees/` (`bin/feature/agent-isolation.mjs:9-21`, `isolation` test at `:13`).
  - A reply never says `allow` (`rules/HOOK_STANDARDS.md` rule 5).

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| hook JSON | not JSON, not Bash, no command | `git-guard` returns, no output | `git-guard.mjs:14-15` | tool runs |
| git or `gh` call | error or timeout | treated as unknown, no deny | `git-guard.mjs:19-22,37,49-50` | tool runs |
| any `git-guard` error | exception | stderr `bank: git-guard:`, exit 0 | `bin/cmd/git-guard.mjs:7` | tool runs |
| bash command (opencode, pi) | empty | handler returns, no call | `oc:142`, `pi:294` | tool runs |
| pi session id | missing | guard dispatcher not called; `git-guard` still runs | `pi:296-298` | tool runs unless `git-guard` denies |
| opencode throw | the `execute.before` throw may not stop the call (Undocumented) | `permission.hook('evaluate')` denies the call matching tool and resource | `oc:155,173-180` | call denied with the guard text |
| any adapter error | exception | logged, handler returns `undefined`; pi never throws, since pi blocks a call whose `tool_call` handler throws (`/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/core/agent-session.js:340-344`, opened this run) | `oc:157`, `pi:287,305` | tool runs |

### 7. After tool

| CLI | Event | What runs |
|---|---|---|
| Claude Code | `PostToolUse` (fires after a successful call only, hooks doc event table) | `guard run after-tool --cli claude` (timeout 5 s) (`hooks.json:143-153`) |
| opencode | `tool.hook('execute.after')` | `guard run after-tool --cli opencode`; context pushed as `{type:'text'}` to `e.result.content` (`oc:160-171`) |
| pi | `tool_result` | `guard run after-tool --cli pi` with `tool_response`; context or block reason appended as one text block (`pi:261-273`) |

- **Input**: step 6 payload; pi adds `tool_response` (`pi:268`); opencode sends none (Open AD4).

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| failed call (opencode) | `result.metadata.exit` a nonzero number (shell tool only) | skipped | `oc:49,162` | no after-tool guard |
| failed call (pi) | `isError` true | skipped | `pi:263` | no after-tool guard |
| result content | not an array | skipped | `oc:162`, `pi:263` | no after-tool guard |
| guard reply or adapter error | any | fail open, logged | `oc:170`, `pi:272` | result unchanged |

### 8. Turn end: context check

| CLI | Event | What runs |
|---|---|---|
| Claude Code | `UserPromptSubmit` and `Stop` | `context-check` reads the transcript tail (`hooks.json:114-142`) |
| opencode | `session.step.ended`, then `session.execution.succeeded` | the first keeps tokens (input + cache read + cache write); the second runs `context-check` with `{tokens}` until a warning is stored, main session only (`oc:207-214`) |
| pi | `agent_settled` | when `ctx.getContextUsage().tokens` reaches the threshold and no warning is stored, runs `context-check` with `{tokens}`, in a main or a child process (`pi:191-204`) |

- **Input**: Claude Code: `transcript_path`, `session_id`, `stop_hook_active`; opencode and pi: `tokens`.
- **Accepts**:
  - Warns when tokens reach `context.warn_tokens` (185000, env `BANK_CTX_WARN_TOKENS`) with `Context <k>k tokens. Write bank log, then ask user to run /handoff and /clear.`, prefixed `context-check: ` on opencode (`context-check.mjs:45-50`).
  - Claude Code reads the last main-chain assistant usage; a `compact_boundary` line ends the scan with its `postTokens`; usage older than the last PreCompact stamp is ignored (`context-check.mjs:53-63`).
  - On `Stop` it warns only inside a hook loop (`stop_hook_active`) and once per session (`context-check.mjs:44`).
  - opencode and pi store the warning and add it to the system prompt on every later call until compaction (`oc:105-106,213`, `pi:171,183,203`).

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| hook JSON | not JSON; no tokens and no transcript or session | returns, no output | `context-check.mjs:31,44` | no warning this turn |
| transcript | unreadable | exception caught, stderr `bank: context-check:`, exit 0 | `bin/cmd/context-check.mjs:7` | no warning this turn |
| reply (opencode, pi) | not JSON | ignored | `oc:211`, `pi:201` | no warning; retried next turn |
| opencode child | child session | not checked | `oc:210` | no warning |
| pi child | child process (`--pstack-depth` >= 1) | the handler has no child check, so a child is checked and stores a warning | `pi:191-204`; compare `oc:210` (Open AD11) | the child's system prompt gets the main session's log-and-handoff warning |
| opencode `run --standalone` | tokens kept in server memory only | lost between processes | `oc:62` | no warning across separate runs |

### 9. Compact

| CLI | Event | What runs |
|---|---|---|
| Claude Code | `PreCompact` | `log-stub` and `context-check` in one entry; `guard run pre-compact --cli claude` (timeout 5 s) (`hooks.json:71-93`); afterwards `SessionStart` matcher `compact` re-runs the main inject (step 2) |
| opencode | `session.hook('compaction')` | clears the stored warning, tokens and cached main inject; detached `log-stub` with `opencode compaction`, main session only (`oc:195-199,183-194`) |
| pi | `session_before_compact` and `session_compact` | each clears the stored warning and spawns detached `log-stub` with `pi compaction` (main session, session file known) (`pi:223-229`); `session_before_compact` then runs `guard run pre-compact --cli pi` and returns `{cancel:true}` on block unless `reason` is `overflow` (`pi:231-242`; pi `types.d.ts:607,1138`) |

- **Input**: `{session_id, cwd, hook_event_name}` plus `transcript_path` (Claude Code, pi).
- **Accepts**:
  - `log-stub` at compaction writes or rewrites the stub without `closed:` (not an end event) (`log-stub.mjs:220,237`).
  - `context-check` on `PreCompact` resets the once-per-session mark, stamps the compaction start and prints a plain-stdout note telling the summary to leave out the stale context warning (`context-check.mjs:41`); Claude Code uses `PreCompact` stdout as summary instructions (hooks doc "PreCompact").
  - pi keeps the cached main inject across compaction (Open AD5).
- **Guard**: opencode pre-compact is not routed (`UNROUTED`, `bin/entity/guard.mjs:11`); limits in [guards](guards.md).

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| stub write | step 10 failure rows | as step 10 | `bin/feature/log-stub.mjs:34` | as step 10 |
| pi session file | absent (ephemeral session) | no stub | `pi:227` | none |
| pi handler error | exception | logged, returns `undefined` | `pi:241` | compaction goes on |

### 10. Session end

| CLI | Event | What runs |
|---|---|---|
| Claude Code | `SessionEnd` (any `reason`: `clear`, `resume`, `logout`, `prompt_input_exit`, `other`; hooks doc matcher table) | `log-stub; sync --bg` in one command, timeout 10 s (`hooks.json:60-69`) |
| opencode | none: no session end hook is wired | detached `log-stub` with `opencode session.execution.succeeded` at every turn end, main session only (`oc:183-194,215`); no `sync` |
| pi | `session_shutdown` (reason `quit`, `reload`, `new`, `resume`, `fork`; pi `types.d.ts:636-639`: the doc comment names "quit, reload, or session replacement"; `new`, `resume` and `fork` replace the session, `reload` does not) | detached `log-stub` with `pi SessionEnd`, then detached `sync --bg`, spawned in that order, main session with a session file only (`pi:211-217`) |

- **Input**: `{session_id, cwd, hook_event_name}` plus `transcript_path` (Claude Code; pi from `ctx.sessionManager.getSessionFile()`, pi `session-manager.d.ts:247`).
- **Accepts**:
  - `log-stub` picks the source: pi when `hook_event_name` starts with `pi`, Claude Code when `transcript_path` is set, opencode for a `ses_` id with no transcript (`bin/source/pi.mjs:45`, `claude.mjs:64`, `opencode.mjs:36`); opencode records come from `opencode session export <id>` into a temp file (`opencode.mjs:11-17`).
  - It writes `work/<project>/log/<date>-<HHMM>-stub-<id>.md` through a temp file and `rename` (`log-stub.mjs:246-247`); the stub content (frontmatter, user excerpts, files, signals) is owned by `bin/feature/log-stub.mjs` and read by [curator](curator.md).
  - On every run it stamps `session:` and `cwd:` on each log the session wrote, so an opencode log, which never gets an end event, carries its session id after the first turn end.
    A log the session only matched by heading is stamped at the end event only; a closed log keeps its mtime when stamped (`log-stub.mjs:222-236`).
    A run that would change nothing leaves the file and its mtime untouched.
  - On an end event it sets `closed: <last record timestamp>` on the stub and on every log the session wrote with Write or Edit, and writes `signals:` at one or more tool errors (`log-stub.mjs:226,233,243`).
  - opencode writes `signals:` on every run (`bin/source/opencode.mjs:39`, read at `log-stub.mjs:233`); its stubs and logs are closed only by `/log final` through `bank log-close <file>`.
  - `sync --bg` re-spawns `sync` detached and returns after 50 ms (`bin/cmd/sync.mjs:11-17`); what `sync` commits and pushes is specified in [README](README.md) "Who writes what".

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| hook JSON | not JSON | returns, no stub | `log-stub.mjs:35` | none |
| bank | missing | returns, no stub | `log-stub.mjs:36` | none |
| cwd | not in a project (removed cwd resolves to its nearest existing ancestor in a git repo) | returns, no stub | `log-stub.mjs:37-39,45-50` | none |
| cwd under a temp dir while the bank is not | test or eval session | returns, no stub | `log-stub.mjs:41` | none |
| session id | not `[\w-]{8,}` or no source applies | returns, no stub | `log-stub.mjs:212-214` | none |
| transcript | read ok but no user text | returns, no stub | `log-stub.mjs:219` | none |
| Claude Code transcript | unreadable | the read gives no records, so no user text | `bin/source/claude.mjs:6,60-62`, `log-stub.mjs:219` | no stub; the session is not recorded |
| opencode export, pi transcript | unreadable, export fails | pointer-only stub (records `null`) | `bin/source/opencode.mjs:17`, `bin/source/pi.mjs:17`, `log-stub.mjs:218-219` | an unpaired stub is noise for curate |
| any `log-stub` error | exception | stderr `bank: log-stub:`, exit 0 | `bin/cmd/log-stub.mjs:7` | no stub this run; the next run or the sweep writes it |
| Claude Code process | killed | `SessionEnd` never runs | host | the sweep closes it later (step 3) |
| Claude Code hook | over 10 s | host cancels the command | `hooks.json:66` | `sync --bg` may not start; the next session end syncs |
| pi session file | absent | no stub, no sync | `pi:213` | none |
| pi process | SIGKILL | `session_shutdown` never runs | host (ADR 0038) | the sweep closes it later |
| opencode | no end event | stub never closed by the adapter; no sync | adapter | `/log final` closes; another CLI's sync commits the bank (Open AD1) |

## Parity

One row per bank command a hook or adapter calls; cells start with `done:`, `gap:` or `n/a:` (checked by `bin/map.test.mjs:557`).

| Command | Claude Code | opencode | pi |
|---|---|---|---|
| `agent-isolation` | done: PreToolUse (Agent) | n/a: Claude Agent tool isolation field has no counterpart | n/a: Claude Agent tool isolation field has no counterpart |
| `backlog sync` | done: SessionStart | done: context hook | done: session_start |
| `context glossary` | done: SessionStart | done: context hook | done: before_agent_start |
| `context index` | done: SessionStart | done: context hook | done: before_agent_start |
| `context protocol` | done: SessionStart | done: context hook | done: before_agent_start |
| `context rules` | done: SessionStart | done: context hook (--global) | done: before_agent_start (--global) |
| `context skills` | done: SessionStart | done: context hook | done: before_agent_start |
| `context subagent` | done: SubagentStart | done: context hook (child or dispatched) | done: before_agent_start (pstack child) |
| `context works` | done: SessionStart | done: context hook | done: before_agent_start |
| `context-check` | done: UserPromptSubmit, Stop, PreCompact | done: session.step.ended / turn end | done: agent_settled |
| `audit` | done: SessionStart (`audit snapshot --due --bg`) | done: context hook, main session only | done: session_start, main session only |
| `curate-bg` | done: SessionStart | done: context hook | done: session_start |
| `git-guard` | done: PreToolUse (Bash) | done: tool.hook('execute.before') | done: tool_call |
| `guard run` | done: UserPromptSubmit, PreToolUse, PostToolUse, PreCompact, SubagentStart | done: prompt, execute.before, execute.after, context (pre-compact unrouted) | done: input, tool_call, tool_result, session_before_compact (subagent-start unrouted) |
| `log-stub` | done: SessionEnd, PreCompact | done: turn end, compaction | done: session_shutdown, session_before_compact, session_compact |
| `log-sweep` | done: SessionStart | done: setup (sweeps Claude/pi only) | done: session_start |
| `skills-sync` | done: SessionStart | done: context hook | n/a: pi serves skills via resources_discover |
| `sync` | done: SessionEnd | gap: opencode does not sync | done: session_shutdown |

## Invariants

- Every bank command a hook or adapter calls exits 0 at runtime; only a broken checkout (`config/defaults.json`) exits 1 (`bin/bank.mjs:7-11`, `rules/HOOK_STANDARDS.md` rule 6).
- Every adapter path fails open: no bank failure blocks a prompt, tool call, compaction or session end; only a guard or `git-guard` deny reply blocks.
- No Claude Code hook sets `onFailure: "block"` (`hooks/hooks.json`).
- Each check that can deny runs as its own Claude Code entry or its own parallel adapter call (`HOOK_STANDARDS.md` rule 5).
- A main session gets the main inject once per session start (Claude Code: per `SessionStart` matcher), and again after compaction on Claude Code and opencode (`hooks.json:5,22`, `oc:197`); pi keeps its cache (Open AD5).
  A child gets the subagent inject only.
- A child session writes no stub and starts no `curate-bg` or `log-sweep` on opencode and pi; Claude Code folds subagent records into the parent's stub (`bin/source/claude.mjs:11-13`).
- Detached jobs never delay the session: `log-sweep`, `backlog sync`, `curate-bg`, `sync` and opencode and pi `log-stub` are spawned detached and never awaited.
- No adapter writes bank files itself; every bank write goes through a bank command.
- Context output is bounded per command (step 2 table) except `rules --global` and `context subagent` on opencode and pi (`bin/feature/context.mjs:201,209`, cap only at `:204-208` for Claude Code).

## Interfaces

Reads from bank-memory core ([README](README.md)):
- `rules/global/`, `rules/<project>/`, `knowledge/` INDEX, `skills/<scope>/`, `work/<project>/backlog/`, `work/<project>/log/`, `.cache/curate/` (notice line), `protocol/glossary.md`, `protocol/protocol.md`, the context switch file.
- Bank location: `$MEMORY_BANK`, else `~/.config/luna-bank/bank` (link by `bank setup`), else `~/bank` (`bin/infra/roots.mjs:11-13`; pi mirrors it in `pi:37-40`).

Writes to bank-memory:
- Stubs and `closed:` on logs in `work/<project>/log/` (`log-stub`), `.cache/sweep-seen` and `.cache/sweep.lock` (`log-sweep`), a git commit and push of the bank (`sync`).
- Links in the CLI skills dirs and `<checkout>/.claude/skills/` (`skills-sync`), and the CLI install links (`bank setup`).

Guards ([guards](guards.md)):
- Adapters deliver the five moments; the cell map, payload fields, reply rules and recorded CLI limits are owned by `guards.md` "Terms", "Moments" and "Recorded CLI limits".

Curator ([curator](curator.md)):
- Needs a session-start call of `curate-bg --quiet` on each CLI (step 3) and stubs with `closed:` at end events (step 10).

Size checks:
- `bank check` warns when a capped context output passes 9,000 chars and fails at 10,000; it warns when rules + index + skills pass 20,000 chars (works excluded) (`bin/feature/context.mjs:21`; owner [README](README.md) "Session start").

CLI facts this spec relies on:
- Claude Code: https://code.claude.com/docs/en/hooks (opened this run): `SessionStart` matchers `startup`, `resume`, `clear`, `compact`, `fork` (matcher table row: "how the session started"); output cap 10,000 chars; `SessionEnd` reasons; `reloadSkills`; `PreCompact` stdout as summary instructions; exit codes other than 0 and 2 are non-blocking (sentence quoted at the shared failure table); `PostToolUse` after success only; default command timeout 600 s, lowered to 30 s on `UserPromptSubmit` (quoted at step 5; the table row of common fields).
- pi 1.4.0: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/types.d.ts` (opened this run): `session_before_compact` `reason` (607), `session_shutdown` `reason` (639), `agent_settled` (802), `input` sources and results (917,922), `before_agent_start` `systemPrompt` result (1128), `cancel` (1138), `resources_discover` `skillPaths` (559), `exec` (1280).
- opencode: event and hook names (`session.execution.succeeded`, `session.step.ended`, `execute.before`, `execute.after`, `compaction`, `evaluate`) appear in the installed 2.2.6 binary strings (checked this run); their behaviour rests on bank note `knowledge/global/harness-hook-events.md` (source: 2.1.0 binary) and adapter probes dated in `oc` comments.

## Reference

| Item | Value |
|---|---|
| Goal | `docs/goals.md` "bank-memory" ("Every platform", "Lean context", "Used") |
| Decisions | ADR `docs/adr/0038-pi-coding-agent-adapter.md`; `docs/proposals/2026-11-11-hook-standards.md`; `docs/proposals/2026-11-10-agent-isolation-hook.md` |
| Standards | `rules/HOOK_STANDARDS.md` |
| Map | `docs/map.md`; `docs/overview/04-adapter-parity.html`, `13-opencode-context-load.html`, `14-claude-context-load.html` |
| Adapter tests | `adapters/opencode/bank.test.mjs`, `adapters/pi/bank.test.mjs`, fixtures in `adapters/*/fixtures/` recorded with `BANK_DUMP_EVENTS=<dir>` |
| Config | `config/defaults.json`: `timeouts.adapter_ms`, `context.warn_tokens`, `context.turn_nudge_turns`, `timeouts.sweep_lock_stale_ms`, `windows.sweep_days`, `windows.sweep_cap_sessions`, `timeouts.opencode_ms`, `paths.memory_bank`, `paths.dump_events_dir`; shell-level `BANK_FRAMEWORK` (default `~/.config/luna-bank/framework`) |
| Package pin | pi: `@earendil-works/pi-coding-agent` (the npm names `pi` and `@mariozechner/pi` are unrelated, ADR 0038) |
| Live tests | opencode with `-m 9router/role-fast` only |

## Open

### Code versus intent

One line each: where, what the code does, what was intended, which `docs/goals.md` "bank-memory" line it works against.

- AD1 `adapters/opencode/bank.js:183-199,215`, `bin/feature/log-stub.mjs:28`: opencode has no end event wired, so its stubs and logs never get `closed:` from the adapter and the bank is never synced from opencode; intent: opencode wires `location.shutdown` as its end event, sending an end event to `log-stub` and then `sync --bg`, after a live probe confirms it fires and that `opencode session export` still works there (owner, U1) (Every platform).
- AD2 `bin/source/opencode.mjs:1-40`, `bin/feature/log-sweep.mjs:91`: the opencode source has no `list()` and the sweep's sources are hardcoded to Claude Code and pi, so `log-sweep` never records an opencode session; intent: a session whose end never ran is recorded on every CLI (Every platform).
- AD3 `bin/feature/context-check.mjs:42`, `adapters/opencode/bank.js:211`, `adapters/pi/bank.ts:198-199`: the 10-turn log nudge runs only on `UserPromptSubmit`, so opencode (`opencode`) and pi (`pi`, called only above the token threshold) never get it; intent: the nudge holds on all three CLIs (Every platform).
- AD4 `adapters/opencode/bank.js:167`: the opencode after-tool payload has no `tool_response`, while Claude Code and pi (`adapters/pi/bank.ts:268`) send it; no guard reads it yet (the match keys read `file_path`, `path`, `notebook_path`, `command`, `content`, `new_string`, `edits` and `prompt`, `bin/entity/guard-match.mjs:11,15,20`), so the payload differs without effect today; intent: one payload shape on every CLI so a future guard on the response behaves the same (Every platform).
- AD5 `adapters/pi/bank.ts:159,223-229`: pi keeps the cached main inject across compaction, while Claude Code re-runs it at `compact` (`hooks/hooks.json:5,22`) and opencode drops its cache (`adapters/opencode/bank.js:197`); the claimed item and backlog stay as of session start; intent: compaction refreshes the main inject on every CLI (Every platform).
- AD6 `adapters/pi/bank.ts:194-198`: the pi adapter compares tokens to `context.warn_tokens` itself before calling `context-check`, a second owner of that rule outside `bin/` (`rules/HOOK_STANDARDS.md` rule 1), which is also why AD3 cannot reach pi; intent: the bank command alone decides (Every platform).
- AD7 `bin/feature/context.mjs:236`: with no bank, `context rules` prints the `NO_BANK` terminal notice on stdout, which Claude Code adds to the model context, while opencode and pi filter it (`adapters/opencode/bank.js:25,101`, `adapters/pi/bank.ts:180`); intent: no bank text reaches the model when there is no bank (Lean context, Every platform).
- AD8 `bin/feature/context.mjs:201,209,241`, `bin/infra/fs.mjs:29`: on opencode and pi `rules --global` and `context subagent` are uncapped (only the Claude Code subagent inject is capped, `context.mjs:204-208`) and no step bounds the total main inject at load time; `bank check` only warns; intent: the context loaded at session start stays within one warning ceiling over the whole load, as decided in [README](README.md) Undecided 2 (Lean context).
- AD9 `adapters/pi/bank.ts:211-217`, `types.d.ts:636-639`: a `reload` shutdown (the runtime restarts; `new`, `resume` and `fork` replace the session) is sent as `pi SessionEnd`, so if the session goes on it gets `closed:` early and runs `sync`; the next stub run or the sweep reopens it when a newer record exists (`bin/feature/log-stub.mjs:235-236`, `bin/feature/log-sweep.mjs:19`); intent: `closed:` marks a session that ended (Used, through curate freshness).
- AD10 `hooks/hooks.json:5,22,39`: no `SessionStart` matcher lists the Claude Code `fork` source, which the hooks doc lists, so a forked session gets no main inject, no `skills-sync`, no `curate-bg` and no `log-sweep` until its next `startup`, `clear` or `compact`; intent: a forked session loads the bank like any main session (Every platform, Used).
- AD11 `adapters/pi/bank.ts:191-204`, `adapters/opencode/bank.js:210`: the pi `agent_settled` handler has no child check, while opencode skips children, so a pi child stores a context warning meant for the main session and its system prompt gets it; intent: only a main session is warned (Lean context, Every platform).
- AD12 `docs/spec/memory/README.md:56`, `bin/entity/stub.mjs:81-83,112-118`: the README Stub row lists the field names only, and `adapters.md` points to `bin/feature/log-stub.mjs` as the owner of the content (Terms, step 10), so no spec holds the format (the user excerpt count, the files caps, the signals rule); intent: the README File formats section holds the stub content format (fields, user excerpts, files sections, signals) and `adapters.md` cites it (owner, U3) (Used, Lean context).

### Undocumented

No doc or source opened this run settles these; each needs a live probe before it is relied on.

- Whether Claude Code keeps the earlier `SessionStart` context on `resume`, where only rules, works and skills re-run.
- Whether opencode 2.2.6 (installed) keeps the hook semantics probed on 2.0.26 and 2.1.0 (throw blocks in `execute.before`, `result.metadata.exit`, `ctx.event.subscribe()` as an async iterable).
- Whether hooks in one Claude Code entry run in parallel (bank note `knowledge/global/claude-code-sessionstart-hooks-parallel.md` only).
- Whether every pi child session carries `--pstack-depth` (a pstack convention, no pi doc).
- Whether pi keeps the session id and the session file on `reload` (AD9).
- What opencode shows the user when the `prompt` hook throws (guards.md records `UnexpectedStatus: 500`, source `docs/research/cli-effect-parity/matrix.md:38`, not opened this run), and whether a throw in `execute.before` stops the call (step 6 row).
- Claude Code auto-compact: the smoke covers manual `/compact` only ([guards](guards.md) "Recorded CLI limits").

### Undecided

- U1. How should opencode sessions sync the bank and close their stubs: settled by the owner on 2026-11-14: wire opencode `location.shutdown` as the end event, sending an end event to `log-stub` and then `sync --bg`, after a live probe confirms it fires and the export works there.
  Not `session.deleted`: its export fails (`oc:181-182`) and would leave a pointer-only stub.
  Changes: AD1 intent updated; the probe comes first.
- U2. Main inject ceiling: settled with bank core Undecided 2 ([README](README.md) Undecided 2).
- U3. Stub content format: settled by the owner on 2026-11-14: the format lives in [README](README.md) "File formats".
  Changes: new item AD12; the Stub row in README File formats holds fields, excerpts, files sections and signals, and Terms and step 10 here point to it.
