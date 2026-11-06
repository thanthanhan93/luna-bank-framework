# Guard authoring

The format of one bank file type: a guard folder `guards/<scope>/<id>/` — `GUARD.md` (always), optional `check.mjs`, optional `fixtures/`. Definition of a guard: `glossary.md` `Guard`. The engine runs them (`bin/feature/guard-dispatch.mjs`); the effect path table lives in `bin/entity/guard-effects.mjs`; management commands: `bank guard list|show|add|edit|remove`.

## GUARD.md

Frontmatter is the declaration; the body is the message the agent receives on fire.

```
---
id: <slug, equals the folder name, at most 60 chars>
behaviour: <the one behaviour served>
fact: <name of the fact the guard reads>
parent: <instruction path plus a quoted anchor line, or `bug`, or `user order`>
source: <witness (below)>
created: YYYY-MM-DD
event: <one or a list: prompt-submit, before-tool, after-tool, turn-end, pre-compact>
effect: <one or a list: block, inject>
match-tool: <tool name>            # optional; the four match keys below are the only match keys
match-path: <glob>                 # optional
match-command: <regex>             # optional
match-content: <regex>             # optional
cli: <claude|opencode|pi>          # optional list; absent = all CLIs
false-positive: <estimate>         # optional
---
<message>
```

- Required: `id`, `behaviour`, `fact`, `parent`, `source`, `created`, `event`, `effect`; the lint rejects the rest of a broken declaration (`bin/entity/guard-lint.mjs`).
- `source` is a witness: a user order, or a `Lessons:`/`Failures:` log line carrying a user quote; a `CORRECTS` line is not a witness.
- At least one `match-*` key or a `check.mjs` must be present.
- Several `effect`s declared: the check names the fired one by returning `effect`; with one declared effect no `effect` in the return is needed.

## check.mjs(event, ctx)

- `export default (event, ctx) => boolean | { fire: boolean, detail?: string, effect?: string, rewrite?: object }`, sync or async. (`rewrite` is accepted and dropped: that effect is disabled.)
- `event` is the canonical Claude Code hook JSON; adapters normalise tool names (opencode `shell` arrives as `Bash`).
- `ctx.state.dir` is the guard's state dir (`<bank>/.cache/guard-state/<scope>/<id>`, created by the dispatcher) or `''` when unavailable; the check keeps its own files there (counters, markers).
- The check decides only; the engine performs the effect. `detail` is the guard's own words, appended to the message; it must not carry the fact's value, and `detail` itself is clipped to 200 chars.
- It runs in an isolated child process: the event in on stdin, the result back as one JSON line. Timeout: `BANK_GUARD_CHECK_TIMEOUT_MS` (default 2000 ms). Any failure fails open and is recorded.

## Effects

Only `block` and `inject` run. `ask`, `continue`, `replace`, `rewrite`, `snapshot` are disabled in lint; `fix` is dropped. `log` is rejected as an effect: it does nothing before the next step.

Direct paths per moment and CLI (`effect:late` reaches the agent after the action it could have prevented):

| Moment | claude | opencode | pi |
|---|---|---|---|
| prompt-submit | block, inject | - | block, inject |
| before-tool | block, inject:late | block | block |
| after-tool | inject, block:late | - | inject |
| turn-end | - | - | - |
| pre-compact | block | - | block |

- `block` denies the tool call (before-tool) or blocks the prompt / compaction (prompt-submit, pre-compact); the message reaches the agent.
- `inject` adds context: directly where the moment has a channel; otherwise queued and delivered at the next prompt-submit (message capped at 2000 chars; recorded `pending`, then `delivered`).
- Several guards on one event produce one reply; block wins over inject; every line is prefixed with its guard id. The reply is never `allow`.

## Fixtures

`fixtures/<name>.json`: `{ "expect": "fire" | "pass", "event": { ...hook JSON... }, "env": { ...optional... } }`.

- At least one `fire` and one `pass` fixture; `add` and `edit` rerun them, `remove` reruns the other guards' fixtures.
- Fixture events carry synthetic secret-shaped strings; `add` refuses one matching the SECRETS patterns.
- A stateful check's fixtures run with a staged temporary `ctx.state.dir`.

## Commands

- `bank guard list` — one row per guard: behaviour, effect, counts, coverage.
- `bank guard show <id>` — the full declaration, message, witness, counts, CLI coverage.
- `bank guard add --file <decl.json>` — refuses without a witness, with failing fixtures or a secrets match. `--restore` re-adds from the removal record; `--import` writes a declaration for an unowned hook registration.
- `bank guard edit <id> --file <decl.json>` — keeps the id and the signal history.
- `bank guard remove <id> --class <not-expected|check-wrong|noisy> --reason <text>` — moves the folder to `.removed/` and appends the removal record; removal is the off switch (no disabled state).

Commands are the only writers; never edit `guards/` by hand.
