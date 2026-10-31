# Memory: adapters

CLI specifics live in adapters; the logic is in one CLI-neutral script. Any CLI that can run a script at session start can use the bank.

## Script

One CLI, `$BANK_FRAMEWORK/bin/bank.mjs`, dispatching to modules in `bin/`. Budgets are constants in `bin/context.mjs` and `bin/check.mjs`; there is no config file.
Reads data from the bank: `$MEMORY_BANK`, else `~/.config/luna-bank/bank` (symlink made by `bank setup`), else `~/bank`. Code lives at `$BANK_FRAMEWORK`, else `~/.config/luna-bank/framework` (symlink). `bank setup [--dry]` creates the bank skeleton, these links, `~/.local/bin/bank`, skill/rules links, installs the plugin via `claude plugin` and, when `~/.config/opencode` exists, the opencode links; idempotent, never overwrites, exit 1 on conflict or failed `check`.

| Subcommand | Does | Exit |
|---|---|---|
| `context glossary` | prints `protocol/glossary.md` with resolved paths; prints nothing when no bank | always 0 |
| `context protocol` | prints `protocol/protocol.md` with resolved paths; prints nothing when no bank | always 0 |
| `context rules` | prints project rules, the claimed backlog item in full, then other open items as a list (sorted taken first, id; ≤30 lines), the nudge | always 0; a problem becomes one printed line |
| `context index` | prints `# INDEX: knowledge notes under <bank>/knowledge (search: node "<framework>/bin/bank.mjs" search <terms>; VI ok; on "# mode: fts-only" translate terms to English; fails or exits non-zero: rg -i <terms> "<bank>/knowledge")` (when ≥1 note) then INDEX computed from `summary:` of notes in `knowledge/global/` + `knowledge/<project>/` (skips `invalid_at`); at most 120 lines of at most 80 chars | always 0 |
| `log-stub` | reads a session-end hook's JSON on stdin; project from the hook's `cwd` (a removed cwd: the nearest existing git dir above it; none: no stub); skips a session with no user text in its transcript (missing, empty, `/clear`); every other session gets `<date>-<HHMM>-stub-<id>.md` in `work/<project>/log/`, date and frontmatter `started:` from the first transcript record, rewritten on every run, never removed, also when the session wrote a log (Write/Edit or Bash redirect there, or a log changed since the session started whose first line is in one of its Write/Bash inputs); it holds session id, transcript path, `cwd:` verbatim, `branch:` (git branch of the cwd; removed cwd: transcript `gitBranch`, else `?`); the stub body counts user turns and tool uses and quotes bounded excerpts, each line clipped to 160 chars and secret-redacted: user prompts (turn 1, post-interrupt and mid-session turns, capped at 8 lines: turn 1 + latest 7, a `(+k omitted)` line marks dropped middle turns), denied commands, bank writes, and the final assistant message (`assistant final:`, up to 10 lines, last lines of the last assistant text; opencode exports carry it only when they have assistant `text`), then `files modified:` (path, `t<k>`, `L<n>`, intent) and `files read:` (≤15 entries), 4 KB cap for both, no Bash commands; at `SessionEnd` (Claude, for any `reason`; `pi SessionEnd`), sets frontmatter `closed: <ISO timestamp>` (last transcript record, never now) on every log this session wrote with a Write/Edit tool call (logs written only via Bash or matched by heading are not closed: parallel sessions share the dir) or on the stub it writes (a killed process sets nothing; `PreCompact` does not set `closed`); at `SessionEnd` (Claude) and on every run (opencode) it also counts tool errors from the transcript (any `is_error` result except classifier outage, denials [classifier deny, hook block, user reject] / `permission.rejected`, `aborted`, Bash exit 1) and, at ≥1 error, writes a `signals:` section into the stub with `- tool errors: <n>` and up to 3 distinct first error lines, 160 chars each, redacted; constant `ERROR_AT` in `bin/stub.mjs`; kept even when the session wrote a log (header: `session wrote a log; transcript for signals only`); reads Claude Code JSONL or opencode export (`opencode session export <id>` via temp file); does nothing if `$MEMORY_BANK` is missing | always 0 |
| `log-sweep [--bg]` | scans Claude Code and pi transcripts of the last 7 days (`SWEEP_DAYS`) that have been idle >= 60 min (`TRANSCRIPT_FRESH`); writes a stub (replayed through `log-stub` as a sweep event, which closes like `SessionEnd`) for each session with no record, or with a record whose `closed:` is before the last transcript record; `closed:` = last record timestamp, never now; at most 20 per run (`SWEEP_CAP`), oldest first; lock `.cache/sweep.lock`, ledger `.cache/sweep-seen` (sessions that yield no stub, keyed by transcript mtime); triggers: Claude Code `SessionStart` hook, opencode plugin setup, pi `session_start`; opencode sessions are not swept (no `list`) | always 0, no stdout |
| `log-close <file>` | adds or updates frontmatter `closed: <ISO timestamp>` on `<file>` so curate prep can take it at once; idempotent | always 0 |
| `context-guard` | reads hook JSON on stdin (Claude UserPromptSubmit/Stop transcript tail, or `tokens` from opencode); a `compact_boundary` line ends the tail scan, its `postTokens` count; warns when tokens reach CTX_WARN (Stop: once per session in hook loop, PreCompact resets it; message says "Write the bank log now, then ask the user to run /handoff and then /clear before auto-compact"); output in `hookSpecificOutput.additionalContext` | always 0 |
| `git-guard` | reads a PreToolUse hook JSON on stdin for Bash commands; denies `git push` on branches whose PR is already MERGED (gh pr view) and `git checkout`/`switch` to another branch in the main checkout (keeps it on its branch; parallel sessions share it); blocks via `hookSpecificOutput.permissionDecision = 'deny'` | always 0 |
| `check` | lint: line budgets (INDEX 120; rules over budget (`RULES_MAX` in code) only warns, /curate trims), required frontmatter, lesson `source` rules, each CC-hook `context` output (`rules`, `index`) under 10,000 chars (warn at 9,000), opencode `rules --global` + `index` total under 28,000 (no warn tier), one `size <scope>:` info line per checked scope (context rules chars, index chars and lines, opencode total; info never fails), likely secrets in any bank `.md` (prints `file:line` and pattern, never the value); scopes to the cwd repo's project + global (all scopes when cwd is not a git repo; secrets always bank-wide) | non-zero on any failure; rules over budget (`RULES_MAX` in code) only warns |
| `curate prep` | pairs uncurated logs and stubs into units, skips fresh logs (<45m) and live transcripts (<1h) into summary counts (not a log or stub with `closed` and mtime within 5s of it), lists no-log stubs without signals as noise, writes the run dir `.cache/curate/<run>/`, makes no commit and deletes nothing; `--all` discovers repo roots across projects | 0 on success; 2 on bad args |
| `sync [--msg <file>] [--bg]` | `git add -A` on the whole bank; possible-secret files held back (unstaged) and named; commits `--msg` file content or `bank: <project> <YYYY-MM-DD>` when anything staged; then fetch, rebase `--autostash`, push; skips cleanly if no remote; aborts on rebase conflict or untracked files the rebase would overwrite; on autostash conflict keeps the stash and names its SHA, not pushed; `--bg` spawns detached and returns at once | 0 on success and on every runtime failure (one stderr line); 1 only for not-a-repo, detached HEAD, unreadable `--msg` |

`ponytail:` budgets are constants. Add a config file only when a second bank needs different budgets.

## Claude Code

- Global rules load natively: `~/.claude/rules/bank` → `$MEMORY_BANK/rules/global/` (symlink; no size cap, no copy step). Verified 2026-10-16 (Claude Code CLI): plain rules load at start, no approval prompt. The docs' symlink limit applies to project `.claude/rules/`.
- A `SessionStart` hook (matchers `startup`, `resume`, `clear`, `compact`) runs four `context` commands (plus `log-sweep --bg`, no stdout), because each command's stdout has its own 10,000-char cap (`OUT_MAX`; opencode's `glossary` + `protocol` + `rules --global` + `index` total is capped at `OC_MAX` 28,000 instead) (verified 2026-10-17 with two hooks of about 9.3k chars each, both arrived complete; `context protocol` added 2026-10-25 and `context glossary` 2026-10-27, not re-verified). `context glossary` and `context protocol` have their own caps, so they no longer share `context rules`' budget. `context rules` sheds to stay under its budget (`OUT_WARN` 9,000; opencode `--global`: `OC_MAX` minus the index, protocol and glossary output): first the `recent` line, then the backlog list, then plain rules in filename order, one pass: body if it fits, else its own `not loaded (budget): <abs bank path>/rules/<scope>/<slug>.md - Read it when relevant` line (absolute, the agent's cwd is the repo), else the rule joins one collapsed line per dir `<N> rules not loaded (budget): <abs dir>/ - Read the ones relevant`; room for collapsed lines is reserved, the pass continues past a miss so a later shorter rule can still load, and `cap()` at `OUT_MAX` stays the last resort (see [D18](../../proposals/2026-10-24-memory-layers.md)); `check` warns on any `not loaded` line; the claimed backlog item and the curate nudge are always kept in full:
  1. `node "$BANK_FRAMEWORK/bin/bank.mjs" context glossary`: `protocol/glossary.md` (term definitions, printed before the protocol) with resolved paths; prints nothing when no bank.
  2. `node "$BANK_FRAMEWORK/bin/bank.mjs" context protocol`: `protocol/protocol.md` with resolved paths; prints nothing when no bank.
  3. `node "$BANK_FRAMEWORK/bin/bank.mjs" context rules`: project rules, claimed backlog item in full, backlog list, the nudge.
  4. `node "$BANK_FRAMEWORK/bin/bank.mjs" context index`: the INDEX.
- `SessionEnd` hook runs `log-stub`, then `sync --bg` (`hooks/hooks.json`); `PreCompact` runs `log-stub` only. `log-stub` is a crash-proof pointer for the curator, not a curator run (ADR 0032 keeps curation manual). opencode does not sync. `SessionEnd` misses only a killed process; it sets `closed` for any `reason` (documented: clear, resume, logout, prompt_input_exit, other), a killed process sets nothing and keeps the waits.
- `UserPromptSubmit`, `Stop` and `PreCompact` hooks run `node "$BANK_FRAMEWORK/bin/bank.mjs" context-guard`.
- A `PreToolUse` hook (matcher `Bash`) runs `node "$BANK_FRAMEWORK/bin/bank.mjs" git-guard`: denies `git push` if its PR is merged and denies `git checkout`/`switch` to another branch in the main checkout.
- `bank.mjs check` enforces the INDEX and backlog line budgets (rules over budget (`RULES_MAX` in code) warns) and that each CC-hook `context` output (`protocol`, `rules`, `index`) stays under 10,000 chars (warns at 9,000) and that opencode `glossary` + `protocol` + `rules --global` + `index` stays under 28,000 total; it prints one `size glossary:` and one `size protocol:` info line (checked once, scope-independent) and a `size <scope>:` info line per scope (context rules, index, opencode total).
- Auto-memory is a second, CLI-specific writer. Turn it off (`autoMemoryEnabled: false` or `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`) only after the bank is live.
- `/curate` is the standalone skill `$BANK_FRAMEWORK/agent-skills/curate/SKILL.md`, linked to `~/.claude/skills/curate` (Claude Code; opencode also reads that dir). Not in the plugin: plugin skills are namespaced (`/luna-bank:curate`) and Claude Code-only; `agent-skills/` is outside the plugin's auto-scanned `skills/`. pi serves the same dir through the adapter's `resources_discover` `skillPaths` — no symlink (see [pi](#pi)). It runs the [curator](curator.md).

## opencode

Parity (opencode 2.0.26; facts: bank `knowledge/global/opencode-v2.md`):

| Claude Code | opencode | Status |
|---|---|---|
| global rules (`~/.claude/rules/bank`) + `context rules`/`index` at SessionStart | `context` hook: `context rules --global` + `context index` into the system prompt, once per session | done |
| `log-stub` at SessionEnd/PreCompact | `log-stub` at turn end, compaction; main sessions only; no session end, so `closed` comes from `/log final` | done |
| log-stub `signals:` (transcript) | yes, via `opencode session export <id>` temp-file export | done |
| `context-guard` at UserPromptSubmit/Stop | last `session.step.ended` tokens, checked at turn end, warning in system prompt until compaction; lost between `opencode run --standalone` turns (per-server memory) | done |
| `/curate` skill (`~/.claude/skills/curate`) | same dir is read by opencode | done |
| user-only skills (`/handoff`, `/log`, `/overview`) | `~/.config/opencode/commands/<name>.md` symlink to SKILL.md (opencode 2.0.26 hides `disable-model-invocation` skills and has no skill slash commands) | done |
| subagents `~/.claude/agents/*.md` | `agents/*.md` in this repo, dual frontmatter; link into both dirs | file done, links open |
| curate agents `curate-extractor`, `curate-writer`, `curate-drafter` (`agent-skills/curate/agents/`) | same names; `bank setup` links the 3 files into `~/.claude/agents/` and, when `~/.config/opencode` exists, `~/.config/opencode/agents/`; the plugin does not ship them; unknown agent type: run `bank setup`, restart the session | done |
| auto-memory off | no memory plugin in `opencode.json` `plugin` (checked 2026-10-23) | done |

Live opencode tests use only `-m jet-helix/bedrock/eu.anthropic.claude-haiku-5-5`.

A plugin calls the same script at session start, and `log-stub` (JSON `{session_id, cwd, hook_event_name}`) via detached spawn on compaction and on `session.execution.succeeded` (turn end; v2 has no `session.idle`), read via `ctx.event.subscribe()`. Stubs skip subagent sessions (`parentID` set), write `transcript: opencode session export <id>`, and keep the stub (header notes the log). Known gap: subagent transcript files exist only for Claude Code (pi unverified). Context guard: the adapter keeps the last `session.step.ended` tokens (input + cache read + cache write) and, at turn end, runs `context-guard` with `{tokens}`; a warning stays in the system prompt until compaction. Verified 2026-10-17 (2.0.26, threshold lowered in a copy). Shared agents: `agents/*.md` carry both formats (Claude `name`/`disallowedTools`, opencode `mode: subagent`/`permission`); opencode drops an agent whose frontmatter has `tools:` as a list string or lacks `mode` (probed 2026-10-17).

## pi

Parity (pi 1.4.0, npm `@earendil-works/pi-coding-agent`; ADR [0038](../../adr/0038-pi-coding-agent-adapter.md); adapter: `adapters/pi/bank.ts`):

| Claude Code | pi | Status |
|---|---|---|
| SessionStart context (four commands) | `before_agent_start`: `context glossary`, `context protocol`, `context rules --global`, `context index` run on the first run per session; output cached and appended to the returned `systemPrompt` on every run (pi resets it per run); no re-read at compaction | done |
| `log-stub` at SessionEnd/PreCompact | `session_shutdown` spawns log-stub (`pi SessionEnd`: sets `closed`, misses only SIGKILL) then `sync --bg`, both detached, spawned immediately in that order; `session_before_compact` + `session_compact` each spawn log-stub (`pi compaction`), deduped to one stub by session id | done |
| log-stub `signals:` (transcript) | session JSONL read directly via `ctx.sessionManager.getSessionFile()` (`bin/stub-pi.mjs`), no export step | done |
| `context-guard` at UserPromptSubmit/Stop | `agent_settled`, tokens from `ctx.getContextUsage()`; the warning rides the system prompt until compaction clears it | done |
| `git-guard` at PreToolUse | `tool_call` on bash (`event.toolName`); a deny reply maps to `{ block: true, reason }` | done |
| skills (`~/.claude/skills/curate`) | `resources_discover` returns `skillPaths: [<checkout>/agent-skills]`, no symlinks; user-only via `disable-model-invocation: true` | done |
| subagents `~/.claude/agents/*.md` | none: pi has no bank adapter for subagent sessions — they get no context and write no stubs | gap |

Install: `bank setup` links `~/.pi/agent/extensions/bank.ts` → `adapters/pi/bank.ts`, user level only, gated on `~/.pi` existing (`bin/setup.mjs:71-72`); a project-local `.pi/extensions/` install loads only after the project is trusted, so it would be silently inert.

Budgets: pi injects the same four outputs as opencode (glossary + protocol + `rules --global` + index); the opencode total and `OC_MAX` cover it, no new check budget (`bin/check.mjs:104-112`).

Package pin: `@earendil-works/pi-coding-agent`; the npm names `pi` and `@mariozechner/pi` are unrelated packages (ADR 0038).

The adapter spawns `node bin/bank.mjs` per event, never imports (process boundary); every context command self-bounds at 5 s, log-stub and `sync --bg` spawn detached and unref'd. Stub input carries `hook_event_name: 'pi SessionEnd'` or `'pi compaction'` plus the transcript path; `bin/stub.mjs` picks the pi source (`bin/stub-pi.mjs`) and `isSessionEnd` treats `'pi SessionEnd'` like Claude's `SessionEnd`.

## Reference

- Memory docs: https://code.claude.com/docs/en/memory
- SessionStart hook: https://code.claude.com/docs/en/hooks#sessionstart
- Env (optional overrides): `BANK_FRAMEWORK` (default `~/.config/luna-bank/framework`), `MEMORY_BANK` (default `~/.config/luna-bank/bank`, then `~/bank`).
