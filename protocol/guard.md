# Guard authoring

The format of one bank file type: a guard folder `guards/<scope>/<id>/` - `GUARD.md` (always), optional `check.mjs`, optional `fixtures/`. Definition of a guard: `glossary.md` `Guard`. Management: `bank guard list|show|add|edit|remove`.

## GUARD.md

Frontmatter is the declaration; the body is the message the agent receives on fire.

```
---
id: <slug, equals the folder name, at most 60 chars>
behaviour: <the one behaviour served>
fact: <name of the fact the guard reads>
parent: <instruction path plus a quoted anchor line, or `bug`, or `user order`>
source: <witness>
created: YYYY-MM-DD
event: <one or a list: prompt-submit, before-tool, after-tool, turn-end, pre-compact>
effect: <one or a list: block, inject>
match-tool: <tool name>            # optional; the four match keys below are the only match keys
match-path: <glob>                 # optional
match-command: <regex>             # optional
match-content: <regex>             # optional
cli: <claude|opencode|pi>          # optional list; absent = all CLIs
false-positive: <estimate>         # optional; marks the guard model-judged: remove skips its fixture rerun
---
<message>
```

- Required: `id`, `behaviour`, `fact`, `parent`, `source`, `created`, `event`, `effect`; the lint rejects the rest of a broken declaration.
- `source` is a witness (glossary `Guard`: Witness).
- At least one `match-*` key or a `check.mjs` must be present. The `match-*` keys AND with each other; a list inside one key is any-of; an inline list splits on every comma, so a regex holding a comma goes in a YAML block list; regexes take no flags, so a multi-line command needs `(^|\n)`.
- Several `effect`s declared: the check names the fired one by returning `effect`; with one declared effect no `effect` in the return is needed.

## check.mjs(event, ctx)

- `export default (event, ctx) => boolean | { fire: boolean, detail?: string, effect?: string, rewrite?: object }`, sync or async. (`rewrite` is accepted and dropped: that effect is disabled.)
- `event` is the canonical Claude Code hook JSON; adapters normalise tool names (opencode `shell` arrives as `Bash`).
- `ctx.state.dir` is the guard's state dir (`<bank>/.cache/guard-state/<scope>/<id>`, created by the dispatcher) or `''` when unavailable; the check keeps its own files there (counters, markers).
- The check decides only; the engine performs the effect. `detail` is the guard's own words, appended to the message; it must not carry the fact's value, and `detail` itself is clipped to 200 chars.
- It runs in an isolated child process whose stdout and stderr are discarded. Timeout: `BANK_GUARD_CHECK_TIMEOUT_MS` (default 2000 ms). Any failure fails open and is recorded.

## Effects

Only `block` and `inject` run. `ask`, `continue`, `replace`, `rewrite`, `snapshot` are disabled in lint; `fix` is dropped; `log` is rejected as an effect.

Direct paths per moment and CLI (`effect:late` reaches the agent after the action it could have prevented):

| Moment | claude | opencode | pi |
|---|---|---|---|
| prompt-submit | block, inject | - | block, inject |
| before-tool | block, inject:late | block | block |
| after-tool | inject, block:late | - | inject |
| turn-end | - | - | - |
| pre-compact | block | - | block |

- `block` denies the tool call (before-tool) or blocks the prompt / compaction (prompt-submit, pre-compact); the message reaches the agent.
- `inject` adds context: directly where the moment has a channel; otherwise queued and delivered at the next prompt-submit (message capped at 2000 chars; recorded `pending`, then `delivered`). On opencode, which has no prompt-submit route, a firing inject has no channel: the fire is recorded as an error and the message is dropped.
- Several guards on one event produce one reply; on a block, every inject message is folded into the block reason; every line is prefixed with its guard id. The reply is never `allow`.

## Fixtures

`fixtures/<name>.json`: `{ "expect": "fire" | "pass", "event": { ...hook JSON... }, "env": { ...optional... } }`.

- At least one `fire` and one `pass` fixture; `add` and `edit` rerun them, `remove` reruns the other guards' fixtures.
- The file name must match `[a-z][a-z0-9-]*`; every `env` value is a string.
- Fixture events carry synthetic secret-shaped strings; `add` refuses one matching the SECRETS patterns.
- A stateful check's fixtures run with a staged temporary `ctx.state.dir`.

## Commands

The declaration file `decl.json` holds: `scope`, `id`, `fm` (the frontmatter as an object), `body`, `fixtures` (the fixture objects), optional `check` (the check.mjs source as one string) and, for `--import`, `registration`.

- `bank guard list` - one row per guard: behaviour, effect, counts, coverage.
- `bank guard show <id>` - the full declaration, message, witness, counts, CLI coverage.
- `bank guard add --file <decl.json>` - refuses without a witness, with failing fixtures or a secrets match. `--restore` lets a removed id be added again (the declaration still comes from `--file`); `--import` writes a declaration for an unowned hook registration.
- `bank guard edit <id> --file <decl.json>` - keeps the id and the signal history.
- `bank guard remove <id> --class <not-expected|check-wrong|noisy> --reason <text> [--scope <scope>]` - moves the folder to `.removed/` and appends the removal record; removal is the off switch.
