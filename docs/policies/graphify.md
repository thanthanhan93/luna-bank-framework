# graphify rules

Read before tracing code relationships (who calls / what breaks).

- Trace from `graphify affected "<symbol>"` and `graphify explain <path>::<symbol>`, never guessed.
- Never grep or Read inside `graphify-out/`. Sole exception: the confidence-mix script below.

## Freshness

1. `node tools/graphify-fresh.mjs`: `OK` or `STALE` (`meta.json` `head_sha` vs HEAD).
2. On `STALE`, rebuild:
   - Worktree: `graphify extract . --code-only --no-viz`.
   - Main: `graphify update . --force` (free, keeps semantic edges). `extract --force` (~$0.40) only for scope-wide rebuilds.
3. `node tools/graphify-fresh.mjs --stamp`: records HEAD, does not verify the rebuild. Never stamp before step 2.

## Commands

- `explain <path>::<symbol>`: locates one symbol (start line + connections; node id when a name is ambiguous). A locator, not an outline or source reader.
- `query`: relationships. Output truncates at default budget.
- `affected "<symbol>"`: who calls it / what breaks.
- Exact structure of branch code: `grep -n`, then `Read` with offset/limit.

## Quoting conclusions

Report the confidence mix with any `query` or `explain` conclusion (blast radius, affected files):

- Count `graphify-out/graph.json` edges by `confidence` (`EXTRACTED`/`INFERRED`/`AMBIGUOUS`) and `_origin` (`ast`/`semantic`) with a one-line script.
- Claim resting on non-`EXTRACTED` edges: open the file to verify first.

## Maintenance

- Worktrees get `graphify-out/` copied from main at `git worktree add`, updated incrementally if stale.
- After a merge touching whitelisted docs: semantic update on main per `docs/spec/code-index/README.md` "Maintenance".
