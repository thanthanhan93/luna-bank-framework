# pstack on opencode and agy: live probe report

Date: 2026-11-22.
Backlog item: `probe-opencode-agy-sheets-roles`.
Worktree: `.worktrees/probe-opencode-agy-sheets-roles`.
Runs were made by agy workers (`gemini-4-hydrogen-high`) started through Orca, plus Claude and opencode workers for the launch probes.
Raw evidence from the agy workers: `/tmp/probe-q/q1-evidence.md` (206 lines), `/tmp/probe-q/q2-evidence.md` (291 lines).
Both files are outside the repo and may be gone later; the commands and outputs that matter are quoted below.
The lead opened each file and re-checked the sheet line, the `instructions` entry and the agents symlinks itself (commands in each section).
Files created for probes: `/tmp/probe-q/*` only.
Only Claude was probed for Q5; opencode and agy were not probed for the playbook.
Nothing under `~/.config` or `~/.claude` was edited.

## Q1. Does an opencode subagent run on the model its sheet names?

Sheet `/Users/than.an/.config/opencode/pstack-models.md:15`: `swarm workers: jet-executor/glm-5p3-flash`.
`opencode --version`: `v2.3.2`.
Command (run 3; runs 1 and 2 differ only in `-m`), from the worktree, per the bank skill `run-opencode-headless`:

```sh
perl -e 'alarm 200; exec @ARGV' opencode run \
  -m jet-playground/glm-5p3-flash --format json --auto \
  "Invoke the pstack-swarm skill to spawn 1 worker whose sole task is to list the files in agents/ and report them back. Do not edit any files." \
  < /dev/null
```

Result, from `opencode session export` of the parent and child sessions:

| Run | Parent model | Subagent call `model` | Child session model |
| --- | --- | --- | --- |
| 1 | `jet-executor/glm-5p3-flash` | `jet-executor/glm-5p3-flash` | `jet-executor/glm-5p3-flash` (`ses_dfdcaf47…`) |
| 2 | `9router/role-fast` | none | run failed: `provider.auth`, `Invalid API key`, status 401 |
| 3 | `jet-playground/glm-5p3-flash` | `jet-executor/glm-5p3-flash` | `jet-executor/glm-5p3-flash` (`ses_dfdca2ec…`) |

Run 3 separates the sheet from parent inheritance: the parent was on another provider and the child still ran on the sheet's model.
The parent transcript has no `read` call on the sheet.
`~/.config/opencode/opencode.json:4-6` lists the sheet in `"instructions"`, so opencode loads it into every session's context (checked by the lead with `grep -n -A2 '"instructions"'`).
A second, independent run: an opencode worker started by Orca on `jet-executor/glm-5p3`, with no file read, quoted `thermos reviewers: jet-executor/glm-5p3` from context.
`9router/role-fast` fails with `Invalid API key` in this environment (also seen in Q3).

Finding: an opencode subagent runs on the model the sheet names for its role, because the sheet is preloaded via `opencode.json` `instructions`, not read by a tool call.
Consequence: the sheet reaches opencode through `instructions` (no control run removed that entry, so whether it is required is untested). A sheet model must run in this environment: `9router/role-fast` returned 401 here (other `9router/*` models were not tried).

## Q2. Does an agy worker read its sheet, and does agy load repo `agents/*.md`?

(a) The sheet `/Users/than.an/.gemini/config/pstack-models.md` is a regular file, not a symlink (`ls -la`: `-rw-r--r--@ 1 than.an staff 1367 Nov 22 00:05`; `readlink` exit 1).
The agy worker read it with its read tool and with `cat` (exit 0), given the path in the prompt. No denial occurred.
Before reading, its loaded context held the repo `AGENTS.md` (via `<user_rules>`, which names roles and gemini models under `## Orchestration (temporary)`, `q2-evidence.md:21-25`) and 7 skills; neither mentioned `pstack-models.md`. `agy plugin list` printed `No plugins installed.`, so no pstack plugin or skill was present to consult the sheet.
So the earlier note that agy denies reading it is refuted for this run; whether agy applies the sheet without being told its path is not shown (no loaded instruction points at it).
`~/.gemini/config/hooks.json` has event keys `PreInvocation`, `PostInvocation`, `PreToolUse`, `PostToolUse`, `Stop` and no `SessionStart` entry (`grep -c SessionStart` = 0), so no hook loads the sheet.

(b) agy did not know `implementer`, `researcher`, `reviewer` or `thinker` from `agents/` before reading the folder.
Its `<subagents>` list held only `self`, `research`, `image-generator`.
`agy --help` (version `1.5.14`) lists `--agent` ("Agent for the current CLI session") and subcommands `agent` / `agents` ("List available agents"); `agy agents` printed nothing (exit 0).
The built-in `agy-customizations` docs name five customization types (Rules, Skills, Plugins, Hooks, MCP servers) found under `.agents/` and `~/.gemini/config/`; they do not document an `agents/*.md` format.
How agy defines or discovers a custom agent is undocumented.

Finding: agy can read its sheet when told the path, and does not load repo `agents/*.md`; its agent mechanism is undocumented.
Consequence: with no pstack plugin installed in agy, a sheet or `agents/*.md` role is not applied; a role must travel in the spec text unless pstack is installed there (untested).

## Q3. Does `worker-start --agent opencode --model <id>` start on an existing worktree? Does `--effort` change anything?

Command (existing worktree, trivial spec):

```sh
orca orchestration worker-start \
  --from <coordinator> \
  --spec "Print the model you run on, then send worker_done." \
  --worktree path:<this worktree> \
  --agent opencode --model <id> --json
```

| `--model` | Start | Outcome |
| --- | --- | --- |
| `9router/role-fast` | `"state":"ready"`, `"agent":"opencode"` | TUI showed `Error: Invalid API key`; worker ended without `worker_done` (stop reason `finished`) |
| `jet-executor/glm-5p3-flash` | `"state":"ready"` | `worker_done` self-report: "glm-5p3-flash (provider jet-executor)" |
| `jet-executor/glm-5p3` | `"state":"ready"` | `worker_done` self-report: "I run on jet-executor/glm-5p3" |

The model for the last two rows is the worker's own report plus the Orca receipt (`"model":"jet-executor/glm-5p3"`); no session export was taken.

`--effort low`:
- opencode (`--effort low` with `--model 9router/role-fast`, same command as above): `{"ok":false,"error":{"code":"invalid_argument","message":"Agent opencode model 9router/role-fast does not support effort low. …"}}`.
- agy: start accepted (`"effort":"low"` echoed in the receipt, model `gemini-4-hydrogen-high`); the worker reported "Gemini 4 Hydrogen with Low effort".
  That is a self-report; I did not capture the launched command line, so whether Orca passed `--effort` to `agy` is not shown.
  `agy --help` lists `--effort (low|medium|high|xhigh|max)`.

Finding: worker-start with `--agent opencode --model <id>` starts on an existing worktree and runs on the named model; `--effort` was rejected for opencode (tested on one model; `worker-start --help` says "effort is unsupported" for OpenCode) and accepted for agy, where its effect is unverified.
Consequence: set the opencode level through the model id; for agy, either the model name or `--effort` may apply, so test the launch command before designing around `--effort`.

## Q4. How does Orca open a session under a named agent role?

`worker-start --help` valid flags: `agent, base-branch, comment, deps, display-name, effort, environment, from, full, help, item, json, keep-open, model, name, on, pairing-code, parent, repo, retry-of, retry-request, run, setup, spec, spec-file, task, task-title, terminal, timeout-ms, worktree`. No role flag.
`--agent-role reviewer` returns `Unknown flag --agent-role for command: orchestration worker-start`.
`--agent reviewer` returns `error: agent_unconfigured: A configured single-executable agent alias is required.` Whether Orca can be configured with a custom agent alias that runs `claude --agent reviewer` is untested.
A live Claude start shows the command line Orca builds (`ps -ww -o pid=,ppid=,args=`, from the worker):
`claude --plugin-dir '/Users/than.an/Library/Application Support/orca/claude-agent-view/…/orca-agent-view' --dangerously-skip-permissions --model sonnet`.
It has no `--agent`.
Role through the spec (command: `worker-start --spec "Read <worktree>/agents/reviewer.md and act as that role…" --agent claude --model sonnet`): a Claude worker told "Read `agents/reviewer.md` and act as that role" reported the role name `reviewer` and `disallowedTools: Write, Edit, NotebookEdit, Agent`, but listed Write and Edit in its tool list, so the role's tool limits are not enforced that way.
opencode sees the bank roles as subagents: `ls -la ~/.config/opencode/agents` shows symlinks `implementer.md`, `researcher.md`, `reviewer.md`, `thinker.md`, `lead.md` into the main checkout `/Users/than.an/workspace/luna-bank-framework/agents/` (this worktree's `agents/` has no `lead.md`).
An opencode worker listed `implementer, researcher, reviewer, thinker` among its subagents, and not `lead`; `lead` was absent although linked. `head -8` of `agents/reviewer.md` shows `mode: subagent` in its frontmatter and `lead.md` has none, which may explain it (not tested).

Finding: Orca cannot pass `claude --agent <name>`; the working way is to put the role in the kickoff spec (the worker reads `agents/<role>.md`), which sets behaviour but not tool limits.
Consequence: a role that must restrict tools cannot rely on Orca; a Claude Code plugin subagent (`luna-bank:<role>`, from the plugin cache) inside the session carries the frontmatter limits (not tested here), and on opencode the linked `agents/*.md` give subagents; otherwise accept spec-level roles with no enforcement.

## Q5. Does the pstack bank playbook load in a worker started by Orca?

`~/.agents/playbooks/bank.md` is a symlink to `/Users/than.an/workspace/luna-bank-framework/pstack/bank.md`; its first line is `---` (the lead ran `head -1`).
A Claude worker (`--model sonnet`) was asked for the first line without a path.
It reported it invoked the `pstack:poteto-mode` skill, followed its Project playbooks step, read `~/.agents/playbooks/bank.md`, and named the first line as `---` and the first heading as `### Bank bridge`.

Finding: yes for Claude; opencode and agy were not probed. The playbook loads in an Orca-started Claude worker, through the `pstack:poteto-mode` skill.
Consequence: playbook delivery depends on the worker invoking poteto-mode; the kickoff should say so for a role that must follow the playbook.
