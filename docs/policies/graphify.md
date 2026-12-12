# graphify rules

Read at the moments in "When to use".

## When to use

| Moment | Command | Replaces |
|---|---|---|
| Before reading code you cannot place (a function in a large file, how A reaches B) | `explain <path>::<name>`, `path "A" "B"` | reading the whole file or following imports by hand |
| Before editing, renaming or removing a function, class or constant, or reviewing a diff | `affected "<name>"` | grepping the name, guessing the readers |

After `explain`, `grep -n` then `Read` with offset/limit.

## Rules

- First commands when tracing callers or locating code: `graphify affected "<name>"`, `graphify explain <path>::<name>`, `graphify path "A" "B"` (before `query` or `grep`), never guessed.
- `graphify query` is for broad natural-language questions about the corpus and is never the first command when tracing a specific caller.
- When `affected` or `explain` finds nothing for a live function, `grep -rn` the name: graphify does not link a name taken by a destructured dynamic import (`const { f } = await import(...)`).
- Never grep or Read inside `graphify-out/`. Sole exception: the confidence-mix script below.

## Freshness

1. `node tools/graphify-fresh/graphify-fresh.mjs`: `OK` or `STALE`. `OK` when the `meta.json` stamp is successful and its `head_sha` is HEAD, or the commits since it touch no file under `bin/`, `adapters/`, `hooks/` or `tools/`.
2. On `STALE`, rebuild:
   - Worktree: `graphify extract . --code-only --no-viz`.
   - Main: `graphify update . --force` (free, keeps semantic edges). `extract --force` (~$0.40) only for scope-wide rebuilds.
3. `node tools/graphify-fresh/graphify-fresh.mjs --stamp`: records HEAD, does not verify the rebuild. Never stamp before step 2.

## Commands

- `explain <path>::<name>`: locates one function, class or constant (start line + connections; node id when a name is ambiguous). A locator, not an outline or source reader.
- `query`: relationships. Output truncates at default budget.
- `affected "<name>"`: who calls it / what breaks.
- `path "A" "B"`: how A reaches B.
- Exact structure of branch code: `grep -n`, then `Read` with offset/limit.

## Quoting conclusions

Report the confidence mix with any `query`, `explain`, `path` or `affected` conclusion (blast radius, affected files):

- Count `graphify-out/graph.json` edges by `confidence` (`EXTRACTED`/`INFERRED`/`AMBIGUOUS`) and `_origin` (`ast`/`semantic`) with a one-line script.
- Claim resting on non-`EXTRACTED` edges: open the file to verify first.

## Maintenance

- Worktrees get `graphify-out/` copied from main at `git worktree add`, updated incrementally if stale.
- After a merge touching whitelisted docs: semantic update on main per `docs/spec/code-index/README.md` "Maintenance".
