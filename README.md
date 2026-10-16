# luna-bank-framework

CLI-neutral memory bank framework. Shared by all coding CLIs; spec: [docs/spec/memory/README.md](docs/spec/memory/README.md).

## Install

1. Clone repos: `luna-bank-framework` to `$BANK_FRAMEWORK` (default `~/workspace/luna-bank-framework`), `luna-knowledge-bank` to `$MEMORY_BANK` (default `~/bank`).
2. Symlinks: `~/.claude/rules/bank` → `$MEMORY_BANK/rules/global`, `~/.claude/skills/curate` → `$BANK_FRAMEWORK/skills/curate`.
3. Hook in `~/.claude/settings.json`:
```json
{"hooks":{"SessionStart":[{"matcher":"startup|resume|clear|compact","hooks":[{"type":"command","command":"node \"${BANK_FRAMEWORK:-$HOME/workspace/luna-bank-framework}/bin/bank.mjs\" context rules"},{"type":"command","command":"node \"${BANK_FRAMEWORK:-$HOME/workspace/luna-bank-framework}/bin/bank.mjs\" context index"}]}],
 "SessionEnd":[{"hooks":[{"type":"command","command":"node \"${BANK_FRAMEWORK:-$HOME/workspace/luna-bank-framework}/bin/bank.mjs\" log-stub"}]}],
 "PreCompact":[{"hooks":[{"type":"command","command":"node \"${BANK_FRAMEWORK:-$HOME/workspace/luna-bank-framework}/bin/bank.mjs\" log-stub"}]}]}}
```

## Test

```sh
node --test bin/
node eval/run.mjs --dry
```
