---
name: verify
description: Drive and verify luna-bank-framework end to end across its three user-facing surfaces — the bank CLI, Claude hook stdin/stdout payloads, and bank ui web/HTTP server — in an isolated temporary bank and repo. Use when proving a CLI command, hook guard/ledger behavior, search fallback, or bank ui flow works after changes.
---

# Verify luna-bank-framework

Read [the feature map](features/README.md) before driving a feature. Never drive `~/bank` or an instance not started by this run.

## Launch

Initialize an isolated workspace under `/tmp/bank-verify-$RUN_ID/` (`bank/`, `repo/`, `home/`, `trash/`) and a separate evidence directory `/tmp/bank-verify-evidence-$RUN_ID/`:

```sh
RUN_ID="run-$(date +%s)-$$"
.claude/skills/verify/scripts/verify.mjs launch --run-id "$RUN_ID"        # CLI + hooks only
.claude/skills/verify/scripts/verify.mjs launch --run-id "$RUN_ID" --ui   # also starts bank ui on 127.0.0.1:0
```

`launch` creates git-initialized `bank` and `repo`, seeds baseline files (`knowledge/repo/sample-note.md`, `rules/global/sample-rule.md`, `work/repo/backlog/sample-item.md`, `guards/global/sample-guard/`), and writes `state.json` (plus `ui.pid` and `ui.log` when `--ui` is passed).

Set this exact isolated environment when running `node bin/bank.mjs` from `REPO=/tmp/bank-verify-$RUN_ID/repo`:

```sh
export MEMORY_BANK="/tmp/bank-verify-$RUN_ID/bank"
export HOME="/tmp/bank-verify-$RUN_ID/home"
export BANK_TRASH="/tmp/bank-verify-$RUN_ID/trash"
export OLLAMA_HOST="http://127.0.0.1:1"
export BANK_DEPENDENCY_FETCH="off"
unset CLAUDE_CONFIG_DIR ORCA_TERMINAL_HANDLE ORCA_AGENT_LAUNCH
```

Readiness for `bank ui`: `ui.log` prints `bank ui: http://127.0.0.1:<PORT> (bank <REALPATH_BANK>)`, and `state.json` records `uiPort` and `uiPid`.

## Doctor

Run before driving any feature or whenever state looks off:

```sh
.claude/skills/verify/scripts/verify.mjs doctor --run-id "$RUN_ID"
```

Verifies Node >=22.5, workspace directories exist, `node bin/bank.mjs check` exits `0` in `$REPO`, and (when `ui.pid` exists) the exact PID is alive and `GET /api/state` returns HTTP `200` with `.bank` matching `realpath "$MEMORY_BANK"`. Refuse to drive if `.bank` mismatches (`serve.mjs` exits silently on `EADDRINUSE`).

## Drive

Run from `$REPO` with the isolated env above; see `features/<feature>.md` for exact recipes:

- **CLI**: `node /abs/path/to/repo/bin/bank.mjs <cmd> [args...]`
- **Hooks**: pipe JSON on stdin into `git-guard`, `agent-isolation`, `guard run <moment> --cli claude`, `ledger-hook --cli=claude`, `context-check`, or `log-stub`. Base `PostToolUse` / `SubagentStop` payloads on `adapters/claude/fixtures/*.json` with `cwd` rewritten to `$REPO`.
- **Web UI / HTTP**: drive `http://127.0.0.1:$PORT` with `curl` (include `-H "Host: 127.0.0.1:$PORT"` and `-H "x-bank: 1"` on every non-GET request) or drive `/` in a headless browser using the selectors in `features/bank-ui-crud.md`.

## Evidence

Save proof artifacts under `/tmp/bank-verify-evidence-$RUN_ID/<feature-id>/`:

- **Action + response**: exact command line, exit code, stdout/stderr (or HTTP method, URL, status code, response body).
- **Independent side-effect check**: a second read-only observation of stored state (`git -C "$MEMORY_BANK" log -1 --stat`, file contents or directory listing under `$MEMORY_BANK`, JSONL lines under `$MEMORY_BANK/.cache/guards/` or ledger, or files under `$BANK_TRASH`).
- **Dry-run honesty**: for `setup --dry` or `uninstall --dry`, snapshot `$HOME` before and after to prove no files changed.

## Cleanup

Tear down the run workspace and any `bank ui` PID started by this run; never kill processes by name (`pkill`/`killall`), and never delete `/tmp/bank-verify-evidence-$RUN_ID/`:

```sh
.claude/skills/verify/scripts/verify.mjs cleanup --run-id "$RUN_ID"
```

`cleanup` sends `SIGTERM` (then `SIGKILL` after `BANK_VERIFY_UI_TIMEOUT_MS`, default `5000`) to `ui.pid` only, deletes `/tmp/bank-verify-$RUN_ID/`, and reports the preserved `/tmp/bank-verify-evidence-$RUN_ID/` listing. Run cleanup after failed attempts too.

## Helpers

- `.claude/skills/verify/scripts/verify.mjs`: executable Node >=22.5 ESM script (zero npm deps) implementing `launch [--run-id <id>] [--ui]`, `doctor --run-id <id>`, and `cleanup --run-id <id>`. Env overrides: `RUN_ID`, `BANK_VERIFY_UI_TIMEOUT_MS` (default `5000`), `BANK_VERIFY_POLL_MS` (default `50`).
