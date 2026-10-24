# Memory: adapters

CLI specifics live in adapters; the logic is in one CLI-neutral script. Any CLI that can run a script at session start can use the bank.

## Script

One script, `$BANK_FRAMEWORK/bin/bank.mjs`. Budgets are constants in it; there is no config file.
Reads data from the bank: `$MEMORY_BANK`, else `~/.config/luna-bank/bank` (symlink made by `bank setup`), else `~/bank`. Code lives at `$BANK_FRAMEWORK`, else `~/.config/luna-bank/framework` (symlink). `bank setup [--dry]` creates the bank skeleton, these links, `~/.local/bin/bank`, skill/rules links, installs the plugin via `claude plugin` and, when `~/.config/opencode` exists, the opencode links; idempotent, never overwrites, exit 1 on conflict or failed `check`.

| Subcommand | Does | Exit |
|---|---|---|
| `context rules` | prints the protocol first, then project rules without `paths:`, the claimed backlog item in full, then other open items as a list (sorted taken first, `prio`, id; ≤30 lines), the nudge; Claude Code: also mirrors project `paths:` lessons ([below](#claude-code)) | always 0; a problem becomes one printed line |
| `context index` | prints `# INDEX: knowledge notes under <bank>/knowledge (search: node "<framework>/bin/bank.mjs" search <terms>; VI ok; on "# mode: fts-only" translate terms to English; fails or exits non-zero: rg -i <terms> "<bank>/knowledge")` (when ≥1 note) then INDEX computed from `summary:` of notes in `knowledge/global/` + `knowledge/<project>/` (skips `invalid_at`); at most 120 lines of at most 80 chars | always 0 |
| `log-stub` | reads a session-end hook's JSON on stdin; project from the hook's `cwd`; skips a session with no user text in its transcript (missing, empty, `/clear`); if the session wrote no log into `work/<project>/log/` (Write/Edit or Bash redirect there, or a log changed since the session started whose first line is in one of its Write/Bash inputs), writes `<date>-<HHMM>-stub-<id>.md` with session id, transcript path, cwd, branch; the stub body counts user turns and tool uses and quotes bounded excerpts, each line clipped to 160 chars and secret-redacted: user prompts (turn 1, post-interrupt and mid-session turns, capped at 8 lines: turn 1 + latest 7, a `(+k omitted)` line marks dropped middle turns), denied commands, bank writes, and the final assistant message (`assistant final:`, up to 10 lines, last lines of the last assistant text; opencode exports carry it only when they have assistant `text`); rewritten when it has signals; a later run that sees a log removes the stub; at `SessionEnd` (Claude, for any `reason`), sets frontmatter `closed: <ISO timestamp>` on every log this session wrote with a Write/Edit tool call (logs written only via Bash or matched by heading are not closed: parallel sessions share the dir) or on the stub it writes (a killed process sets nothing; `PreCompact` does not set `closed`); at `SessionEnd` (Claude) and on every run (opencode) it also counts signals from the transcript (same Bash command string run ≥3 times, classifier outage, denials [classifier deny, hook block, user reject] / `permission.rejected`, tool errors with up to 3 first error lines [Bash exit 1 skipped], error classes summed ≥3, interrupts / `aborted` ≥3, longest Bash wait ≥120s incl. approval wait; constants in `bin/bank.mjs`) and, over threshold, writes a `signals:` section into the stub, kept even when the session wrote a log (header: transcript is for signals only); reads Claude Code JSONL or opencode export (`opencode session export <id>` via temp file); does nothing if `$MEMORY_BANK` is missing | always 0 |
| `log-close <file>` | adds or updates frontmatter `closed: <ISO timestamp>` on `<file>` so curate prep can take it at once; idempotent | always 0 |
| `context-guard` | reads hook JSON on stdin (Claude UserPromptSubmit/Stop transcript tail, or `tokens` from opencode); a `compact_boundary` line ends the tail scan, its `postTokens` count; warns when tokens reach CTX_WARN (Stop: once per session in hook loop, PreCompact resets it; message says "Write the bank log now, then ask the user to run /handoff and then /clear before auto-compact"); output in `hookSpecificOutput.additionalContext` | always 0 |
| `git-guard` | reads a PreToolUse hook JSON on stdin for Bash commands; denies `git push` on branches whose PR is already MERGED (gh pr view) and `git checkout`/`switch` to another branch in the main checkout (keeps it on its branch; parallel sessions share it); the `Co-Authored-By: Claude` commit-trailer rule is disabled by default (set `BANK_GIT_GUARD_COAUTHOR=1` to re-enable; replaced by Claude Code's attribution config); blocks via `hookSpecificOutput.permissionDecision = 'deny'` | always 0 |
| `check` | lint: line budgets (INDEX 120, each backlog item ≤~20 lines; rules over 100 lines only warns, /curate trims), required frontmatter, lesson `source` rules, each CC-hook `context` output (`rules`, `index`) under 10,000 chars (warn at 9,000), opencode `rules --global` + `index` total under 20,000 (warn at 16,000), likely secrets in any bank `.md` (prints `file:line` and pattern, never the value) | non-zero on any failure; a backlog item over 20 lines or rules over 100 lines only warns |
| `curate prep` | lists uncurated logs, classifies kind (`read`, `signals`), skips fresh logs (<45m) and live transcripts (<1h) into summary counts (not a log or stub with `closed` and mtime within 5s of it), makes no commit and deletes nothing (`--units` writes the run dir `.cache/curate/<run>/`; no-log stubs without signals are listed as noise); `--all` discovers repo roots across projects | 0 on success; 2 on bad args |
| `sync` | snapshots dirty `work/` files (`bank: snapshot <YYYY-MM-DD>`, holding back secrets), rebases with `--autostash`, and pushes the bank repository against origin (`--dry` previews without changing state); skips cleanly if no remote; aborts on rebase conflict or untracked files the rebase would overwrite; on autostash conflict keeps the stash and names its SHA, not pushed | 0 on success (or no remote / up to date); 1 on snapshot failure, conflict, or error |

`ponytail:` budgets are constants. Add a config file only when a second bank needs different budgets.

## Claude Code

- Global rules load natively: `~/.claude/rules/bank` → `$MEMORY_BANK/rules/global/` (symlink; no size cap, no copy step). Verified 2026-10-16 (Claude Code CLI): plain rules load at start, `paths:` rules load on a matching `Read`, no approval prompt. The docs' symlink limit applies to project `.claude/rules/`.
- A `SessionStart` hook (matchers `startup`, `resume`, `clear`, `compact`) runs two commands, because each command's stdout has its own 10,000-char cap (`OUT_MAX`; `rules --global` for opencode is capped at `OC_MAX` 20,000 instead) (verified 2026-10-17: two hooks of about 9.3k chars each both arrived complete). `context rules` sheds to stay under its budget (`OUT_WARN` 9,000; opencode `--global`: `OC_MAX` minus the index output): first the `recent` line, then the backlog list, then plain rules in filename order, one pass: body if it fits, else its own `not loaded (budget): <abs bank path>/rules/<scope>/<slug>.md - Read it when relevant` line (absolute, the agent's cwd is the repo), else the rule joins one collapsed line per dir `<N> rules not loaded (budget): <abs dir>/ - Read the ones relevant`; room for collapsed lines is reserved, the pass continues past a miss so a later shorter rule can still load, and `cap()` at `OUT_MAX` stays the last resort (see [D18](../../proposals/2026-10-24-memory-layers.md)); `check` warns on any `not loaded` line; the protocol, the claimed backlog item and the curate nudge are always kept in full:
  1. `node "$BANK_FRAMEWORK/bin/bank.mjs" context rules`: the protocol first, then project rules without `paths:`, claimed backlog item in full, backlog list, the nudge.
  2. `node "$BANK_FRAMEWORK/bin/bank.mjs" context index`: the INDEX.
- `SessionEnd` and `PreCompact` hooks run `node "$BANK_FRAMEWORK/bin/bank.mjs" log-stub`: a crash-proof pointer for the curator, not a curator run (ADR 0032 keeps curation manual). `SessionEnd` misses only a killed process; it sets `closed` for any `reason` (documented: clear, resume, logout, prompt_input_exit, other), a killed process sets nothing and keeps the waits.
- `UserPromptSubmit`, `Stop` and `PreCompact` hooks run `node "$BANK_FRAMEWORK/bin/bank.mjs" context-guard`.
- A `PreToolUse` hook (matcher `Bash`) runs `node "$BANK_FRAMEWORK/bin/bank.mjs" git-guard`: denies `git push` if its PR is merged and denies `git checkout`/`switch` to another branch in the main checkout. The `Co-Authored-By: Claude` commit-trailer rule is disabled by default (`BANK_GIT_GUARD_COAUTHOR=1` re-enables; replaced by Claude Code's attribution config).
- Command 1 also mirrors project `paths:` lessons into `<repo>/.claude/rules/bank/`:
  - atomic: write a temp dir, then rename;
  - files read-only, with header "generated from $MEMORY_BANK; edit there";
  - the path is added to the exclude file from `git rev-parse --git-path info/exclude` (one file shared by all worktrees of the repo);
  - skipped when not a git repo.
  - Risk: tools that ignore `.git/info/exclude` (`npm pack`, docker build context) can ship the mirror.
- Verified 2026-10-17: a `paths:` rule copied during `SessionStart` loads in the same session on a matching `Read`; a plain rule copied the same way loads only next session. That is why plain project rules go through stdout, not the mirror.
- `bank.mjs check` enforces the INDEX and backlog line budgets (rules over 100 lines warns) and that each CC-hook `context` output stays under 10,000 chars (warns at 9,000) and that opencode `rules --global` + `index` stays under 20,000 total (warns at 16,000).
- Auto-memory is a second, CLI-specific writer. Turn it off (`autoMemoryEnabled: false` or `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`) only after the bank is live.
- `/curate` is the standalone skill `$BANK_FRAMEWORK/agent-skills/curate/SKILL.md`, linked to `~/.claude/skills/curate` (Claude Code; opencode also reads that dir). Not in the plugin: plugin skills are namespaced (`/luna-bank:curate`) and Claude Code-only; `agent-skills/` is outside the plugin's auto-scanned `skills/`. pi reads `~/.agents/skills` (link there when adopted). It runs the [curator](curator.md).

## opencode

Parity (opencode 2.0.26; facts: bank `knowledge/luna-bank-framework/opencode-v2.md`):

| Claude Code | opencode | Status |
|---|---|---|
| global rules (`~/.claude/rules/bank`) + `context rules`/`index` at SessionStart | `context` hook: `context rules --global --no-mirror` + `context index` into the system prompt, once per session | done |
| `paths:` lessons via mirror + native load on `Read` | `execute.after` on `read`: `context paths <file>` appended to the result, once per session, again after compaction | done |
| `log-stub` at SessionEnd/PreCompact | `log-stub` at turn end, compaction; main sessions only; no session end, so `closed` comes from `/log final` | done |
| log-stub `signals:` (transcript) | yes, via `opencode session export <id>` temp-file export | done |
| `context-guard` at UserPromptSubmit/Stop | last `session.step.ended` tokens, checked at turn end, warning in system prompt until compaction; lost between `opencode run --standalone` turns (per-server memory) | done |
| `/curate` skill (`~/.claude/skills/curate`) | same dir is read by opencode | done |
| user-only skills (`/handoff`, `/log`) | `~/.config/opencode/commands/<name>.md` symlink to SKILL.md (opencode 2.0.26 hides `disable-model-invocation` skills and has no skill slash commands) | done |
| subagents `~/.claude/agents/*.md` | `agents/*.md` in this repo, dual frontmatter; link into both dirs | file done, links open |
| auto-memory off | no memory plugin in `opencode.json` `plugin` (checked 2026-10-23) | done |

A plugin calls the same script at session start, and `log-stub` (JSON `{session_id, cwd, hook_event_name}`) via detached spawn on compaction and on `session.execution.succeeded` (turn end; v2 has no `session.idle`), read via `ctx.event.subscribe()`. Stubs skip subagent sessions (`parentID` set), write `transcript: opencode session export <id>`, and remove the stub if the export shows the agent wrote a log (unless signals keep it). Context guard: the adapter keeps the last `session.step.ended` tokens (input + cache read + cache write) and, at turn end, runs `context-guard` with `{tokens}`; a warning stays in the system prompt until compaction. Verified 2026-10-17 (2.0.26, threshold lowered in a copy). Shared agents: `agents/*.md` carry both formats (Claude `name`/`disallowedTools`, opencode `mode: subagent`/`permission`); opencode drops an agent whose frontmatter has `tools:` as a list string or lacks `mode` (probed 2026-10-17).

## Reference

- Memory docs: https://code.claude.com/docs/en/memory
- SessionStart hook: https://code.claude.com/docs/en/hooks#sessionstart
- Env (optional overrides): `BANK_FRAMEWORK` (default `~/.config/luna-bank/framework`), `MEMORY_BANK` (default `~/.config/luna-bank/bank`, then `~/bank`).
