# Guard authoring

The format of one bank file type: a guard folder `guards/<scope>/<id>/` - `GUARD.md` (always), optional `check.mjs`, optional `fixtures/`. Definition of a guard: `glossary.md` `Guard`. Management: edit by hand under `guards/`, then `bank check`; `bank guard list|show` only read.

## GUARD.md

Frontmatter is the declaration; the body is the message the agent receives on fire.

```
---
id: <slug, equals the folder name, at most 60 chars>
behaviour: <the one behaviour served>
fact: <name of the fact the guard reads>
source: <witness>
created: YYYY-MM-DD
event: <one or a list: prompt-submit, before-tool, after-tool, pre-compact, subagent-start>
effect: <exactly one: block, inject>
match-tool: <tool name>            # optional; the four match keys below are the only match keys
match-path: <glob>                 # optional
match-command: <regex>             # optional
match-content: <regex>             # optional
---
<message>
```

- Required: `id`, `behaviour`, `fact`, `source`, `created`, `event`, `effect`; the lint rejects the rest of a broken declaration.
- `source` is a witness (glossary `Guard`: Witness).
- A leftover `cli:` key is ignored: one declaration runs on every CLI, and `bank check` warns about it.
- At least one `match-*` key or a `check.mjs` must be present. The `match-*` keys AND with each other; a list inside one key is any-of; an inline list splits on every comma, so a regex holding a comma goes in a YAML block list; regexes take no flags, so a multi-line command needs `(^|\n)`.

## check.mjs(event, ctx)

- `export default (event, ctx) => boolean | { fire: boolean, detail?: string }`, sync or async.
- `event` is the canonical Claude Code hook JSON; adapters normalise tool names (opencode `shell` arrives as `Bash`).
- `ctx.state.dir` is the guard's state dir (`<bank>/.cache/guard-state/<scope>/<id>`, created by the dispatcher) or `''` when unavailable; the check keeps its own files there (counters, markers).
- The check decides only; the engine performs the effect. `detail` is the guard's own words, appended to the message; it must not carry the fact's value, and `detail` itself is clipped to 200 chars.
- It runs in an isolated child process whose stdout and stderr are discarded. The runtime check is bounded at 75% of the dispatch deadline (3000 ms by default); `BANK_GUARD_CHECK_TIMEOUT_MS` (default 2000 ms) bounds fixture runs only. Any failure fails open and is recorded.

## Stateful guard

A guard that counts or remembers keeps its files in `ctx.state.dir` and decides in `check.mjs`.
Worked example: `guards/global/tool-cap-block/` in the bank (counts attempts per subagent, appends one byte per attempt) and `tool-cap-warn/` (claims a marker with `openSync(file, 'wx')` so it fires once); each carries its own `*.test.mjs`, which loads the framework from `BANK_FRAMEWORK`.
Such a guard fails open on any error and writes nothing for a session it does not apply to.
A guard folder is copied by hand into `guards/<scope>/`: keep `check.mjs` free of imports outside `node:` builtins; a test file beside it may load the framework through `BANK_FRAMEWORK`.
Per-type caps of that example live in a table inside each `check.mjs`; `BANK_TOOL_CAP_TABLE` (JSON, type to integer above 0) overrides it, used for smoke runs.

## CLI limits

One declaration runs on every CLI, with these recorded exceptions:

| Cell or field | Claude Code | opencode | pi |
|---|---|---|---|
| `prompt-submit` block | reason shown | reason lost (HTTP 500) | works |
| `pre-compact` block | works | not routed | not on overflow |
| `subagent-start` inject | works | first model request of a child session | no child marker (probed 2026-11-07), not routed |
| `after-tool` inject | works | shell tool errors recognised only | skips failed calls |
| `agent_id`, `agent_type` | subagent only | child session | not sent |
| `top_level_worker` | not sent | dispatched top-level session (`agent_id` also set) | not sent |

A guard that reads `agent_id` therefore never fires on pi: `no-nested-subagent` is unenforced there. On opencode a guard that must spare a dispatched top-level worker passes an event whose `top_level_worker` is `true`.
Owner of the cells: `CELLS` and `UNROUTED` in `bin/entity/guard.mjs`.

## Effects

Two effects exist: `block` and `inject`.
A guard declares exactly one.
A guard's `event` and `effect` must form one of the six cells:

- `prompt-submit` with `block`.
- `prompt-submit` with `inject`.
- `before-tool` with `block`.
- `after-tool` with `inject`.
- `pre-compact` with `block`.
- `subagent-start` with `inject`.

`prompt-submit` is the only moment with both effects, so two guards cover it.
`bank check` reports an (event, effect) pair outside these cells as an error, and a body over 2000 chars as an error.

- `block` denies the tool call (`before-tool`) or blocks the prompt or compaction (`prompt-submit`, `pre-compact`); the message reaches the agent.
- `inject` adds the message to the agent's context.
- Several guards on one event produce one reply; on a block, every inject message is folded into the block reason; every line is prefixed with its guard id. The reply is never `allow`.

## Fixtures

`fixtures/<name>.json`: `{ "expect": "fire" | "pass", "event": { ...hook JSON... }, "env": { ...optional... } }`.

- At least one `fire` and one `pass` fixture.
- The file name must match `[a-z][a-z0-9-]*`; every `env` value is a string.
- Fixture events carry synthetic secret-shaped strings.
- A stateful check's fixtures run with a staged temporary `ctx.state.dir`.

## Commands

- `bank guard list` - one row per guard: behaviour, effect, counts.
- `bank guard show <id>` - the full declaration, message, witness, counts.
