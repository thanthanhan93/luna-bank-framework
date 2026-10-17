# luna-bank-framework

A shared memory for coding agents. Claude Code and opencode read and write the same memory bank, so a lesson learned in one session or CLI shows up in the next.

- **Bank** (data): a git repo of markdown files, default `~/bank`. Owner's copy: [luna-knowledge-bank](https://github.com/thanthanhan93/luna-knowledge-bank) (private).
- **Framework** (code, this repo): `bin/bank.mjs` plus a small adapter per CLI.

How it works: at session start the agent gets the bank's rules, the branch state and an index of knowledge notes. At session end it writes a short log. `/curate` turns logs into rules and knowledge, asking you before each rule change. Spec: [docs/spec/memory/README.md](docs/spec/memory/README.md).

## 1. Setup

Needs Node 22+ and git.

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

An empty bank works but has no rules yet, so the agent is not told to write logs. Add a `rules/global/*.md` saying so (see "Who writes what" in the spec).

Shared by both CLIs (opencode also reads `~/.claude/skills`):

```sh
mkdir -p ~/.claude/skills
ln -s "$BANK_FRAMEWORK/agent-skills/curate" ~/.claude/skills/curate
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
mkdir -p ~/.config/opencode/plugins ~/.config/opencode/agents
ln -s "$BANK_FRAMEWORK/adapters/opencode/bank.js" ~/.config/opencode/plugins/memory-bank.js
ln -s "$BANK_FRAMEWORK/agents/critic.md" ~/.config/opencode/agents/critic.md   # optional
```

The plugin must be a symlink, not a copy: it finds `bin/bank.mjs` through it.

## 4. Verify

```sh
node "$BANK_FRAMEWORK/bin/bank.mjs" check                 # exit 0
claude plugin list | grep luna-bank                         # Claude: plugin enabled
```

In a git repo, start a session in either CLI and ask "what memory bank rules do you have?". It should quote your `rules/global` files.

Browse/delete bank files: `node "$BANK_FRAMEWORK/bin/bank.mjs" ui` opens http://127.0.0.1:4777 (localhost only; tip: `alias bank-ui='node "$BANK_FRAMEWORK/bin/bank.mjs" ui'`). Delete moves files to `~/.cache/bank-ui-trash` (Restore in the page). The UI never commits: commit in `~/bank` yourself, then run `bank.mjs check`. Page: `bin/serve.html`, edit and reload.

## 5. Daily use

- Work as usual. Rules, state and the knowledge index load by themselves.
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
