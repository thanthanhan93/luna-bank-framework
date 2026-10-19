# luna-bank-framework

A shared memory for coding agents. Claude Code and opencode read and write the same memory bank, so a lesson learned in one session or CLI shows up in the next.

- **Bank** (data): a git repo of markdown files, default `~/bank`. Owner's copy: [luna-knowledge-bank](https://github.com/thanthanhan93/luna-knowledge-bank) (private).
- **Framework** (code, this repo): `bin/bank.mjs` plus a small adapter per CLI.

How it works: at session start the agent gets the bank's rules, the claimed backlog item plus open items list, and an index of knowledge notes. At session end it writes a short log. `/curate` turns logs into rules and knowledge, asking you before each rule change. Spec: [docs/spec/memory/README.md](docs/spec/memory/README.md).

## Features

History: [CHANGELOG.md](CHANGELOG.md). CLI detail: [adapters.md](docs/spec/memory/adapters.md).

| Feature | Does | Claude Code | opencode |
|---|---|---|---|
| **Session start: load memory** | | | |
| `context rules` | protocol, global + project rules, claimed item in full, backlog list, curate nudge | SessionStart hook | `context` hook |
| `context index` | INDEX of knowledge notes (≤120 lines) from `summary:` | SessionStart hook | `context` hook |
| `paths:` lessons | file-scoped rules load when the file is read | mirror + native load | `context paths` on `read` |
| backlog & claims | `work/<project>/backlog/<id>.md`, atomic `.claim` per branch | yes | yes |
| **During session** | | | |
| `context-guard` | warns at 150k tokens: write log, hand off | UserPromptSubmit + Stop | turn-end tokens |
| **Session end: capture** | | | |
| `log-stub` | session ended without a log → pointer stub | SessionEnd, PreCompact | turn end, compaction |
| `/handoff` | handoff doc to bank `work/<project>/handoff/<branch>.md`, linked from claimed item | skill | command symlink to SKILL.md |
| `/log` | session log now to bank `work/<project>/log/...`, updates claimed item Todo | skill | command symlink to SKILL.md |
| stub `signals:` | repeated Bash, outage, denials, tool errors, interrupts, long waits → hint for curate | yes | yes |
| **Curate: logs → memory** | | | |
| curate nudge | ≥5 uncurated logs (stubs not counted) → agent asks "Run curate now? (y/n)" | yes | yes |
| `/curate` | logs → knowledge/rules (trace, snapshot, cross-run patterns); commits + pushes bank | skill | same skill dir |
| `curate prep` | list, skip fresh/live, snapshot logs; `--all` runs across repo-backed projects | CLI | CLI |
| **Maintain the bank** | | | |
| `check` | lint: budgets, frontmatter, lesson sources, secrets | CLI | CLI |
| `ui` | localhost web page: browse, read, delete (trash + restore) bank files; never commits | CLI | CLI |
| **Install and tooling** | | | |
| plugin | one install for hooks (they run `bank.mjs` from `$BANK_FRAMEWORK`, default `~/workspace/luna-bank-framework`, so a `git pull` takes effect without plugin update); warns when bank missing | marketplace `luna-bank` | symlinked `bank.js` |
| `critic` agent | shared reviewer subagent | `agents/critic.md` (copy in `~/.claude/agents`) | symlink `agents/critic.md` |
| eval | 23 questions, bank vs `--no-bank`, `--repeat N` | - | - |

## 1. Setup

Needs Node 22.5+ and git.

```sh
export BANK_FRAMEWORK=~/workspace/luna-bank-framework MEMORY_BANK=~/bank   # also add to your shell profile
git clone https://github.com/thanthanhan93/luna-bank-framework "$BANK_FRAMEWORK"
```

Then get a bank, one of:

```sh
# a) access to the owner's bank (gh auth login first)
git clone https://github.com/thanthanhan93/luna-knowledge-bank "$MEMORY_BANK"
# b) your own, empty bank
mkdir -p "$MEMORY_BANK"/{rules/global,knowledge/global,work} && git -C "$MEMORY_BANK" init
```

An empty bank works; the protocol ([docs/spec/memory/protocol.md](docs/spec/memory/protocol.md)) is printed by `context rules`, so the agent is told to write logs.

Shared by both CLIs (opencode also reads `~/.claude/skills`):

```sh
mkdir -p ~/.claude/skills
ln -s "$BANK_FRAMEWORK/agent-skills/curate" ~/.claude/skills/curate
ln -s "$BANK_FRAMEWORK/agent-skills/handoff" ~/.claude/skills/handoff
ln -s "$BANK_FRAMEWORK/agent-skills/log" ~/.claude/skills/log
ln -s "$BANK_FRAMEWORK/agent-skills/redesign" ~/.claude/skills/redesign
ln -s "$BANK_FRAMEWORK/agent-skills/visual-doc" ~/.claude/skills/visual-doc   # optional, any repo
```

## 2. Claude Code

```sh
claude plugin marketplace add "$BANK_FRAMEWORK"
claude plugin install luna-bank@luna-bank
mkdir -p ~/.claude/rules ~/.claude/agents
ln -s "$MEMORY_BANK/rules/global" ~/.claude/rules/bank     # plugins can't ship rules
ln -s "$BANK_FRAMEWORK/agents/critic.md" ~/.claude/agents/critic.md   # optional reviewer agent
```

## 3. opencode

```sh
mkdir -p ~/.config/opencode/plugins ~/.config/opencode/agents ~/.config/opencode/commands
ln -s "$BANK_FRAMEWORK/adapters/opencode/bank.js" ~/.config/opencode/plugins/memory-bank.js
ln -s "$BANK_FRAMEWORK/agents/critic.md" ~/.config/opencode/agents/critic.md   # optional
ln -s ~/.claude/skills/handoff/SKILL.md ~/.config/opencode/commands/handoff.md   # opencode: user-only skills need a command
ln -s ~/.claude/skills/log/SKILL.md ~/.config/opencode/commands/log.md
```

The plugin must be a symlink, not a copy: it finds `bin/bank.mjs` through it.

## 4. Verify

```sh
node "$BANK_FRAMEWORK/bin/bank.mjs" check                 # exit 0
claude plugin list | grep luna-bank                         # Claude: plugin enabled
```

In a git repo, start a session in either CLI and ask "what memory bank rules do you have?". It should quote the protocol and your `rules/global` files.

Browse/delete bank files: `node "$BANK_FRAMEWORK/bin/bank.mjs" ui` opens http://127.0.0.1:4777 (localhost only; tip: `alias bank-ui='node "$BANK_FRAMEWORK/bin/bank.mjs" ui'`). Delete moves files to `~/.cache/bank-ui-trash` (Restore in the page). The UI never commits: commit in `~/bank` yourself, then run `bank.mjs check`. Page: `bin/serve.html`, edit and reload.

## 5. Daily use

- Work as usual. Rules, claimed backlog item and the knowledge index load by themselves.
- Past 150k tokens of context the agent is told to write its log and hand off. Then `/clear`.
- Every few days run `/curate`. It commits and pushes the bank.

## 6. Notes

- Claude auto-memory is a second memory writer. Once the bank works, turn it off: `autoMemoryEnabled: false` in settings, or `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`.
- Windows: use junctions instead of `ln -s`, e.g. `mklink /J %USERPROFILE%\.claude\rules\bank %MEMORY_BANK%\rules\global`.
- Upgrading from the old manual install: delete all `bank.mjs` hooks from `~/.claude/settings.json` (else they run twice) and re-point `~/.claude/skills/curate` to `agent-skills/curate`.
- CLI differences: [docs/spec/memory/adapters.md](docs/spec/memory/adapters.md).

## Development

```sh
node --test bin/ adapters/
node eval/run.mjs --dry      # see eval/README.md
```

`adapters/opencode/probe.js` logs what the installed opencode runtime really offers.
