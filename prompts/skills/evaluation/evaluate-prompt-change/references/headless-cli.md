# Headless CLI runs

Every run: a sandbox bank in `MEMORY_BANK`, a bounded time and cost, and output parsed by script.
To start a worker, use `orca orchestration worker-start`; these commands are for direct smokes, probes and evals only.

## Claude
- Pass a 9router tier alias: `--model role-fast`, never a bare model name (`haiku`) or a vendor id.
- Pass an explicit env allowlist (`env -i ... claude -p ...`): `PATH`, `HOME`, `TMPDIR`, `CLAUDE_CONFIG_DIR`, `MEMORY_BANK`, plus the `ANTHROPIC_*` keys of the `env` block of `~/.claude/settings.json`; never spread `process.env`: it leaks the terminal's `ORCA_*` run binding into the sample.
- For a run that calls tools, add `--dangerously-skip-permissions`, in a sandbox only: an empty `CLAUDE_CONFIG_DIR` has no allow list, so every tool call is denied.
- Bound cost with `--max-budget-usd <cap>`; for a transcript, add `--output-format stream-json --verbose`.
- When the run must see `orca` fail, run it under `sandbox-exec` with the profile `(version 1) (allow default) (deny process-exec (subpath "/Applications/Orca.app"))`: a PATH shim loses to claude's shell snapshot.
- After the run, `orca orchestration worker-list` shows no stray worker.

## OpenCode
- Add `< /dev/null` to every `opencode run`: without it the run waits on stdin and prints nothing.
- Bound time with `perl -e 'alarm 200; exec @ARGV' opencode run ...`: macOS has no `timeout`; exit 142 means the alarm fired.
- Pass `-m <provider/model>`, `--format json`, `--auto`; a jet-general model (`jet-general/deepseek-v4p1-flash-1214`) runs with no Jira ticket, and a 9router model comes from `opencode models` (`9router/role-fast`, `9router/role-lead`).
- For a second turn, pass `-s <sessionID>` read from the first run's JSON (`"sessionID":"ses_..."`).
- With a scratch XDG config directory, add `--standalone`: without it the run attaches to the background service and ignores the scratch config.
- Start from the folder holding the files the prompt names: opencode reads `AGENTS.md` and files from its cwd.
- Parse the JSON lines: a `tool` part holds `state.output`, a `text` part the reply, an `error` event the failure.
- An empty run: check `< /dev/null` first, then `--standalone`, then the plugins.
- Never rewrite `~/.config/opencode/opencode.json` or move its plugins without the user's go-ahead; restore with a one-line edit, never a `cp` of an older backup.

## Pi
- Pass `-ne` so only the extension under test loads: `pi -ne -p --mode json`; without it a main-checkout extension also loads and every block injects twice.
- To check injected block order per turn, log `event.systemPrompt` from an extension on `before_agent_start`.

## agy
- `agy -p` and `claude -p` are peer runners chosen by budget: `agy -p` is the default (larger budget); use `claude -p` when the prompt's real reader is Claude and budget allows.
- Run with `agy -p '<prompt>' --dangerously-skip-permissions --output-format stream-json < /dev/null`, bounded with `perl -e 'alarm N; exec @ARGV'`.
- Keep the real `HOME` (`agy` login lives there; setting `HOME` to a sandbox fails with `"Please sign in"`), and isolate the bank with `MEMORY_BANK=<sandbox bank>` only.
- Unset `ORCA_TERMINAL_HANDLE` and `ORCA_AGENT_LAUNCH` unless the run must start workers.
- Parse `stream-json` by script: per-step lines carry `step_type`, and the final line is `{"event":"result","result":{"response":...,"status":"SUCCESS","usage":{...}}}`.
- Set `BANK_DUMP_EVENTS=<dir>` to record each raw hook payload (`adapters/agy/README.md`).
- Known gaps: `agy` has no `PreCompact`, so `pre-compact` guards do not run (`invoke_subagent` bank context and `Stop` ledger hooks are active per `adapters/agy/README.md`).

## Batches
- Run each sample as its own background shell task; never start a second copy of a batch still running.
- When an agent drives the runs, brief it with a cost cap it enforces and tell it not to return before the runs end.

## Settling what a CLI does
- Open the doc page or source file and cite its URL or `path:line`; an adapter comment or an earlier answer is not evidence.
- When no doc or source states it, mark it undocumented and run the CLI to capture the event or output.
- To claim a CLI lacks an option, run it with that option: a config file listing none is not evidence.
- When briefing a researcher or probe agent on a CLI, put these steps in the brief.
