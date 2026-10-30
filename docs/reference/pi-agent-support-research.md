# pi coding agent: support research for a luna-bank adapter

Date of verification: 2026-10-30.
Primary sources: GitHub repo cloned to `/tmp/pi-src` at commit `318d9add68c341f1605d19e88c15f9c285959664` (2026-10-30, "docs(chord): one failed list in load and reload"); npm registry JSON for `@earendil-works/pi-coding-agent` and `@mariozechner/pi`; docs under `packages/coding-agent/docs/` cited as `pi-docs/<file>.md`.
Repo layout note: `pi-docs/extensions.md` is 3,260+ lines and is the canonical extension reference; this file cites its line anchors.

## Verdict

An adapter can be built, and pi is in several ways a better host than opencode for it.
Pi has a full in-process TypeScript extension API with the exact lifecycle events the bank needs (`session_start`, `session_shutdown`, `before_agent_start`, `turn_end`/`agent_settled`, `session_before_compact`/`session_compact`, `tool_call`/`tool_execution_end`, `input`), a first-class way to inject context into the system prompt per run, and session JSONL on disk with a documented format.
The natural port is one extension file (`~/.pi/agent/extensions/bank.ts` or a project `.pi/extensions/`) that spawns `node bin/bank.mjs <subcommand>` per event, same contract as the opencode adapter; there is no blocking gap.

Nothing blocks the port.
The two things to design around, neither a blocker: extension event handlers are awaited in-process, so the adapter must spawn `bank.mjs` detached or with `pi.exec(..., { timeout })` to avoid stalling the agent loop (pi has no built-in handler timeout); and project-local extensions under `.pi/extensions/` load only after the project is trusted, so `bank setup` should install the extension at user level (`~/.pi/agent/extensions/`), which loads unconditionally.

## Mapping table

| Bank adapter need | Claude Code | opencode | pi mechanism | Gap |
|---|---|---|---|---|
| Inject context at session start | `SessionStart` hooks, 4 commands | `context` hook into system prompt | `before_agent_start` handler returns `systemPrompt: event.systemPrompt + <bank context>` (per run; pi diffs sections and patches, so cost is one system-message patch, not a full cache miss) | none |
| Log-stub at session end | `SessionEnd` hook | turn end (`session.execution.succeeded`) + compaction | `session_shutdown` (reason `quit` covers Ctrl+C, Ctrl+D, SIGHUP, SIGTERM); `session_before_compact`/`session_compact` for the compact case | none; SIGKILL misses, same as Claude Code |
| Stub on turn end (opencode parity) | n/a | turn end | `agent_settled` or `turn_end` | none |
| Context-guard tokens | `UserPromptSubmit`/`Stop` transcript tail | last `session.step.ended` tokens | `ctx.getContextUsage()` returns `{ tokens, ... }` from last assistant usage; check at `agent_settled` | none |
| git-guard (deny bash) | `PreToolUse` hook, `permissionDecision: deny` | `tool.call.block` | `tool_call` handler returns `{ block: true, reason }` | none |
| Transcript for stub signals | read JSONL directly | `opencode session export <id>` temp file | read the session JSONL directly (`ctx.sessionManager.getSessionFile()`, env `PI_SESSION_FILE` for shell commands); format documented | none |
| Session id | hook JSON `session_id` | `session.info.id` | `ctx.sessionManager.getSessionId()`; env `PI_SESSION_ID` for shell tools | none |
| Skills dir | `~/.claude/skills` symlink | `~/.config/opencode/command/*.md` symlinks | `~/.pi/agent/skills/` natively reads SKILL.md (Agent Skills spec); or an extension returns `skillPaths` from `resources_discover` to point at the bank's skills without symlinks | none |
| `/curate`, `/handoff`, user-only skills | skill dir | commands dir | `<agent-dir>/skills/` + `disable-model-invocation: true` frontmatter for user-only skills | none |
| Global rules symlink | `~/.claude/rules/bank` | loaded via `context` hook | `~/.pi/agent/AGENTS.md` (user-level context file), or inject via `before_agent_start` | pi has no rules-dir concept; injection is the way |

## Findings per question

### 1. What is pi today

- The repo has moved: `github.com/badlogic/pi-mono` redirects to `github.com/earendil-works/pi` (verified by redirect on fetch, 2026-10-30). The org is `earendil-works`, repo `pi`, 7,272 commits on `main`, latest commit 2026-10-30 (same day as verification), MIT license.
- The npm package is `@earendil-works/pi-coding-agent`, current version 1.4.0, engines `node >=22.19.0`, MIT, published via GitHub Actions OIDC trusted publishing with provenance attestations (registry JSON, 2026-10-30).
- The old npm name `@mariozechner/pi` (0.70.6) is now a different package entirely: "CLI tool for managing vLLM deployments on GPU pods" under `packages/pods`, repository field still pointing at badlogic/pi-mono. Do not use it as a reference; the legacy `@mariozechner/*` import names still resolve inside pi extensions (pi-docs/extensions.md "Available Imports").
- Install: `curl -fsSL https://pi.dev/install.sh | sh`, or `npm install -g --ignore-scripts @earendil-works/pi-coding-agent`, or `nix run github:earendil-works/pi/stable` (README, "Getting started").
- Maturity: very active (daily commits; commit on the day of verification), 119k stars, 15.3k forks per the GitHub page banner. Monorepo packages: `pi-ai` (providers), `pi-agent-core` (agent runtime), `pi-coding-agent` (the CLI), `pi-tui`, `pi-durable`, `pi-mcp`, `pi-telemetry`, `chord`.

### 2. Extension model

Pi's extension model is in-process TypeScript/JavaScript modules, not hooks or subprocess-per-event.

- File locations (pi-docs/extensions.md "Extension Locations"): `~/.pi/agent/extensions/*.ts|*.js` (global, also `*/index.ts` or a `package.json` with a `pi.extensions` field one level deep), `.pi/extensions/...` (project-local, loaded only after project trust), or paths listed in `settings.json` under `packages` (`npm:@foo/bar@1.0.0`, `git:...`) and `extensions`. Test with `pi -e ./my-extension.ts`.
- Shape: `export default function (pi: ExtensionAPI) { ... }` registering event handlers, tools, commands, shortcuts, providers, renderers (pi-docs/extensions.md "Quick Start"). Async factories and long-lived resources with shutdown are supported. Node built-ins and npm deps resolve (pi-docs/extensions.md "Available Imports").
- Lifecycle events available (pi-docs/extensions.md "Events", lines 295-1148):
  - Session: `session_start` (reason `startup|reload|new|resume|fork`), `session_shutdown` (reason `quit|reload|new|resume|fork`), `session_before_switch`, `session_before_fork`, `session_info_changed`, `session_before_compact` / `session_compact` / `session_compact_failed` (compaction can be cancelled or given a custom summary), `session_before_tree` / `session_tree`, `session_compact`.
  - Run: `input` (intercept/transform user text), `before_agent_start` (inject a message and/or modify the system prompt), `agent_start` / `agent_end` / `agent_before_settle` / `agent_settled`, `turn_start` / `turn_end`.
  - Per model request: `context` (modify conversation messages), `context_with_system` (own the full transcript including the prompt), `before_provider_headers`, `before_provider_request`, `after_provider_response`, `provider_stream_event`, `message_start/update/end`, `cache_warming_decision`.
  - Tools: `tool_call` (can block or mutate input), `tool_execution_start/update/end`, plus custom tool registration with an `execute` that can be overridden for built-in tools.
- Context injection at session start: yes, two ways. `before_agent_start` fires before every run and its handler returns `{ message, systemPrompt }`; the docs state the returned `systemPrompt` is chained across extensions and that pi diffs prompt sections and appends one system-message patch when only sections change (pi-docs/extensions.md, "before_agent_start", lines 601-640). For durable prompt text there are also `SYSTEM.md` (replaces the prompt) and `APPEND_SYSTEM.md` (appends) in `<agent-dir>` and `.pi/` (pi-docs/configuration.md).
- MCP: supported natively (`mcp.json` at user and project level, `pi.registerMcpServer(name, config)`); not the right vehicle for the bank, which is file- and subprocess-based, but present.

### 3. Subprocess per event

Yes, trivially, because the extension is arbitrary Node code loaded into the pi process.

- Extensions can use `node:child_process` directly (Node built-ins are available; pi-docs/extensions.md "Available Imports").
- Pi also ships `pi.exec(command, args, options?)` returning `{ stdout, stderr, code, killed, truncated }` with `signal` and `timeout` options (terminate), `cwd`, and `maxBuffer` (default 256 MiB); a command ignoring SIGTERM gets SIGKILL after 5 seconds (pi-docs/extensions.md "pi.exec", lines 1869-1880).
- Timeouts: there is no built-in timeout on event handlers themselves; handlers are awaited in load order, and the docs warn that "Notification handlers should not perform slow work on a streaming event" and "Transform handlers should preserve fields they do not intentionally own" (pi-docs/extensions.md "Handler Composition", lines 400-415). The adapter must bound every `bank.mjs` spawn itself: `pi.exec` with `timeout`, or detached spawn with the opencode adapter's fire-and-forget pattern for log-stub.
- Error handling semantics: "Extension errors are logged, agent continues" (pi-docs/extensions.md "Error Handling", line 3215). A throwing handler does not crash the session; `tool_call` errors block the tool (fail-safe), `user_bash` errors block the command.

### 4. Sessions on disk

- Location: `~/.pi/agent/sessions/--<path>--/<timestamp>_<session-id>.jsonl`, `<session-id>` a UUID by default, settable via `--session-id` or the SDK (pi-docs/session-format.md "File Location").
- Format: JSONL, first line a `SessionHeader` `{"type":"session","version":3,"id":...,"cwd":...}`, then a tree of typed entries (`message`, `model_change`, `thinking_level_change`, `usage`, compaction, custom) linked by `id`/`parentId`; version 3 is current, older sessions auto-migrate on load (pi-docs/session-format.md). Assistant messages carry `usage`, so token counts are directly readable from the transcript - the log-stub `signals:` and context-guard logic map cleanly.
- A background process can read them: they are plain files, and the format is documented (unlike opencode, which needs a session export through the CLI).
- Session id env vars: `PI_SESSION_ID` and `PI_SESSION_FILE` are set for commands run by the `bash`/`powershell` tools only, not for user `!` commands and not as a process-wide marker for extensions (pi-docs/environment-variables.md "Shell Tool Session Environment"). Inside an extension, use `ctx.sessionManager.getSessionId()` and `ctx.sessionManager.getSessionFile()` (pi-docs/extensions.md `before_provider_headers` example). Process markers `AI_AGENT=pi` and `PI_CODING_AGENT=true` are inherited by child processes but are not session-specific.
- The session file path is also on the header: `event.previousSessionFile` on `session_start` for `new`/`resume`/`fork`, and `ctx.sessionManager.getSessionFile()` (unset for ephemeral sessions).

### 5. Instructions loading

- Context files: pi loads `AGENTS.override.md` > `AGENTS.md` / `CLAUDE.md` from the agent directory (`~/.pi/agent/`), the working directory, and parent directories; `AGENTS.override.md` replaces the others only in its own directory; discovery does not require project trust (pi-docs/configuration.md "Context files"). So existing AGENTS.md/CLAUDE.md conventions work out of the box.
- System prompt control: `~/.pi/agent/SYSTEM.md` replaces the default system prompt, `APPEND_SYSTEM.md` appends; the trusted project `.pi/` file takes precedence over the agent-dir file (pi-docs/configuration.md).
- Dynamic per-session injection: yes, via `before_agent_start` returning `systemPrompt` or mutating `event.systemPromptOptions` (sections, `promptGuidelines`, selected tools); pi diffs the resulting sections against what the model already has and appends a small patching system message, preserving the cached prefix for models that accept mid-conversation system messages (pi-docs/extensions.md "before_agent_start", lines 626-640). `context_with_system` gives full per-request control of the transcript including the prompt.
- Skills: SKILL.md directories implementing the Agent Skills spec, discovered from `<agent-dir>/skills/` and `.pi/skills/` (project), advertised by name/description, loaded on demand; `disable-model-invocation: true` frontmatter makes a skill user-only, exactly matching the bank's `/curate`, `/handoff`, `/overview` split (pi-docs/skills.md). An extension can contribute additional skill paths at runtime from the `resources_discover` event by returning `skillPaths` (pi-docs/extensions.md "resources_discover") - this is a cleaner mechanism than the symlink chain used for Claude Code and opencode.

### 6. Blockers

None found. Considerations for the port:

- No built-in handler timeout: a slow `bank.mjs` spawn would stall the event chain; the adapter must self-bound (detached spawn for log-stub, `pi.exec` `timeout` for context commands). This is exactly what the opencode adapter already does.
- Project trust gates `.pi/extensions/`: a project-local install silently does nothing until the user trusts the project; user-level install (`~/.pi/agent/extensions/`) avoids this and matches how `~/.claude/rules/bank` works for Claude Code.
- `session_shutdown` fires on quit/reload/new/resume/fork and exit covers Ctrl+C, Ctrl+D, SIGHUP, SIGTERM (pi-docs/extensions.md "Lifecycle Overview"); only SIGKILL misses it - same exposure as Claude Code's `SessionEnd`, strictly better than opencode which has no session end at all.
- Extension errors are swallowed into logs, so a broken bank extension degrades silently; check for the stub/notifier output when verifying a live install.
- No native rules-directory concept: the bank's global rules reach pi only through injected context (`before_agent_start`) or the `~/.pi/agent/AGENTS.md` context file; the "not loaded (budget)" shed logic in `context rules` transfers, but the symlinked rules-dir load path does not exist.
- The prompt named npm package `pi` / `@mariozechner/pi`: both names are wrong today. `pi` on npm is unrelated; `@mariozechner/pi` was repurposed. Use `@earendil-works/pi-coding-agent`.

## Adapter sketch (for the follow-up plan)

One TypeScript extension, `~/.pi/agent/extensions/bank.ts`, in the opencode adapter's style (spawn, never import):

- `before_agent_start` (first run only, track a per-session flag reset in `session_start`): `pi.exec('node', [BANK, 'context', 'glossary'| 'protocol' | 'rules' | 'index'], { timeout: 5000 })`, append outputs to `event.systemPrompt`.
- `session_shutdown` (reason `quit` or always): detached spawn of `bank.mjs log-stub` with JSON `{ session_id, cwd, hook_event_name: 'pi' }` on stdin, plus `bank.mjs sync --bg`.
- `agent_settled`: read `ctx.getContextUsage()`, run `context-guard` with `{ tokens }`, surface the warning via a returned entry or the UI.
- `session_before_compact`/`session_compact`: run `log-stub` as on PreCompact.
- `tool_call` for bash: run `git-guard` with the command, return `{ block: true, reason }` on deny.
- `resources_discover`: return `skillPaths: ['$MEMORY_BANK_AGENT_SKILLS']` if adopting without symlinks.
- Transcript path for stub signals: `ctx.sessionManager.getSessionFile()` JSONL, read directly.
