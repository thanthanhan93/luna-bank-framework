# luna-bank-framework

CLI-neutral memory bank framework. Shared by all coding CLIs; spec: [docs/spec/memory/README.md](docs/spec/memory/README.md).

## Install

Needs Node 22+ (`matchesGlob`) and access to the private `luna-knowledge-bank` repo (`gh auth login`).

1. Clone `luna-bank-framework` to `$BANK_FRAMEWORK` (default `~/workspace/luna-bank-framework`; elsewhere: export `BANK_FRAMEWORK`, the curate skill needs it) and `luna-knowledge-bank` to `$MEMORY_BANK` (default `~/bank`). Without the bank, `context rules` prints `bank: no bank at <path>`.
2. Claude Code plugin (hooks only: `context rules|index`, `log-stub`, `context-guard`), loaded in place from the clone (hooks run the clone's `bin/bank.mjs`):
   ```sh
   claude plugin marketplace add "$BANK_FRAMEWORK"
   claude plugin install luna-bank@luna-bank
   ```
3. Global rules (plugins can't ship rules): link `~/.claude/rules/bank` → `$MEMORY_BANK/rules/global`.
   macOS/Linux: `ln -s "$MEMORY_BANK/rules/global" ~/.claude/rules/bank`. Windows: `mklink /J %USERPROFILE%\.claude\rules\bank %MEMORY_BANK%\rules\global` (junction, no admin).
4. Skill `/curate` (standalone, not in the plugin, so the name stays short and any CLI can use it): link `~/.claude/skills/curate` → `$BANK_FRAMEWORK/agent-skills/curate`; opencode reads that dir too. pi: link it into `~/.agents/skills/curate` instead.
   macOS/Linux: `ln -s "$BANK_FRAMEWORK/agent-skills/curate" ~/.claude/skills/curate`. Windows: `mklink /J %USERPROFILE%\.claude\skills\curate %BANK_FRAMEWORK%\agent-skills\curate`.
5. opencode: link `adapters/opencode/bank.js` into `~/.config/opencode/plugins/memory-bank.js` (a symlink, not a copy: it finds `bin/bank.mjs` via realpath).

Upgrading from the old manual install: delete all `bank.mjs` hooks (incl. `context-guard`) from `~/.claude/settings.json` else hooks run twice; re-point `~/.claude/skills/curate` to `agent-skills/curate`.

## Test

```sh
node --test bin/ adapters/
node eval/run.mjs --dry
```
