# Drop `paths:` rules

Status: accepted; spec edits pending.
Date: 2026-10-25.

## Problem

A `paths:` rule loads only when a matching file is read.
It needs extra code: a mirror into `<repo>/.claude/rules/bank/` with a git-exclude line, a `context paths <file>` command, and an opencode `tool.execute.after` read hook.
Only one bank rule uses it: `rules/da-etl-catalogue-discovery/domain-readme-brevity.md` (`paths: ["**/README.md"]`).
The code for that one rule is larger than the rule.

Code as on origin/main:
- `bin/context.mjs:12-14` (`MIRROR`, `hasPaths`) and `:82-117` (`mirror()`, `pathsOutput()`).
- `bin/bank.mjs:88-91` (`--no-mirror` flag, `context paths`).
- `adapters/opencode/bank.js:79-85` (read hook).

## Decision

User, 2026-10-25: "bỏ path và xóa hoàn toàn các code liên quan ... tương lai ko add paths nữa" (drop paths, delete all related code, never add paths again).

- Delete path-scoped rules entirely: the mirror, the git-exclude write, `context paths <file>`, the opencode read hook, and the `--no-mirror` flag.
- Every rule loads at session start. A rule's own text states when it applies.
- `bank check` errors on a rule with frontmatter `paths:`.
- Remove the `paths:` line from `rules/da-etl-catalogue-discovery/domain-readme-brevity.md`.
- No new `paths:` rules.

## Consequences

- Stale `<repo>/.claude/rules/bank/` mirror files and `.git/info/exclude` lines in repos where the mirror ran are not cleaned by code. The user deletes them by hand.
- `curate` never writes `paths:`.
- A rule that used to load on demand now loads every session, so its text must be short and state its own applicability.
