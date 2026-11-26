# Data and Storage Layout

Router: [docs/map.md](../map.md)

## Bank storage

No DB of record. State is the bank git repo plus links under `~/.config/luna-bank`; `bank search` keeps a rebuildable, self-gitignored cache `bank:.cache/bank.db`.
- Layers (Rules / Knowledge / Skills / Work / Guards; five; Guards contract: `docs/spec/memory/guards.md`), scope axis (`<project>` | `global`) and per-layer CRUD: `prompts/protocol/protocol.md` `## Bank`; spec `docs/spec/memory/README.md` Layers.
- `bank:knowledge/`: durable notes, `global/` and per project; the index is built by `indexOutput()`. `bank:knowledge/<p>/overview.md` holds project pointers (Purpose, Aliases, Repo path, Docs, Entry points, Related; template in `prompts/protocol/knowledge.md`), updated by sessions, /curate and /overview.
- `bank:work/<p>/log/`: session logs and stubs; resolved files are moved to `work/<p>/log/archive/` at curate commit with exact bytes preserved (stubs in archive are read by file-history, recent and log-sweep).
- `bank:.cache/curate/<run>/`: curate run files (see [Curate](curate.md)).
- `bank:work/<p>/backlog/`: open items `<id>.md` and claims `<id>.claim`; closed items in `backlog/done/`. Only `bin/entity/backlog.mjs` reads this layout; exceptions: `bin/feature/serve.html` open chip (browser code) and eval fixture banks (`eval/questions.mjs`, `eval/run.mjs`).
- `bank:work/<p>/handoff/`: legacy dir read by no code; handoffs live in session logs (`Handoff:`).
- `bank:work/<p>/ledger/<YYYY-MM>.jsonl`: per-project append-only action ledger (`t`, `cli`, `session`, `actor`, `role`, `branch`, `item`, `action`, `detail`); never read or archived by curate. Owner: `bin/entity/action-ledger.mjs`.
- `bank:work/<p>/docs/<item-id or date-slug>/`: work docs of one item or session. `bank:docs/<p>/`: durable docs of a repo that takes no docs PRs (mirrors repo `docs/`).
- `bank:audit/`: holds `history.jsonl` and the judge (`audit/judge/<week>/<id>.jsonl`, written by `audit judge`) and backfill files, written by `audit snapshot`. Collectors in `bin/feature/audit/collect/` write versioned source rows; measures in `bin/feature/audit/measure/` compute on read from those rows and the forever loaders in `bin/feature/audit/forever.mjs`.
- `bank:rules/`: `global/` and per-project rules loaded at session start.
- `bank:skills/`: learned skills `skills/<scope>/<name>/SKILL.md` (scope `global` | `<project>`; frontmatter `name` = folder, `description`, `source`, `created`). `skills/global/*` is linked into `skillsHome()` by `skills-sync`; `skills/<project>/*` is linked into each checkout's `<checkout>/.claude/skills/` by `skills-sync` (git-excluded per name) and listed by `skillsOutput()` for that project. `bank check` lints them via `lintSkills()`.
- `bank:guards/`: guards `guards/<scope>/<id>/` (`GUARD.md`, optional `check.mjs`, `fixtures/`); read by `readGuards()` in `bin/entity/guard.mjs`, run by the dispatcher, edited by hand, then `bank check`; per-session signals in `work/<project|global>/guards/<date>-<sid8>.jsonl` (contract: `docs/spec/memory/guards.md`).
- `bank:curate/decisions.jsonl`: decision ledger (one bank-wide file), written by `curate apply` (declines) and `curate commit` (skips) through `recordDecisions()` with `layer` `rule|note|skill`, read by `curateInputs()` into the slices; not a rule file.
- Format and budgets: `prompts/protocol/protocol.md` and reference files; `bank check` enforces them.

## File naming

- Log files: `<yyyy-mm-dd>-<hhmm>-<slug>.md`; stubs `<yyyy-mm-dd>-<hhmm>-stub-<sid8>.md`. Backlog: `<id>.md`, `<id>.claim` (3 lines: branch, `checkout:`, `linked:`).
