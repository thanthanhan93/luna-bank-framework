# Hook standards
Reviewers and implementers check hook and adapter changes against this file.

## Rules
1. Boundary: behaviour lives in `bin/`; an adapter only maps the host event to a `bank.mjs` call and the reply back, and never imports `bin/` (`structure[boundary]`). The canonical payload and reply are Claude Code hook JSON (`docs/spec/memory/guards.md` "4. Reply").
2. Guard first: when a declared guard can deliver the behaviour, use a guard, not a new hook; one declaration runs on every supported CLI with no harness edit.
3. Matrix: before wiring a moment and effect, read its cell in the CLI matrix; a cell the matrix leaves open (SessionStart and SessionEnd have no rows) is settled by a live probe first.
4. Parity: a new or changed hook is wired on every CLI column of `docs/spec/memory/adapters.md` "Parity", or its parity cell says `gap` or `n/a` with the reason; the hook decides whether it runs for subagent or child sessions, and the cell records it (`structure[parity]`).
5. Deadlines and deny:
   - the bank command's own deadline (`cfg`) is below the host deadline, and adapters hold no literal timeout or default (`structure[timeouts]`, `structure[adapter-defaults]`); the Claude `git-guard` and `agent-isolation` entries, which set no `timeout`, are recorded exceptions;
   - each check that can deny runs as its own Claude entry or its own parallel adapter call, never behind another check;
   - a reply never says `allow`.
6. Hot path and verification:
   - hot-path commands (named in `hooks/hooks.json` or spawned by an adapter under `adapters/`) import nothing cold (`structure[hotpath]`);
   - `context` always exits 0, except when `config/defaults.json` is missing or unparsable (broken checkout: `bin/infra/config.mjs` throws on the first `cfg()` call, which `bin/infra/roots.mjs` makes at import);
   - adapter tests use fixtures recorded from the real CLI (`BANK_DUMP_EVENTS=<dir>`, fixtures in `adapters/*/fixtures/`), never hand-built ones; an event not yet recorded is named in the test file;
   - a two-turn live smoke on each changed CLI before merge.

7. Git hook chaining: `bank setup` installs git hooks as a symlink only when the destination is absent or already our symlink; when the destination is a real foreign hook file it appends a marked chain block (`bank-hook-chain-start`/`bank-hook-chain-end`) that invokes the repo hook fail-open (`... "$@" >/dev/null 2>&1 || true`), never replacing or deleting foreign content; a re-run re-appends when the marker is missing (another tool's reinstall can rewrite its file and drop the block) and is a no-op when the marker is present; a foreign symlink stays a conflict. The block is the single ownership marker: an owner of this format is the install in `bin/feature/setup.mjs` (`gitHooksStep`).

A rule with no named test (`bin/map.test.mjs`) is a review item.
Rules 1 and 6 take over `docs/policies/coding-standards.md` "Rules for new code" hook lines (hot path, process boundary, adapter tests).
