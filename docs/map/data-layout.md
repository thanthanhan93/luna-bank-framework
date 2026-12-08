# Data and Storage Layout

Router: [docs/map.md](../map.md)

## Bank storage

No DB of record. State is the bank git repo plus links under `~/.config/luna-bank`; `bank search` keeps a rebuildable, self-gitignored cache `bank:.cache/bank.db`.
- Layers (Rules / Knowledge / Skills / Work / Guards; five; Guards contract: `docs/spec/memory/guards.md`), scope axis (`<project>` | `global`) and per-layer CRUD: `prompts/protocol/protocol.md` `## Bank`; spec `docs/spec/memory/README.md` Layers.
- `bank:knowledge/`: durable notes, `global/` and per project; the index is built by `indexOutput()`. `bank:knowledge/<p>/overview.md` holds project pointers (Purpose, Aliases, Repo path, Docs, Entry points, Related; template in `prompts/protocol/knowledge.md`), updated by sessions, /curate and /overview.
- `bank:work/<p>/log/`: session logs and stubs; resolved files are moved to `work/<p>/log/archive/` at curate commit with exact bytes preserved (stubs in archive are read by file-history, recent and log-sweep).
- `bank:.cache/curate/<run>/`: curate run files (see [Curate](curate.md)).
- `bank:work/<p>/backlog/`: open items `<id>.md` and claims `<id>.claim`; closed items in `backlog/done/`. Only `bin/entity/backlog.mjs` reads this layout; exceptions: `bin/feature/ui/core/files.mjs` (`itemIdOf`, `isBacklogItem`) and eval fixture banks (`eval/suites/memory-protocol/questions.mjs`, `eval/suites/memory-protocol/run.mjs`).
- `bank:work/<p>/handoff/`: legacy dir read by no code; handoffs live in session logs (`Handoff:`).
- `bank:work/<p>/ledger/<YYYY-MM>.jsonl`: per-project append-only action ledger (`t`, `cli`, `session`, `actor`, `role`, `branch`, `item`, `action`, `detail`, optional `meta` per `bin/entity/action-ledger.mjs`); never read or archived by curate. Owner: `bin/entity/action-ledger.mjs`.
- `bank:work/<p>/docs/<item-id or date-slug>/`: work docs of one item or session. `bank:docs/<p>/`: durable docs of a repo that takes no docs PRs (mirrors repo `docs/`).
- `bank:audit/`: holds `history.jsonl` (written by `audit snapshot`). Collectors in `bin/feature/audit/collect/` write versioned source rows; measures in `bin/feature/audit/measure/` compute on read from those rows and the forever loaders in `bin/feature/audit/forever.mjs`.
- `bank:rules/`: `global/` and per-project rules loaded at session start.
- `bank:skills/`: learned skills `skills/<scope>/<name>/SKILL.md` (scope `global` | `<project>`; frontmatter `name` = folder, `description`, `source`, `created`). `skills/global/*` is linked into `skillsHome()` by `skills-sync`; `skills/<project>/*` is linked into each checkout's `<checkout>/.claude/skills/` by `skills-sync` (git-excluded per name) and listed by `skillsOutput()` for that project. `bank check` lints them via `lintSkills()`.
- `bank:guards/`: guards `guards/<scope>/<id>/` (`GUARD.md`, optional `check.mjs`, `fixtures/`); read by `readGuards()` in `bin/entity/guard.mjs`, run by the dispatcher, edited by hand, then `bank check`; per-session signals in `.cache/guards/<project|global>/<date>-<sid8>.jsonl` (contract: `docs/spec/memory/guards.md`).
- `bank:curate/decisions.jsonl`: decision ledger (one bank-wide file), written by `curate apply` (declines) and `curate commit` (skips) through `recordDecisions()` with `layer` `rule|note|skill`, read by `curateInputs()` into the slices; not a rule file.
- Format and budgets: `prompts/protocol/protocol.md` and reference files; `bank check` enforces them.

## Persisted signals

Git-tracked (`bank:`) vs machine-local (`bank:.cache/`, self-gitignored) split stays: synced durable history lives in the git tree, while high-volume or machine-local runtime signals (e.g. guard signals) live under `.cache/`.

| Path | Writer | Reader | Measure |
|---|---|---|---|
| `bank:audit/history.jsonl` | `audit snapshot` (`bin/feature/audit-snapshot.mjs` via `bin/entity/audit-history.mjs`; 13 kinds in `bin/entity/audit-kinds.mjs`: `curate-run`, `curate-end`, `curate-role`, `curate-units`, `curate-finding`, `guard`, `guard-sessions`, `context-size`, `session-cost`, `skill-use`, `bank-use`, `snapshot`, `orca-run`) | `readHistory()` / `lastSnapshotAt()` (`audit-snapshot.mjs`, `audit/measure-run.mjs`, `audit/collect-run.mjs`) | `bin/feature/audit/measure/*.mjs` (`curate-*`, `guard-*`, `session-*`, `bank-search-*`, `knowledge-read-count`, `knowledge-notes-unread-90d`, `orchestrate-*`, `verified-body-complete`, `consistency-run-kind-share`, `autonomy-turn-class-share`, `unwanted-stop-or-workaround-share`) |
| `bank:audit/judge/<week>/<id>.jsonl` (`_missing.json`) | none (writer `audit judge` removed) | `forever.mjs` (`judges` loader) | `consistency-run-kind-share`, `autonomy-turn-class-share`, `unwanted-stop-or-workaround-share`, `verified-body-complete`, `orchestrate-owner-turns-per-run` |
| `bank:curate/decisions.jsonl` | `curate apply` (declines) & `curate commit` (skips) via `recordDecisions()` (`bin/entity/ledger.mjs`) | `curateInputs()` (`bin/feature/curate/inputs.mjs`), `bank check` | none (feeds curate slices) |
| `bank:work/<p>/ledger/<YYYY-MM>.jsonl` | `appendAction()` (`bin/entity/action-ledger.mjs`) from `bank ledger add` (`hooks/git/post-commit`, `hooks/git/post-merge`), `backlog`, `handoff`, `log-close`, and `ledger-hook` (`bin/feature/ledger-hook.mjs`: `dispatch`, `unit:done`, `review`, `pr:open`) | `bank ledger` (`bin/feature/ledger.mjs`), `collect/orca-run.mjs` | `orchestrate-*`, `verified-body-complete`, `consistency-run-kind-share`, `autonomy-turn-class-share`, `unwanted-stop-or-workaround-share` (via `orca-run`) |
| `bank:work/<p>/log/<date>-<hhmm>-stub-<sid8>.md` (`signals:` block; + `archive/`) | `bank log-stub` (`bin/feature/log-stub.mjs` via `bin/entity/stub.mjs`) | `extractSignals()` (`bin/entity/stub.mjs`), `curate prep`, `forever.mjs` (`bank-tree`), `bank check` | `recorded-mistakes`, `corrects-lines-per-month` (via `bank-tree`; `signals:` itself has no direct measure) |
| `bank:.cache/guards/<p\|global>/<date>-<sid8>.jsonl` | `appendSignal()` (`bin/entity/guard-signal.mjs`) from `bin/feature/guard-dispatch.mjs` | `readSignals()` (`guard-list.mjs`, `guard-show.mjs`, `serve.mjs`, `collect/guard.mjs`, `collect/guard-sessions.mjs`), `check.mjs` | `guard-block-fires-per-session`, `guard-inject-fires-per-session` (via `guard` + `guard-sessions`) |
| `bank:.cache/guard-state/<scope>/<id>/` | guard `check.mjs` scripts via `stateDir` (`bin/feature/guard-dispatch.mjs`) | guard `check.mjs` scripts | none (per-guard runtime state) |
| `bank:.cache/role-map/<handle>.json` | `writeRoleEntry()` (`bin/entity/role-map.mjs`) from `bank ledger-hook` (`orca orchestration worker-start` `PostToolUse`, with `worker-show` fallback) and manual `bank role-register` | `readRoleEntry()` / `resolveHandleRole()` (`context.mjs`, `context-check.mjs`, `guard-dispatch.mjs`, `log-stub.mjs`, `audit-snapshot.mjs`, `action-ledger.mjs`, `ledger-hook.mjs`) | none (gates worker/main hooks and tags ledger `role`) |
| `bank:.cache/role-map-spawning` | `writeSpawningMarker()` (`bin/entity/role-map.mjs`) via `bank ledger-hook` (`PreToolUse` on `orca orchestration worker-start`) | `spawningMarkerFresh()` in `resolveHandleRole()` (`bin/entity/role-map.mjs`) | none (gates role-map polling window) |
| `bank:.cache/session-projects/<key>.json` | `addSessionProject()` (`bin/entity/session-projects.mjs`) from `bank project add <name>` (`bin/cmd/project.mjs`, `bin/feature/project-cmd.mjs`) | `readSessionProjects()` / `sessionProjects()` (`bin/feature/context.mjs`, `guards/global/session-project-edit/check.mjs`) | none (session project scope for context and `session-project-edit` guard) |
| `bank:.cache/role-map-misses.jsonl` | `recordRoleMiss()` (`bin/entity/role-map.mjs`) | none (diagnostic log) | none |
| `bank:.cache/role-map-worker-sessions` | `markWorkerSession()` (`bin/entity/role-map.mjs`) from `context.mjs`, `guard-dispatch.mjs`, `log-stub.mjs` (every registered role including `lead`) | `isWorkerSession()` (`log-stub.mjs`, true for worker roles only), `readSessionRoles()` (`audit/forever.mjs`, `audit/collect/session-role.mjs`) | `sessions-per-cli-role-week`, `role-model-cost-week` (via `session-role` + `session-roles`); suppresses worker stubs only |
| `bank:.cache/curate/runs.jsonl` | `appendRunEnd()` (`bin/entity/run-state.mjs`) from `bin/feature/curate/driver.mjs` | `readRunEnds()` (`curate runs`, `infraBreaker`, `collect/curate-end.mjs`, `collect/curate-run.mjs`) | `curate-failed-run-share`, `curate-dropped-items-per-run`, `curate-omissions-per-run`, `curate-success-share`, `curate-usd-burned` (via `curate-end` + `curate-run`) |
| `bank:.cache/curate/<run>/findings.jsonl` | `appendFinding()` (`bin/entity/findings.mjs`) from `driver.mjs`, `validate.mjs`, `verify.mjs`, `apply.mjs`, `repair.mjs`, `drop.mjs` | `readFindings()` / `countFindings()` (`drive.mjs`, `collect/curate-run.mjs`, `collect/curate-finding.mjs`) | `curate-dropped-items-per-run`, `curate-omissions-per-run` (via `curate-run`) |
| `bank:.cache/curate/<run>/roles.jsonl` | `bin/feature/curate/runner.mjs` | `collect/curate-role.mjs` | none directly (snapshotted as `curate-role`) |
| `bank:.cache/curate/<run>/status.json`, `units.json` | `writeStatus()` (`bin/entity/run-state.mjs`), `bin/feature/curate/prep.mjs` | `readStatus()` / `runState()` (`drive.mjs`, `bg.mjs`, `context.mjs`, `collect/curate-run.mjs`, `collect/curate-units.mjs`) | `curate-*` (via `curate-run`) |
| `bank:.cache/curate/bg.log`, `bg-skip.json`, `bg-off` | `bin/feature/curate/bg.mjs`, `bin/feature/curate/drive.mjs` | `bg.mjs`, `context.mjs` (`bg-skip.json` notice) | none (background curate control & log) |
| `bank:.cache/sweep-seen` | `bin/feature/log-sweep.mjs` | `bin/feature/log-sweep.mjs` | none (dedup marker for swept transcripts) |
| `bank:.cache/backlog-sync.json` | `writeSyncCache()` (`bin/entity/cache.mjs`) from `bin/feature/backlog-sync.mjs` | `readSyncCache()` (`bin/feature/backlog-sync.mjs`) | none (GitHub PR/branch sync cache) |
| `bank:.cache/orca-dispatch-errors.json` | `collect()` (`bin/feature/audit/collect/orca-dispatch-error.mjs`) | `bin/feature/audit/collect/orca-dispatch-error.mjs` | none (terminal `orca worker-show` error cache; served via `/api/orca-errors`) |
| `bank:.cache/context-off`, `.cache/context-off-subagent` | `bin/entity/context-switch.mjs` (`bank context off\|on`) | `bin/entity/context-switch.mjs` | none (context injection toggle flags) |

## File naming

- Log files: `<yyyy-mm-dd>-<hhmm>-<slug>.md`; stubs `<yyyy-mm-dd>-<hhmm>-stub-<sid8>.md`. Backlog: `<id>.md`, `<id>.claim` (3 lines: branch, `checkout:`, `linked:`).
