# Code architecture: entities as the core, layers as folders

Status: accepted 2026-10-31; spec edits in this PR (CODING_STANDARDS.md, docs/map.md); open questions remain open.
Date: 2026-10-31.
Branch: `code-architecture-1031`.
Scope: `bin/`, `bin/cmd/`, `adapters/`, `hooks/hooks.json`, `bin/map.test.mjs`.
Out of scope: skills, agents, protocol, eval, tools (see Not in scope).

## Problem

~20 fix commits on `main`.
Classes, largest first:

| Class | Count | Commits |
|---|---|---|
| Drift between copies of a format or schema | ~6 | `443e53e`, `5e1d421`, `98078f9`, `91df666` |
| Parse edge cases | 4 | `c1cf4e5`, `ac0a3df`, `7ac7f30`, `f412414` |
| Adapter contract assumed, not verified | 3 | `2b35264`, `a9ef73e`, `706bd25` |
| Races, flaky tests | 3 | - |
| Pipeline stage contract | 1 | `220c3ae` |

No import-direction violation caused a bug.
The current rule ("layered, one-way imports", `CODING_STANDARDS.md:9`) guards the wrong thing.

Copies on `main` today:

| Invariant | Copies |
|---|---|
| run id regex `RUN_RE` | `bin/curate.mjs:25`, `bin/curate-lib.mjs:15` (exported, unused) |
| `.cache/.gitignore` creation | `bin/curate-prep.mjs:32-34`, `bin/search.mjs:121-122` |
| project-name regex `/^\w[\w.-]*$/` | `bin/curate-prep.mjs:18`, `bin/cmd/backlog.mjs:17` |
| stub marker `-stub-` | `bin/curate-repo-grep.mjs:72` (owner: `bin/logs.mjs`) |
| `cwd:` field parse | `bin/curate-repo-grep.mjs:77` (no owner) |
| layer list `rules`/`work`/`knowledge` | `bin/check.mjs:69,74,90`, `bin/context.mjs:15,78`, `bin/setup.mjs:32,49`, `bin/curate-inputs.mjs` (via `rulesOf`, skills dirs at `:64`) |
| `.cache` root | `bin/curate.mjs:49` (third builder) |

The documented "leaf" list is a closed core set, not import-free.
Computed layers: `frontmatter` L0, `paths` L1 (imports `frontmatter`), `logs` and `curate-lib` L2.
`bin/registry.mjs:1-14` statically imports every command.
`bin/cmd/backlog.mjs:2`, `check.mjs:1`, `recent.mjs:3`, `sync.mjs:3` import their domain modules statically; `bin/cmd/context.mjs:4` imports `curate-lib` (`buildRolePrompt`).
`bin/map.test.mjs:74-171` checks imports under `bin/` and `bin/cmd/` and 6 owner regexes.
It does not scan `adapters/`, `hooks/` or `tools/`, cmd thinness, lazy imports, or any other duplicated literal.
Adapter `execFile` timeout is 5 s (`adapters/opencode/bank.js:10`, `adapters/pi/bank.ts:15`).
Timeouts that drop context already happened (backlog item `opencode-adapter-and-git-child-timeouts`; PR #194 raises pi to 15 s).

## Decisions

### 1C. Bank entities are the core

Layers, imports point down only:

| Layer | Holds | May import |
|---|---|---|
| `cmd` | parse args, print, call one feature | feature |
| `feature` | use case or flow; orchestrates entities | entity, infra, source |
| `entity` | one bank file type: path, format, parse/write, list; one owner each | entity (down the entity list), infra |
| `infra` | roots, fs, git, time, util, secrets, frontmatter parser | infra |
| `source` | CLI transcript readers (edge) | infra |

Placement test: an answer that changes when a file format changes belongs in an entity; one that changes when a flow changes belongs in a feature.
Candidate entities: log, stub, note, rule, skill, backlog item, handoff, curate run, cache, decision ledger.

Run id and cache today versus 1C:

```
TODAY                                         1C
curate.mjs     RUN_RE copy 1 ----.            curate  --.
curate-lib.mjs RUN_RE copy 2     |            cost   ---+--> entity/run    (RUN_RE, run dir path, units.json schema)
curate-prep    .cache builder 1  +-- drift    search  ---+--> entity/cache  (.cache root, self-gitignore, bank.db path)
search.mjs     .cache builder 2  |            fixtures --'        |
curate.mjs:49  .cache builder 3 -'                                v
tests          hand-write schema                           infra (BANK, fs)
```

Why: drift is the largest bug class; it needs one owner per format, and the owner is the file type.
Blocks: a second regex, path join or `.cache` builder for an entity outside its entity; fixtures that hand-write an entity's schema.
Changes if: entities turn out to be near-empty wrappers (one function each); then fold the thin ones into `infra`.

Rejected:
- 1A keep leaf/domain, fix the list: does not stop drift; the list was never the cause.
- 1B split by job (read, write, curate): formats shared across jobs still get copied.

### 2A. Layers are real folders

`bin/cmd/`, `bin/feature/`, `bin/entity/`, `bin/infra/`, `bin/source/`; `bin/bank.mjs` and `bin/registry.mjs` stay at `bin/`.
The import test reads folder names; the hand-listed `LEAVES` (`bin/map.test.mjs:76`) goes away.
Why: a folder is checkable without a list, and a new file lands in a layer by construction.
Blocks: a file in `bin/` root other than the two entry files.
Changes if: folder depth makes imports unreadable; then flatten with prefixes (2B).

Rejected:
- 2B name prefixes (`entity-log.mjs`): layer lives in a string convention; renames break it silently.
- 2C flat plus a layer list in the test: repeats the `LEAVES` drift.

### 3B. Hot path derived from hooks and adapters

Hot path = commands named in `hooks/hooks.json` plus commands spawned by `adapters/opencode/bank.js` and `adapters/pi/bank.ts`, derived by the test, never hand-listed.
Today that is `context`, `log-stub`, `context-guard`, `git-guard`, `sync`, `skills-sync`.
Rule: hot features import only entity and infra (plus `source/` for `log-stub`, see Open questions); the registry lazy-loads every cold command; `context` always exits 0.
Why: hot commands run on every prompt and tool call; a slow or throwing import drops context.
Blocks: a static import of a cold feature from a hot feature or from `registry.mjs`.
Changes if: startup cost proves irrelevant (measured); then keep only the exit-0 rule.

Rejected:
- 3A rule text only: no check, same as today's lazy-import note.
- 3C hot/cold folders: `context agent` serves both, so a file has no single side.

### 4B. One `LAYERS` table; episodic is not a layer

One table for rules, knowledge, skills: `{dir, context, lint}` (built in step 6; `dir` is the layer name, `lint` is absent for skills, which lint by folder).
`check`, `context`, `setup`, `serve` loop over it.
`curate-inputs` does not: `LAYERS` lives in `entity/` and cannot import the `feature/` builders of `rules.json`, `index.txt` and `skills.txt`, whose formats differ; its inputs stay hand-written (decided at step 6, 2026-10-31).
Layer specifics stay outside the table: rules budget shedding, knowledge search DB, skills links and shadow warning.
Episodic is not a layer: it extends the work layer's stub entity.
Evidence: episodic shares 0 of 8 operations with skills; rules, knowledge and skills share 5.

CLI seam, written down: a source module exports `applies(h, sid)` and `read(h, sid)` returning normalized records (contract in `bin/stub.mjs:13-22`, `SOURCES` at `:22`).
An adapter maps its CLI's events to `bank.mjs` subcommands by spawning the CLI.
Why: the layer list is hand-copied in 4 modules; the seam is the only cross-CLI contract and is currently a header comment.
Blocks: a new hand-written `['rules', 'knowledge', ...]` array outside `LAYERS`.
Changes if: a fourth layer shares fewer than 3 operations with the rest; then it stays outside the table.

Rejected:
- One module per layer: premised on episodic being a layer.
- 4A + 4C (list fix plus seam note only): leaves the layer-list copies.

### 5B. Enforcement: structure tests plus recorded-fixture contract tests

Structure tests in `bin/map.test.mjs`:
1. Folder import direction (table in 1C); no cycles.
2. Entity-owned regex and path literals appear only in their entity (replaces `INVARIANTS` in `bin/map.test.mjs`: the strict test `design rules: one owner per invariant` iterates its entries that have an `owner`; grown per entity).
3. Hot-path import rule (3B), hot set read from `hooks/hooks.json` and adapter sources.
4. No hand-written layer-name array outside `LAYERS`.
5. `adapters/` and `hooks/` never import `bin/`.

Per-CLI contract tests read fixtures recorded from real events, never hand-built payloads.
Recording: adapter dump mode; env `BANK_DUMP_EVENTS=<dir>` writes each event payload to `<dir>/<event>.json`; re-record on CLI version bumps.

Example, `2b35264`: the pi test hand-built `{ tool: 'bash' }`; pi sends `toolName`.
Test and code shared the wrong assumption, so the suite stayed green while `git-guard` never fired.
A fixture recorded from pi would have carried `toolName`.

Limits: races, timezone and pipeline-stage deadlocks (`220c3ae`) are not structure problems.
They still need one live smoke before merge (rule `live-smoke-before-merge`).
Changes if: recorded fixtures go stale faster than CLI versions are re-recorded; then add a version stamp check.

Rejected:
- 5A structure only: misses adapter contract bugs (3 of the fixes).
- 5C separate reviewer checklist: `CODING_STANDARDS.md` already is it.

## Target tree

```
bin/
  bank.mjs                  entry, stays
  registry.mjs              entry, stays; lazy loaders only
  cmd/                      15 thin descriptors, stay; each calls one feature
  feature/
    context.mjs             <- bin/context.mjs (rulesOutput, indexOutput, protocol, glossary)
    check.mjs               <- bin/check.mjs
    sync.mjs                <- bin/sync.mjs
    recent.mjs              <- bin/recent.mjs
    context-guard.mjs       <- split from bin/guards.mjs
    git-guard.mjs           <- split from bin/guards.mjs
    log-stub.mjs            <- stub.mjs writer (scanSession, stubRun); format parts go to entity/stub
    log-close.mjs           <- closeLogFile flow from bin/logs.mjs
    backlog.mjs             <- backlogCmd from bin/backlog.mjs
    search.mjs              <- bin/search.mjs (cache path goes to entity/cache)
    setup.mjs, uninstall.mjs, serve.mjs   <- same names
    curate/
      index.mjs             <- bin/curate.mjs (dispatcher)
      prep, validate, verify, apply, commit, repo-grep, inputs   <- bin/curate-*.mjs
      lib.mjs               <- bin/curate-lib.mjs flow helpers (validateBatch, pairUnits, buildRolePrompt, ...)
  entity/
    log.mjs                 <- bin/logs.mjs name format, session:, cwd:, closed, curated stamp (from frontmatter)
    stub.mjs                <- bin/logs.mjs STUB_*, isStub, stubId, stubName, stubNoise, extractSignals
    note.mjs                <- knowledge note path, frontmatter schema (from check.mjs, context.mjs)
    rule.mjs                <- rulesOf (context.mjs), rule schema (check.mjs)
    skill.mjs               <- skillLines, skill dirs (curate-inputs.mjs, setup.mjs)
    backlog.mjs             <- bin/backlog.mjs layout, claims, items, okId
    handoff.mjs             <- new; path and format, today implicit
    run.mjs                 <- RUN_RE, run dir, units.json schema (curate-lib.mjs, curate.mjs)
    cache.mjs               <- .cache root, self-gitignore, bank.db path (curate-prep, search, curate)
    ledger.mjs              <- bin/curate-ledger.mjs
    layers.mjs              <- LAYERS table (4B)
    project.mjs             <- project-name regex (curate-prep, cmd/backlog)
  infra/
    roots.mjs               <- bin/paths.mjs: BANK, HOME, CFG, ROOT, NO_BANK, OUT_MAX
    git.mjs                 <- bin/paths.mjs: git(), gitBank(), project(), branch()
    fs.mjs                  <- bin/paths.mjs: mds, mdsDeep, dirs, load, load2, lines, clip, cap
    frontmatter.mjs         <- parser only: parse, setFm, bodyOf, FM_RE
    secrets.mjs, time.mjs, util.mjs   <- same names
  source/
    claude.mjs, opencode.mjs, pi.mjs  <- bin/stub-{claude,opencode,pi}.mjs
  testkit.mjs               stays (test helper)
```

Modules to split:

| Module | Splits into |
|---|---|
| `curate-lib` | `entity/run`, `entity/cache`, `feature/curate/lib` |
| `paths` | `infra/{roots,git,fs}` plus entity paths (`BANK/work`, `BANK/rules` move to entities) |
| `logs` | `entity/log`, `entity/stub`, `feature/log-close` |
| `frontmatter` | `infra/frontmatter` (parser) plus curated stamp to `entity/log` |
| `guards` | `feature/context-guard`, `feature/git-guard` |
| `backlog` | `entity/backlog`, `feature/backlog` |
| `stub` | `feature/log-stub`, format constants to `entity/stub` |

## Migration

Incremental, one PR per step, each step keeps `node --test --test-reporter=dot bin/ adapters/ tools/` green.

0. **Open PRs first.** All 10 open PRs (#191-#200) touch `bin/`. Land or rebase them before any file move. Moves are mechanical commits (rename only, no edits) so rebases stay cheap.
1. **Tests first, warn mode.** Add the 5B structure tests to `bin/map.test.mjs` printing violations without failing; list current violations as the migration checklist.
2. **infra.** Split `paths`, move `frontmatter`, `secrets`, `time`, `util` to `bin/infra/`.
3. **Entities, one per PR.** Drift hotspots first: `run`, `cache`, `stub` (and `project`, `log`). Then `backlog`, `rule`, `note`, `skill`, `ledger`, `handoff`. Each PR deletes the copies it replaces and flips that entity's owner test to fail mode.
4. **Features.** Move modules to `bin/feature/`; split `guards`, `stub`, `curate-lib`.
5. **cmd lazy loading.** `registry.mjs` loads every command by dynamic import; hot-path rule test to fail mode.
6. **`LAYERS`.** Add `entity/layers.mjs`; switch `check`, `context`, `curate-inputs`, `setup` to loop over it.
7. **Adapter dump and fixtures.** Add `BANK_DUMP_EVENTS` to both adapters; record real events per CLI; replace hand-built payloads in `adapters/*/bank.test.mjs`.
8. **Spec edits.** Rewrite `CODING_STANDARDS.md` design rules and `docs/map.md` module list; the `map.md` tests (`bin/map.test.mjs`) follow the new folders.

Risk: hooks run from the main checkout, so a bad move is live on merge.
Before each merge run one live smoke of the hot commands (`context rules|index|glossary|protocol|skills`, `log-stub`, `context-guard`, `git-guard`, `sync --bg`, `skills-sync`) on real inputs.

## Not in scope

- Skills, agents, protocol, eval, tools.
- Storage change: the bank stays Markdown in a git repo.
- Team or multi-machine use.
- Behaviour changes: output, exit codes and file formats stay byte-identical.

## Open questions

1. **`tools/` imports.** `tools/session-audit.mjs:6` already imports `bin/time.mjs`. May `tools/` import `bin/infra` only, or nothing?
2. **`log-stub` and `source/`.** `log-stub` is hot and needs `source/` readers; 3B says hot features import only entity and infra. Allow `source/` for hot features, or move `SOURCES` selection into an entity?
3. **`context agent` and `buildRolePrompt`.** `bin/cmd/context.mjs:4` imports it from `curate-lib` (a cold flow helper) on the hot `context` command. Place it in an entity (role prompt schema) or keep `context agent` as a lazy sub-branch?

Decided in step 4 (features):
1. **`tools/` imports.** Decided: `tools/` may import `bin/infra` only. Reason: `tools/session-audit.mjs` needs only `today()` from `infra/time`; entity and feature are bank internals. Encoded in `bin/map.test.mjs` `structure[tools]`.
2. **`log-stub` and `source/`.** Decided: hot features may import `source/`; otherwise they import only entity and infra. Reason: `log-stub` is the only reader of transcripts, and `source/` imports only infra, so it adds no cold code. Encoded in `structure[hotpath]` (`HOT_LAYERS`).
3. **`context agent` and `buildRolePrompt`.** Decided: `context agent` stays a lazy sub-branch: `bin/cmd/context.mjs` does `await import('../feature/curate/lib.mjs')` only inside the `agent` branch; `buildRolePrompt` stays in `feature/curate/lib.mjs`. Reason: the helper is a cold curate flow, not a file format, so an entity would be a thin wrapper.
