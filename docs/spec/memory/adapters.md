# Memory: adapters

## Purpose

The adapters serve the goal in `docs/goals.md` section "bank-memory", mainly "Every platform", "Lean context" and "Used": they bring the bank into each session on Claude Code and opencode, and record each session for curate.

## Terms

- **CLI**: one of Claude Code, opencode.
- **Adapter**: the per-CLI wiring that maps a host event to one bank command and maps the reply back.
  Claude Code: plugin hooks in `hooks/hooks.json`.
  opencode: plugin `adapters/opencode/bank.js` (in-process, `setup(ctx)`).
- **Bank command**: `node bin/bank.mjs <command>`, one process per call; an adapter never imports `bin/` (`docs/policies/hook-standards.md` rule 1).
  Payload and reply are Claude Code hook JSON; the opencode adapter translates.
- **Main session** and **child session**: a child is a Claude Code subagent (Agent tool, `SubagentStart`); an opencode session with `parentID` or in a process with `BANK_DISPATCH=1` (`adapters/opencode/bank.js:25,70`).
  A dispatched opencode session with no `parentID` is a **top-level worker**: treated as a child, and its guard payloads carry `top_level_worker: true` (`bank.js:70,75`).
- **Main inject**: the outputs of `context glossary`, `context protocol`, `context rules`, `context skills`, `context index`, `context works`, added to a main session's context at start.
- **Subagent inject**: the output of `context subagent --cli <cli>`: project rules (plus global rules on opencode) and the project skill index, minus parts switched off by `bank context off --subagent` (`bin/feature/context.mjs:204-221`).
  Only the Claude Code form is capped (`context.mjs:214-217`).
- **Adapter deadline**: `timeouts.adapter_ms` in `config/defaults.json` (5000 ms, env `BANK_ADAPTER_TIMEOUT_MS`), the bound on each awaited opencode call (`bank.js:13-26`).
- **Detached spawn**: a bank command started with `detached: true`, stdio ignored, `unref()`, never awaited (`bank.js:53-56`).
- **Fail open**: on any failure the host action proceeds unchanged and the session gets no bank context for that call.
  The one exception is the error line `bank: context <sub> failed: <msg>`, which a `context` command prints on stdout and the adapter injects (`bin/feature/context.mjs:256`).
- **Stub**: the file `work/<project>/log/<date>-<HHMM>-stub-<id>.md` that `log-stub` writes for a session, pointing at the session record and listing user excerpts, files and signals; its content format is in [README](README.md) "File formats".
- **Closed**, **fresh**: defined in [curator](curator.md) Terms.
- **End event**: a `hook_event_name` in `END_EVENTS`: `SessionEnd`, `opencode SessionEnd`, `sweep`, `opencode sweep` (`bin/feature/log-stub.mjs:30`).

## Steps

Every step names, per CLI, the host event and what runs, then **Input**, **Accepts**, and one failure table: Input | Rejects/failure | How (exit, message, skip) | Check owner | On failure (state left, what resumes, what the user sees).
Citations are against `main` at the time of writing; `oc` stands for `adapters/opencode/bank.js`.

Failures shared by every step:

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| `config/defaults.json` (opencode) | missing, unparsable, or no `adapter_ms` | one `bank: config:` stderr line per process; every later call returns `''` and spawns nothing | adapter (`oc:13-23`) | broken checkout; the session runs with no bank; fixed by repairing the checkout and restarting the CLI |
| `config/defaults.json` (any CLI) | missing or unparsable when `bin/bank.mjs` starts | stderr message, exit 1 | `bin/bank.mjs:7-11`; Claude Code doc (https://code.claude.com/docs/en/hooks, opened this run): "Non-blocking error: your hook exits with any other code, or fails in some other way, such as not starting or printing invalid JSON. The action goes ahead, except for hooks whose failure blocks the action" | Claude Code shows a non-blocking hook error and goes on; opencode logs and returns `''` |
| awaited call (opencode) | spawn error, non-zero exit, timeout at the adapter deadline | stderr `bank: <message>`, result `''` | adapter (`oc:26`) | fail open for that call; next event calls again |
| detached spawn | spawn throws or emits `error` | stderr `bank: <name>: <message>` | adapter (`oc:52-56,82-86,90-94,191-196`) | job not run this time; next trigger retries |
| guard reply (opencode) | carries `systemMessage` (a guard failed open) | stderr `bank: guard: <message>` only; nothing goes into the session or to the model, since opencode has no user-only channel (owner, 2026-11-15) | adapter (`oc:61-62`) | fail open; the guard signals hold the record ([guards](guards.md) "Recorded CLI limits") |
| hook stdout (Claude Code) | over 10,000 chars | Claude Code saves it to a file and passes a 2,000-char preview (hooks doc "JSON output") | `cap()` keeps each capped output under `OUT_MAX` 10,000 (`bin/infra/fs.mjs:29-34`) | text past the cap is cut with `[truncated to output cap]` |

### 1. Install

- **Run by**: the user, `bank setup [--dry]` (`bin/feature/setup.mjs`).
- **Input**: the framework checkout, `$HOME`, `claude` and `agy` on PATH, `~/.config/opencode`, `~/.gemini`, `BANK_DEPENDENCY_FETCH`.
- **Accepts**:
  - Bank skeleton: when the bank dir is absent, `git init` with the global layer dirs and the work dir (`setup.mjs:126-135`); `~/.config/luna-bank/{framework,bank}` links and `~/.local/bin/bank` linked to `bin/bank.mjs`, with a PATH hint when `~/.local/bin` is not on PATH (`setup.mjs:137-144`).
  - Claude Code: skills linked into `skillsHome()` (`setup.mjs:173`), archived/dangling links cleaned (`setup.mjs:174`), curate agents into `~/.claude/agents/` (`setup.mjs:177`), `~/.claude/rules/bank` linked to `rules/global/` of the bank (`setup.mjs:178`), plugin `luna-bank` installed, or updated when listed (`setup.mjs:547-555`).
  - pstack pin (`pstackPinStep()`, `setup.mjs:436-463`): reads and validates `pstack/version` (`versionProblems()`, strict semver); preflights the pinned `v<version>` source before any CLI mutation or playbook linking (reusing the local Claude install only when already pinned at `version` with `check-playbooks.mjs`, else shallow-cloning `https://github.com/michael-denyer/pstack-claude.git` at `--branch v<version>`, `preflightPstackSource()`, `setup.mjs:257-271`, failing closed if unavailable); stages the repo's proposed playbooks (`pstack/*.md`, excluding `models.md`) into a temp `.agents/playbooks/` dir with `HOME` pointed there and runs `check-playbooks.mjs` (`runCheckPlaybooks()`, `setup.mjs:274-312`); pins Claude's `pstack-claude` marketplace (`https://github.com/michael-denyer/pstack-claude.git#v<version>`) and `pstack@pstack-claude` at `user` scope (`claudePstackEntry()` selects `scope === 'user'`, removing an unpinned marketplace only after the tag preflight and playbook check succeed, `setup.mjs:200-209,314-345`); and installs/updates `pstack` on `agy` when `~/.gemini` exists (`agy plugin uninstall pstack` if another version is listed, then `agy plugin install` from a clean staged directory excluding Claude runtime state `.in_use` and `.git`, `setup.mjs:356-434`).
  - pstack bridge, every project (`pstackStep()`, `setup.mjs:183-186`): runs when `pstackPinStep()` succeeded; links `~/.agents/playbooks/{bank,orca}.md` to `pstack/{bank,orca}.md`; `bank uninstall` removes the links.
  - pstack sheets (`pstackSheetsStep()`, `setup.mjs:465-479,522-535`): `pstack-models.md` generated from `pstack/models.md` for Claude (`$CLAUDE_CONFIG_DIR` or `~/.claude`), for opencode when `~/.config/opencode` exists and for agy when `~/.gemini` exists (`~/.gemini/config`); an existing file with other content is rewritten (`updated`), a symlink or non-regular file is a conflict; for opencode, `opencode.json` gains the sheet in `instructions` when missing and pins `github:michael-denyer/pstack-claude#v<version>` in `plugins` when `pstackPinStep()` succeeded (other keys kept; a symlink, unparsable or non-object file is a conflict, `setup.mjs:481-520`).
  - opencode, only when `~/.config/opencode` exists: plugin link `plugins/memory-bank.js`, `agents/*.md` and curate agents (cleaning dangling framework agent symlinks via `removeDanglingAgentLinks()`), `commands/{handoff,log,overview,shot}.md` linked to the skills (`setup.mjs:557-586`).
  - opencode agent files: opencode drops an agent file whose `tools:` is a list string (Claude Code style) or that has no `mode`; the shared agents carry `mode: subagent` and no `tools:` (`agents/reviewer.md:5`, `agents/thinker.md:5`, `agents/implementer.md:5`, `agents/researcher.md:5`; curate agents `agent-skills/user-invoked/curate/agents/curate-*.md:6`).
    The fact rests on bank note `knowledge/global/opencode-v2.md:13` (probed on 2.x); no code in `bin/` or `adapters/` checks it.
  - opencode skills: a skill with `disable-model-invocation: true` is hidden from the model and loses its `/name`, so such skills reach the user as `commands/*.md` links (bank note `knowledge/global/opencode-v2.md:32`, probed on 2.0.26).
    The bank reads the same flag in `bin/entity/skill.mjs:114-115` to leave the skill out of the description budget (`skill.mjs:81`).
  - Git hooks: `post-checkout` and `post-merge` of `hooks/git/` linked into the checkout's hooks dir, `paths.git_hooks_dir` (env `BANK_GIT_HOOKS_DIR`) or the repo's own (`setup.mjs:589-594`).
  - Dependency skills: `9router-web-search` and `9router-web-fetch` downloaded into `skillsHome()` (`setup.mjs:597-624`, list in `bin/entity/dependency-skill.mjs:5-14`).
    Each prints `dependency skill <name>: <status>, overwritten: <bool>, source: <url>`; `overwritten` is true when the skill dir existed before the write (`bin/feature/dependency-install.mjs:40,97`).
    `BANK_DEPENDENCY_FETCH=off` skips the section, `fail` simulates a network failure (`setup.mjs:608-616`).
  - Final `check`: `bank check` runs when the bank exists; setup exits 1 on a conflict, a failed check or a failed dependency fetch (`setup.mjs:638-640`).
- **Live after**: `hooks/hooks.json` reaches Claude Code through the plugin cache, so a hook change needs `bank setup` again; `agent-skills/` links are live on merge (`CLAUDE.md`).

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| `claude` | not on PATH | prints `claude not found; run:` and the commands | `setup.mjs:323-328,551` | no plugin; Claude Code gets no hooks/pstack pin until the user runs them |
| `claude plugin ...` | non-zero exit | prints `bank setup: claude <args> failed`, counts a conflict | `setup.mjs:330-334,541,552` | stops the command chain; setup exits 1; rerun after fixing |
| `pstack/version` | missing, empty, or invalid semver | prints `failed pstack/version`, counts a conflict | `setup.mjs:438-445` | skips pstack pin and playbook links; setup exits 1 |
| `pstack` preflight / `check-playbooks.mjs` | tag clone fails, script missing, or non-zero/signal exit on staged proposed playbooks | prints output and `failed check-playbooks.mjs`, counts a conflict | `setup.mjs:263-306` | fail-closed before any Claude/opencode/agy mutation or playbook linking; setup exits 1 |
| `agy` | not on PATH (`~/.gemini` present) | prints `agy not found; run: agy plugin install <pstack-dir>` | `setup.mjs:370` | agy pstack skipped; no conflict |
| `agy` `plugin list --json` / `git clone` / `plugin uninstall` / `plugin install` | non-zero/signal exit, invalid JSON, or missing plugin dir | prints `bank setup: ... failed`, counts a conflict | `setup.mjs:371-427` | list or uninstall failure aborts install; setup exits 1 |
| `opencode.json` or `pstack-models.md` | symlink, non-regular file, unparsable or bad JSON shape | prints `conflict <path>`, counts a conflict | `setup.mjs:469,485-493` | entry left as is; setup exits 1 |
| a link path | an existing entry that is not the wanted link | prints `conflict <path>`, never overwrites | `setup.mjs:118` | entry left as is; setup exits 1 |
| a link path | a dangling link whose target is under `agent-skills/` of the framework | removed and recreated, prints `relinked <path>` (`would relink` with `--dry`) | `setup.mjs:100-116` | link repaired; not a conflict |
| two framework skills | same name | prints `conflict`, exit 1 before any skill link | `setup.mjs:170-172` | nothing linked after the Core section; rename one skill |
| dependency skill | an entry that is neither a dir nor a link | status `conflict`, never overwritten | `bin/feature/dependency-install.mjs:41-44` | setup exits 1 |
| dependency skill | download fails, a valid copy exists | status `preserved` with a warning; the old copy stays | `dependency-install.mjs:100-108` | setup goes on, exit code unchanged |
| dependency skill | download fails, no valid copy | status `failed` with the error | `dependency-install.mjs:109-118` | setup exits 1; rerun with network |
| `bank check` | any failed check | check output | `setup.mjs:639-640` | setup exits 1 |
| `~/.config/opencode` | absent | section skipped, no message | `setup.mjs:575` | that CLI has no bank until setup runs after the CLI is installed |

### 2. Session start: main inject

| CLI | Event | What runs |
|---|---|---|
| Claude Code | `SessionStart` matcher `startup\|clear\|compact` | `context glossary`, `context protocol`, `context index` (`hooks/hooks.json:4-20`) |
| Claude Code | `SessionStart` matcher `startup\|resume\|clear\|compact` | `context rules`, `context works`, `context skills` (`hooks.json:21-37`) |
| opencode | `session.hook('context')`, first call per session | the six outputs in order glossary, protocol, `rules --global`, skills, index, works, run in parallel, joined, cached per session, pushed to `e.system` on every call (`oc:76-104`) |

- **Input**: cwd of the session (opencode: the session's directory from `session.get`, `oc:64-73`; Claude Code: the process cwd), the bank, the context switch file.
- **Accepts**:
  - Each output is one bounded block; what each prints and its bound:

| Command | Prints | Bound |
|---|---|---|
| `context glossary` | `protocol/glossary.md` with resolved paths | `cap()` |
| `context protocol` | `protocol/protocol.md` with resolved paths | `cap()` |
| `context rules` | `# Bank rules: ...` then project rule bodies; `--global` adds `rules/global/*` first | without `--global`: whole rules under `OUT_MAX`, later rules listed by path to Read ([README](README.md) step 2); `--global` uncapped |
| `context skills` | `# SKILLS: ...` then one line per project skill (`SKILL_DESC_MAX` 250 chars per description) | `SKILLS_MAX` 40 lines and under 9,000 chars (`context.mjs:153-169`) |
| `context index` | `# INDEX: ...` then notes of `knowledge/global/` and `knowledge/<project>/` | `INDEX_MAX` 120 lines; over it, one line per scope (`context.mjs:142-150`) |
| `context works` | `# Bank works: ...`: claimed item, uncurated count, sync notice, one curate notice line (ready over failed over skipped), worktree cleanup block | `CLEANUP_MAX` 10 lines, then `cap()` (`context.mjs:22,86-111,229`) |

  - The curate notice line of `context works` (`context.mjs:73-84`), one line, first match wins:
    - `curate run <id> ready (<age>)` followed by ` - run /curate review - background curate paused` (`READY_NOTICE_TAIL`, `bin/entity/run-state.mjs:78`); with two or more ready runs, `<n> curate runs ready (projects <list>)` and the same tail.
    - `bg curate failed: <step> (<age> ago)`.
    - `bg curate skipped: <reason> (<age> ago)`, shown only within 24 h of the skip (`SKIP_NOTICE_MS`, `context.mjs:68`).
    - A run or skip of another project adds the suffix ` (project <p>)` (`context.mjs:76`); `<age>` is minutes under 1 h, hours under 1 day, else days (`context.mjs:70`).
  - Claude Code loads `rules/global/*` natively through `~/.claude/rules/bank`, so its `context rules` prints project rules only; opencode passes `--global` (`oc:99`).
  - `resume` re-runs only rules, works and skills on Claude Code (`hooks.json:5,22`).
  - `fork` (a session started with `--fork-session`, hooks doc "SessionStart") matches the second and third entries, so it runs `context rules`, `works`, `skills` and the background jobs like `resume`, and not glossary, protocol and index (`hooks.json:22,39`).
  - opencode drops empty outputs (`oc:101`).
  - A child session gets the subagent inject instead (step 4); opencode runs it here in place of the six (`oc:99`).

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| bank dir | missing | `context rules` prints the `NO_BANK` line on stderr, stdout empty, exit 0; glossary, protocol, works, index and skills print nothing | `contextMain` | nothing injected on any CLI; the line shows only in the hook log |
| a layer switched off | `bank context off <name>` | prints nothing, exit 0 | `context.mjs:244` | applies at the next session start, `/clear` or `/compact` |
| unknown subcommand | not a context layer | usage on stderr, exit 0 | `context.mjs:240-243` | nothing injected |
| any error while building | exception | one line `bank: context <sub> failed: <msg>` on stdout, exit 0 | `context.mjs:256` | that line is injected in place of the block: the one case where fail open still adds text |
| opencode session lookup | `session.get` throws or has no directory | stderr `bank: session dir:`; uses `ctx.location.directory` or `process.cwd()`, treats the session as main, does not cache | `oc:64-73,102` | the next `context` call looks up again and recomputes |

- **Not checked**: the total size of the main inject at load time; `bank check` warns only (Interfaces).

### 3. Session start: background jobs

| CLI | Event | What runs |
|---|---|---|
| Claude Code | `SessionStart` all four matchers | `skills-sync --hook` (a plain hook command, not `async`: Claude Code waits for it, `hooks.json:43`); `log-sweep --bg`, `backlog sync --bg`, `audit snapshot --due --bg`, `curate-bg --quiet \|\| true` (`hooks.json:38-61`) |
| opencode | plugin `setup` | `log-sweep --bg` (`oc:54-58`) |
| opencode | first `context` call, once the session lookup succeeded | `backlog sync --bg` in the session dir (`oc:82-86`); `curate-bg --quiet` and `audit snapshot --due --bg` once per main session id (`oc:88-101`); `skills-sync` main session only, awaited, output discarded (`oc:98-100`); the others are detached |

- **Input**: cwd, the bank, the skills dirs.
- **Accepts**:
  - `skills-sync --hook` links each `skills/global/<name>` into the skills dir and, in a git checkout of a project with `skills/<project>/`, into `<checkout>/.claude/skills/` with a `info/exclude` line per name; it prints `created`, `relinked`, `conflict`, `removed` lines on stderr and, when the checkout holds a project link, `{"hookSpecificOutput":{"hookEventName":"SessionStart","reloadSkills":true}}` on stdout (`bin/cmd/skills-sync.mjs:10-19`, `bin/feature/skills-sync.mjs:14-78`).
    `reloadSkills` makes Claude Code re-scan skills after the SessionStart hooks (hooks doc "SessionStart" output).
  - `log-sweep --bg` re-spawns itself detached and returns at once; the sweep replays idle Claude Code and opencode sessions whose end hook never ran through the stub writer as an end event (`bin/cmd/log-sweep.mjs:10-19`, `bin/feature/log-sweep.mjs:86-114`); Claude Code transcripts are read from `$CLAUDE_CONFIG_DIR/projects` when set (`paths.claude_config_dir`), else `~/.claude/projects` (`bin/source/claude.mjs` `list()`).
  - The sweep picks a session when all hold (`bin/feature/log-sweep.mjs:18-22,93-98`):
    - Its transcript has been idle longer than `windows.transcript_fresh_ms` (2 h; the file mtime serves only this gate).
    - It is not in the seen ledger `.cache/sweep-seen` at its current mtime.
    - It has no stub yet, or its stub's `closed:` plus 5 s (`CLOSED_TOLERANCE`, `bin/entity/log-list.mjs:15`) is before the last transcript record timestamp, so a resumed session is reopened.
    - Its transcript changed within `windows.sweep_days` (7); at most `windows.sweep_cap_sessions` (20) per run, oldest first.
    - A session that yields no record goes into the seen ledger by mtime (`log-sweep.mjs:99-107`).
    - The sources are Claude Code and opencode (`log-sweep.mjs:86`); opencode sessions are the top-level rows of opencode's SQLite `session_v2` table (written by 2.2.6) and the legacy `session` table (older versions), deduped by id, a missing table read as empty (`paths.opencode_db`, env `BANK_OPENCODE_DB`, default `$XDG_DATA_HOME/opencode/opencode.db`), read by `bin/source/opencode.mjs` `list()`; an opencode session's last record timestamp is the newest user or assistant `session_message` `time_created` (session `time_updated` trails it through idle, system and compaction rows), else `time_updated`.
  - `curate-bg --quiet` is specified in [curator](curator.md) step 1.
- `audit snapshot --due --bg` checks the newest `snapshot` row of the audit history against `audit.snapshot_days` and, when due, spawns a detached `audit snapshot` that takes the lock `.cache/audit/bg.lock`; it always exits 0 and prints nothing (`bin/feature/audit-snapshot.mjs`). Parity: both CLIs, main session only on opencode; Claude Code runs it in every session start like `curate-bg`, and a fresh history makes the extra runs no-ops.
  - `backlog sync --bg` is specified in [README](README.md).

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| a skills link | entry exists and is not ours | `conflict <path>` on stderr; entry untouched | `skills-sync.mjs:29,34` | the bank skill is not linked; user sees the line only in the hook log |
| a link of ours | target gone | link removed, `removed <path>` | `skills-sync.mjs:17-20` | none |
| any error in a scope | exception | swallowed; exit 0 | `skills-sync.mjs:35-37,76` | that scope is skipped this session |
| sweep lock | held, younger than `timeouts.sweep_lock_stale_ms` (600 s) | sweep exits without writing | `log-sweep.mjs:76-80` | next session start sweeps |
| sweep error | exception | stderr `bank: log-sweep:`, exit 0 | `bin/cmd/log-sweep.mjs:18` | next session start sweeps |
| opencode lookup failed | session dir unknown | `backlog sync` and `curate-bg` not spawned this call | `oc:82,88` | spawned on the first later call whose lookup succeeds; `curate-bg` at most once per session id (`oc:63,88-89`) |

### 4. Subagent start

| CLI | Event | What runs |
|---|---|---|
| Claude Code | `SubagentStart` | `context subagent --cli claude` (timeout 10 s), then `guard run subagent-start --cli claude` (timeout 5 s) (`hooks.json:94-113`) |
| opencode | first `context` call of a child session | `context subagent --cli opencode` in place of the six (`oc:99`); `guard run subagent-start --cli opencode` once per child `sessionID`, context pushed to `e.system` (`oc:108-116`) |

- **Input**: cwd, the subagent switch set, the guard payload (step 5 shape) with `agent_id` and `agent_type` on opencode.
- **Accepts**:
  - Claude Code: project rules and skills as `hookSpecificOutput.additionalContext` JSON; global rules reach the subagent through `~/.claude/rules/bank`.
  - opencode: plain text, rules with global.
  - Works, glossary, protocol and index never go to a child (`context.mjs:189,204-221`).
- **Guards**: behaviour per moment is in [guards](guards.md) "Moments"; this spec owns only where the call is wired.

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| `--cli` | missing or not in `CLIS` | usage on stderr, exit 0 | `context.mjs:207` | no inject |
| bank | missing | nothing printed, exit 0 | `context.mjs:208` | no inject |
| text | Claude Code text at or over `OUT_MAX` | drops skills; rules are already whole rules under `OUT_MAX`, later ones listed by path; one stderr warning | `subagentMain` | subagent gets rules only |
| any error | exception | Claude Code: stderr only (stdout stays empty or JSON); opencode: one stdout line | `context.mjs:219` | no inject on Claude Code; the error line on opencode |

### 5. Prompt submit

| CLI | Event | What runs |
|---|---|---|
| Claude Code | `UserPromptSubmit` | `context-check`; `guard run prompt-submit --cli claude` (timeout 5 s) (`hooks.json:114-132`) |
| opencode | `session.hook('prompt')` | `guard run prompt-submit --cli opencode`; block throws, inject appends to `e.prompt.text` (`oc:120-132`) |

- **Input**: hook JSON with `session_id`, `cwd`, `prompt`; Claude Code adds `transcript_path`.
- **Accepts**: `context-check` on `UserPromptSubmit` (Claude Code) and at turn end (opencode: `session.execution.succeeded`; hook name `opencode`) counts user turns per session and, every `context.turn_nudge_turns` (10) turns with no work log written since session start, adds a log nudge; it also warns when the context reaches `context.warn_tokens` (step 8) (`bin/feature/context-check.mjs:15-29,43-66`).

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| hook JSON | not JSON | `context-check` returns, no output | `context-check.mjs:32` | prompt goes on |
| `context-check` entry | runs longer than the `UserPromptSubmit` default of 30 s (no `timeout` set at `hooks.json:117-121`) | hooks doc "Defaults: 600 for `command` ... Claude Code lowers the `command` ... default to 30 on `UserPromptSubmit`" (https://code.claude.com/docs/en/hooks, opened this run) | host | the host cancels the command; the prompt goes on |
| prompt (opencode) | empty or not a string | handler returns | `oc:124` | prompt goes on |
| guard reply | empty, not JSON, timeout, crash | verdict `none` | `oc:41-45,131` | fail open, prompt goes on |
| guard block (opencode) | reply `deny` or `block` | the adapter throws | `oc:129` | prompt dropped; what the user sees is Undocumented here, the recorded limit is in [guards](guards.md) "Recorded CLI limits" |

### 6. Before tool

| CLI | Event | What runs |
|---|---|---|
| Claude Code | `PreToolUse` | matcher `Bash`: `git-guard`; matcher `Agent`: `agent-isolation`; all tools: `guard run before-tool --cli claude` (timeout 5 s); three separate entries (`hooks.json:154-182`) |
| opencode | `tool.hook('execute.before')` | `git-guard` (bash or shell tool only) and `guard run before-tool --cli opencode` in parallel; `git-guard` deny wins; a block throws and is cached for `permission.hook('evaluate')`, which sets `effect='deny'` on the matching call (`oc:138-158,173-180`) |

- **Input**: hook JSON `{tool_name, tool_input, cwd}` plus `session_id` and, on an opencode child, `agent_id`, `agent_type`, `top_level_worker`.
  Tool names are canonical: `shell` or `bash` is `Bash`, others first letter upper-cased (`oc:37`); opencode input keys become snake case (`oc:38`).
- **Accepts**:
  - `git-guard` denies `git checkout`/`switch` to another branch in the main checkout (also `git checkout <file>` without `--`; `git restore` and `checkout -- <file>` pass; `stash`, `reset --hard` and `clean` are never denied) and `git push` on a branch whose PR is merged with none open; on `git worktree add -b <b>` with no claiming item it adds a reminder, not a deny; deny is `hookSpecificOutput.permissionDecision = 'deny'` (`bin/feature/git-guard.mjs:13-71`).
  - `agent-isolation` (Claude Code only) answers `updatedInput` without `isolation` when the Agent call carries `tool_input.isolation` and names a read-only or implementer type or a brief naming `.worktrees/` (`bin/feature/agent-isolation.mjs:9-21`, `isolation` test at `:13`).
  - A reply never says `allow` (`docs/policies/hook-standards.md` rule 5).

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| hook JSON | not JSON, not Bash, no command | `git-guard` returns, no output | `git-guard.mjs:14-15` | tool runs |
| git or `gh` call | error or timeout | treated as unknown, no deny | `git-guard.mjs:19-22,37,49-50` | tool runs |
| any `git-guard` error | exception | stderr `bank: git-guard:`, exit 0 | `bin/cmd/git-guard.mjs:7` | tool runs |
| bash command (opencode) | empty | handler returns, no call | `oc:142` | tool runs |
| opencode throw | the `execute.before` throw may not stop the call (Undocumented) | `permission.hook('evaluate')` denies the call matching tool and resource | `oc:155,173-180` | call denied with the guard text |
| any adapter error | exception | logged, handler returns `undefined` | `oc:157` | tool runs |

### 7. After tool

| CLI | Event | What runs |
|---|---|---|
| Claude Code | `PostToolUse` (fires after a successful call only, hooks doc event table) | `guard run after-tool --cli claude` (timeout 5 s) (`hooks.json:143-153`) |
| opencode | `tool.hook('execute.after')` | `guard run after-tool --cli opencode`; context pushed as `{type:'text'}` to `e.result.content` (`oc:160-171`) |

- **Input**: step 6 payload; opencode sends the text parts of the tool result joined by newlines (`oc:167`).

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| failed call (opencode) | `result.metadata.exit` a nonzero number (shell tool only) | skipped | `oc:47,162` | no after-tool guard |
| result content | not an array | skipped | `oc:162` | no after-tool guard |
| guard reply or adapter error | any | fail open, logged | `oc:168-171` | result unchanged |

### 8. Turn end: context check

| CLI | Event | What runs |
|---|---|---|
| Claude Code | `UserPromptSubmit` and `Stop` | `context-check` reads the transcript tail (`hooks.json:114-142`) |
| opencode | `session.step.ended`, then `session.execution.succeeded` | the first keeps tokens (input + cache read + cache write); the second runs `context-check` with `{tokens}` at every turn end, main session only; the reply replaces the stored warning, an empty reply clears it (`oc:225-237`) |

- **Input**: Claude Code: `transcript_path`, `session_id`, `stop_hook_active`; opencode: `tokens`.
- **Accepts**:
  - Warns when tokens reach `context.warn_tokens` (185000, env `BANK_CTX_WARN_TOKENS`) with `Context <k>k tokens. Write bank log, then ask user to run /handoff and /clear.`, prefixed `context-check: ` on opencode (`context-check.mjs:46-51`).
  - Claude Code reads the last main-chain assistant usage; a `compact_boundary` line ends the scan with its `postTokens`; usage older than the last PreCompact stamp is ignored (`context-check.mjs:57-65`).
  - On `Stop` it warns only inside a hook loop (`stop_hook_active`) and once per session (`context-check.mjs:45`).
  - opencode stores the reply and adds it to the system prompt on every later call until the next turn end replaces it or compaction clears it (`oc:105-106,237`); the nudge therefore rides one turn, the token warning every turn while the context stays above the threshold.
  - The opencode call carries the session directory, so the nudge finds the project's log directory.

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| hook JSON | not JSON; no tokens and no transcript or session | returns, no output | `context-check.mjs:32,45` | no warning this turn |
| transcript | file absent (turn 1 of a new Claude session: the file is written after `UserPromptSubmit`) | returns, no output | `context-check.mjs:54` | no warning this turn |
| transcript | unreadable | exception caught, stderr `bank: context-check:`, exit 0 | `bin/cmd/context-check.mjs:7` | no warning this turn |
| reply (opencode) | not JSON or empty | treated as no warning, the stored one is cleared | `oc:234-237` | no warning this turn; the next turn end asks again |
| opencode child | child session | not checked | `oc:234` | no warning |
| opencode `run --standalone` | tokens kept in server memory only | lost between processes | `oc:60` | no warning across separate runs |

### 9. Compact

| CLI | Event | What runs |
|---|---|---|
| Claude Code | `PreCompact` | `log-stub` and `context-check` in one entry; `guard run pre-compact --cli claude` (timeout 5 s) (`hooks.json:71-93`); afterwards `SessionStart` matcher `compact` re-runs the main inject (step 2) |
| opencode | `session.hook('compaction')` | clears the stored warning, tokens and cached main inject; detached `log-stub` with `opencode compaction`, main session only (`oc:198-201,185-197`) |

- **Input**: `{session_id, cwd, hook_event_name}` plus `transcript_path` (Claude Code).
- **Accepts**:
  - `log-stub` at compaction writes or rewrites the stub without `closed:` (not an end event) (`log-stub.mjs:220,248`).
  - `context-check` on `PreCompact` resets the once-per-session mark, stamps the compaction start and prints a plain-stdout note telling the summary to leave out the stale context warning (`context-check.mjs:41-42`); Claude Code uses `PreCompact` stdout as summary instructions (hooks doc "PreCompact").
- **Guard**: opencode pre-compact is not routed (`UNROUTED`, `bin/entity/guard.mjs:11`); limits in [guards](guards.md).

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| stub write | step 10 failure rows | as step 10 | `bin/feature/log-stub.mjs:34` | as step 10 |

### 10. Session end

| CLI | Event | What runs |
|---|---|---|
| Claude Code | `SessionEnd` (any `reason`: `clear`, `resume`, `logout`, `prompt_input_exit`, `other`; hooks doc matcher table) | `log-stub; sync --bg` in one command, timeout 10 s (`hooks.json:60-69`) |
| opencode | `location.shutdown` (no session id; fires when the process exits, `opencode session export` still works there: probed 2026-11-14 on 2.2.6) | one detached child runs `log-stub` with `opencode SessionEnd` for each main session that ended a turn in this process, each bounded by the adapter budget (`BANK_ADAPTER_TIMEOUT_MS`), then `sync --bg`, so the commit holds the closed stub (`oc:204-224`); every turn end also runs `log-stub` with `opencode session.execution.succeeded` |

- **Input**: `{session_id, cwd, hook_event_name}` plus `transcript_path` (Claude Code).
- **Accepts**:
  - `log-stub` picks the source: Claude Code when `transcript_path` is set, opencode for a `ses_` id with no transcript (`claude.mjs:65`, `opencode.mjs:36`); opencode records come from `opencode session export <id>` into a temp file (`opencode.mjs:11-17`).
  - It writes `work/<project>/log/<date>-<HHMM>-stub-<id>.md` through a temp file and `rename` (`log-stub.mjs:246-247`); the stub content (frontmatter, user excerpts, files, signals) is in [README](README.md) "File formats" and is read by [curator](curator.md).
  - On every run it stamps `session:` and `cwd:` on each log the session wrote, so an opencode log, which never gets an end event, carries its session id after the first turn end.
    A log the session only matched by heading is stamped at the end event only; a closed log keeps its mtime when stamped (`log-stub.mjs:222-236`).
    A run that would change nothing leaves the file and its mtime untouched.
  - On an end event it sets `closed: <last record timestamp>` on the stub and on every log the session wrote with Write or Edit, and writes `signals:` at one or more tool errors (`log-stub.mjs:226-229,238`).
  - opencode writes `signals:` on every run (`bin/source/opencode.mjs:39`, read at `log-stub.mjs:238`).
  - `sync --bg` re-spawns `sync` detached and returns after 50 ms (`bin/cmd/sync.mjs:11-17`); what `sync` commits and pushes is specified in [README](README.md) "Who writes what".

| Input | Rejects/failure | How | Check owner | On failure |
|---|---|---|---|---|
| hook JSON | not JSON | returns, no stub | `log-stub.mjs:35` | none |
| bank | missing | returns, no stub | `log-stub.mjs:36` | none |
| cwd | not in a project (removed cwd resolves to its nearest existing ancestor in a git repo) | returns, no stub | `log-stub.mjs:37-39,45-50` | none |
| cwd under a temp dir while the bank is not | test or eval session | returns, no stub | `log-stub.mjs:41` | none |
| session id | not `[\w-]{8,}` or no source applies | returns, no stub | `log-stub.mjs:212-214` | none |
| transcript | read ok but no user text | returns, no stub | `log-stub.mjs:219` | none |
| Claude Code transcript | unreadable | the read gives no records, so no user text | `bin/source/claude.mjs:7-8,60-62`, `log-stub.mjs:219` | no stub; the session is not recorded |
| opencode export | export fails | pointer-only stub (records `null`) | `bin/source/opencode.mjs:17`, `log-stub.mjs:218-219` | an unpaired stub is noise for curate |
| any `log-stub` error | exception | stderr `bank: log-stub:`, exit 0 | `bin/cmd/log-stub.mjs:7` | no stub this run; the next run or the sweep writes it |
| Claude Code process | killed | `SessionEnd` never runs | host | the sweep closes it later (step 3) |
| Claude Code hook | over 10 s | host cancels the command | `hooks.json:66` | `sync --bg` may not start; the next session end syncs |
| opencode process | killed | `location.shutdown` never runs | host | the sweep closes it later (step 3) |

## Parity

One row per bank command a hook or adapter calls; cells start with `done:`, `gap:` or `n/a:` (checked by `bin/map.test.mjs:557`).

| Command | Claude Code | opencode |
|---|---|---|
| `agent-isolation` | done: PreToolUse (Agent) | n/a: Claude Agent tool isolation field has no counterpart |
| `backlog sync` | done: SessionStart | done: context hook |
| `context glossary` | done: SessionStart | done: context hook |
| `context index` | done: SessionStart | done: context hook |
| `context protocol` | done: SessionStart | done: context hook |
| `context rules` | done: SessionStart | done: context hook (--global) |
| `context skills` | done: SessionStart | done: context hook |
| `context subagent` | done: SubagentStart | done: context hook (child or dispatched) |
| `context works` | done: SessionStart | done: context hook |
| `context-check` | done: UserPromptSubmit, Stop, PreCompact | done: session.step.ended / turn end |
| `audit snapshot` | done: SessionStart | done: context hook, main session only |
| `curate-bg` | done: SessionStart | done: context hook |
| `git-guard` | done: PreToolUse (Bash) | done: tool.hook('execute.before') |
| `guard run` | done: UserPromptSubmit, PreToolUse, PostToolUse, PreCompact, SubagentStart | done: prompt, execute.before, execute.after, context (pre-compact unrouted) |
| `log-stub` | done: SessionEnd, PreCompact; `bank items used:` read, skill, search, injected | done: turn end, compaction; `bank items used:` read, search, injected (gap: `Skill` calls are not mapped by `bin/source/opencode.mjs`) |
| `log-sweep` | done: SessionStart | done: setup |
| `skills-sync` | done: SessionStart | done: context hook |
| `sync` | done: SessionEnd | done: location.shutdown |

## Invariants

- Every bank command a hook or adapter calls exits 0 at runtime; only a broken checkout (`config/defaults.json`) exits 1 (`bin/bank.mjs:7-11`, `docs/policies/hook-standards.md` rule 6).
- Every adapter path fails open: no bank failure blocks a prompt, tool call, compaction or session end; only a guard or `git-guard` deny reply blocks.
- No Claude Code hook sets `onFailure: "block"` (`hooks/hooks.json`).
- Each check that can deny runs as its own Claude Code entry or its own parallel adapter call (`docs/policies/hook-standards.md` rule 5).
- A main session gets the main inject once per session start (Claude Code: per `SessionStart` matcher), and again after compaction on every CLI (`hooks.json:5,22`, `oc:198-202`).
  A child gets the subagent inject only.
- A child session writes no stub and starts no `curate-bg` or `log-sweep` on opencode; Claude Code folds subagent records into the parent's stub (`bin/source/claude.mjs:10-15`).
- Detached jobs never delay the session: `log-sweep`, `backlog sync`, `curate-bg`, `sync` and opencode `log-stub` are spawned detached and never awaited.
- No adapter writes bank files itself; every bank write goes through a bank command.
- Context output is bounded per command (step 2 table) except `rules --global` and `context subagent` on opencode; the whole session-start load is bounded by one warning, `CONTEXT_WARN` in `bank check` ([README](README.md) step 10), never at load time.

## Interfaces

Reads from bank-memory core ([README](README.md)):
- `rules/global/`, `rules/<project>/`, `knowledge/` INDEX, `skills/<scope>/`, `work/<project>/backlog/`, `work/<project>/log/`, `.cache/curate/` (notice line), `protocol/glossary.md`, `protocol/protocol.md`, the context switch file.
- Bank location: `$MEMORY_BANK`, else `~/.config/luna-bank/bank` (link by `bank setup`), else `~/bank` (`bin/infra/roots.mjs:11-13`).

Writes to bank-memory:
- Stubs and `closed:` on logs in `work/<project>/log/` (`log-stub`), `.cache/sweep-seen` and `.cache/sweep/bg.lock` (`log-sweep`), a git commit and push of the bank (`sync`).
- Links in the CLI skills dirs and `<checkout>/.claude/skills/` (`skills-sync`), and the CLI install links (`bank setup`).

Guards ([guards](guards.md)):
- Adapters deliver the five moments; the cell map, payload fields, reply rules and recorded CLI limits are owned by `guards.md` "Terms", "Moments" and "Recorded CLI limits".

Curator ([curator](curator.md)):
- Needs a session-start call of `curate-bg --quiet` on each CLI (step 3) and stubs with `closed:` at end events (step 10).

Size checks:
- `bank check` warns when a capped context output passes 9,000 chars and fails at 10,000; it warns when rules + index + skills pass 20,000 chars (works excluded) (`bin/feature/context.mjs:21`; owner [README](README.md) "Session start").

CLI facts this spec relies on:
- Claude Code: https://code.claude.com/docs/en/hooks (opened this run): `SessionStart` matchers `startup`, `resume`, `clear`, `compact`, `fork` (matcher table row: "how the session started"); output cap 10,000 chars; `SessionEnd` reasons; `reloadSkills`; `PreCompact` stdout as summary instructions; exit codes other than 0 and 2 are non-blocking (sentence quoted at the shared failure table); `PostToolUse` after success only; default command timeout 600 s, lowered to 30 s on `UserPromptSubmit` (quoted at step 5; the table row of common fields).
- opencode: event and hook names (`session.execution.succeeded`, `session.step.ended`, `execute.before`, `execute.after`, `compaction`, `evaluate`) appear in the installed 2.2.6 binary strings (checked this run); their behaviour rests on bank note `knowledge/global/harness-hook-events.md` (source: 2.1.0 binary) and adapter probes dated in `oc` comments.

## Reference

| Item | Value |
|---|---|
| Goal | `docs/goals.md` "bank-memory" ("Every platform", "Lean context", "Used") |
| Decisions | `docs/proposals/2026-11-11-hook-standards.md`; `docs/proposals/2026-11-10-agent-isolation-hook.md` |
| Standards | `docs/policies/hook-standards.md` |
| Map | `docs/map.md`; `docs/overview/04-adapter-parity.html`, `13-opencode-context-load.html`, `14-claude-context-load.html` |
| Adapter tests | `adapters/opencode/bank.test.mjs`, fixtures in `adapters/*/fixtures/` recorded with `BANK_DUMP_EVENTS=<dir>` |
| Config | `config/defaults.json`: `timeouts.adapter_ms`, `context.warn_tokens`, `context.turn_nudge_turns`, `timeouts.sweep_lock_stale_ms`, `windows.sweep_days`, `windows.sweep_cap_sessions`, `timeouts.opencode_ms`, `paths.memory_bank`; shell-level `BANK_FRAMEWORK` (default `~/.config/luna-bank/framework`) |
| Live tests | opencode with `-m 9router/role-fast` only |

## Open

### Code versus intent

One line each: where, what the code does, what was intended, which `docs/goals.md` "bank-memory" line it works against.


### Undocumented

No doc or source opened this run settles these; each needs a live probe before it is relied on.

- Whether Claude Code keeps the earlier `SessionStart` context on `resume`, where only rules, works and skills re-run.
- Whether opencode 2.2.6 (installed) keeps the hook semantics probed on 2.0.26 and 2.1.0 (throw blocks in `execute.before`, `result.metadata.exit`, `ctx.event.subscribe()` as an async iterable).
- Whether hooks in one Claude Code entry run in parallel (bank note `knowledge/global/claude-code-sessionstart-hooks-parallel.md` only).
- What opencode shows the user when the `prompt` hook throws (guards.md records `UnexpectedStatus: 500`, source `docs/research/cli-effect-parity/matrix.md:38`, not opened this run), and whether a throw in `execute.before` stops the call (step 6 row).
- Claude Code auto-compact: the smoke covers manual `/compact` only ([guards](guards.md) "Recorded CLI limits").

### Undecided

- U1. How should opencode sessions sync the bank and close their stubs: settled by the owner on 2026-11-14: wire opencode `location.shutdown` as the end event, sending an end event to `log-stub` and then `sync --bg`, after a live probe confirms it fires and the export works there.
  Not `session.deleted`: its export fails (`oc:183`) and would leave a pointer-only stub.
  Changes: none; the probe comes first.
- U2. Main inject ceiling: settled with bank core Undecided 2 ([README](README.md) Undecided 2).
- U3. Stub content format: settled by the owner on 2026-11-14: the format lives in [README](README.md) "File formats".
  Changes: the Stub row in README File formats holds fields, excerpts, files sections and signals, and Terms and step 10 here point to it.
