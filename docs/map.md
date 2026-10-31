# Luna Bank Framework Map

Paths prefixed `bank:` are in the memory bank repo, not in this repo.
Bank location, first match wins: `MEMORY_BANK`, then `~/.config/luna-bank/bank` (symlink made by `bank setup`), then `~/bank` (`BANK` const in `bin/paths.mjs`).

## Start here by task

| Task | Read first | Verify |
|---|---|---|
| set up a new machine | `README.md`, `bin/setup.mjs` | `node bin/bank.mjs setup --dry` |
| uninstall framework links | `README.md`, `bin/uninstall.mjs` | `node bin/bank.mjs uninstall --dry` |
| fix a CLI bug | `bin/bank.mjs`, `bin/registry.mjs` (dispatch), `bin/cmd/` (descriptors), then the module in Entry points | `node --test bin/` |
| add or change a hook | `hooks/hooks.json`, `docs/spec/memory/adapters.md` | `node --test bin/ adapters/` |
| change protocol text | `protocol/protocol.md` | `node bin/bank.mjs check` |
| recall what was done recently | `bin/recent.mjs` (`recent()`) | `node bin/bank.mjs recent` |
| port a change to opencode | `adapters/opencode/bank.js`, `docs/spec/memory/adapters.md` | `node --test adapters/` |
| port a change to pi | `adapters/pi/bank.ts`, `docs/spec/memory/adapters.md` | `node --test adapters/` |
| change a skill | `agent-skills/<skill>/SKILL.md` | no automated check; review diff |
| run the eval | `eval/README.md`, `docs/spec/memory/eval.md`, `docs/reference/eval-pilot-design.md` | `node eval/run.mjs --dry` |
| add a doc | `docs/proposals/2026-10-19-docs-layout.md` | no automated check; review diff |

## Mental model and main flows

Node CLI (`bin/bank.mjs` dispatch via `bin/registry.mjs` and `bin/cmd/`, plus flat modules in `bin/`, no npm deps) driven by Claude Code hook events and an opencode plugin.
Data is Markdown files in a separate git repo, the bank; this repo holds code, adapters, skills and eval only.
Spec: `docs/spec/memory/README.md`; decision: `docs/adr/0032-memory-bank.md`.

- `SessionStart`: `hooks/hooks.json` runs `bank.mjs context glossary`, then `context protocol`, then `context rules`, then `context index` (four commands, each with its own 10,000-char stdout cap); `glossaryOutput()`, `protocolOutput()`, `rulesOutput()` and `indexOutput()` print the glossary, protocol, rules, the claimed backlog item and the knowledge index to stdout (injected into the session). Every rule loads here; no `paths:` rules (see `docs/proposals/2026-10-25-drop-paths-rules.md`). See `protocol/protocol.md`.
- `UserPromptSubmit` and `Stop`: `context-guard` reads hook JSON on stdin; `contextGuard()` warns on stdout once the transcript passes `CTX_WARN` tokens and keeps a per-session marker file. On `UserPromptSubmit` it also runs `turnNudge()`: every 10th user turn, when the bank has no work log newer than the counter's birth (session start), a one-line nudge to write the log goes out as `additionalContext` (per-session counter file in `os.tmpdir()`).
- `PreCompact`: `log-stub` then `context-guard`; `contextGuard()` clears the session marker.
- `PreToolUse`: `git-guard`; `gitGuard()` answers with JSON `permissionDecision: deny` on stdout; on `git worktree add` with no claimed backlog item naming the branch (claim file owner = branch), it sends a one-line reminder as `additionalContext` instead (not a deny).
- `SessionEnd` (also `PreCompact`, opencode turn end): `log-stub`, then `sync --bg` at `SessionEnd` only (`hooks/hooks.json`; opencode does not sync); `logStub()` writes `bank:work/<p>/log/<date>-<hhmm>-stub-<sid8>.md` pointing at the transcript, with `extractSignals()` error markers, user turns (turn 1, post-interrupt, mid-session; capped at 8 lines), tool uses (first prompt, post-interrupt, 160 chars, redacted, `L<n>` pointers), final assistant excerpt (`assistant final:`, up to 10 lines from the tail), denied commands and bank writes, no stub under `os.tmpdir()` or `/tmp`; `SessionEnd` stamps `session:`/`cwd:` into the session's logs, unless the agent already wrote a real log this session (`docs/adr/0035-session-error-signals.md`).
- /log, /handoff and /overview skills (agent writes): `bank:work/<p>/log/*.md`, `bank:work/<p>/handoff/*.md`. The /log skill (`agent-skills/log/SKILL.md`) runs `bank.mjs log-close <logfile>` after a final log; `closeLogFile()` stamps a closed time so the curator takes the log at once. The /overview skill (`agent-skills/overview/SKILL.md`) is user-invoked: it rewrites and splits out non-pointer content of `bank:knowledge/<p>/overview.md`.
- /curate: the skill (`agent-skills/curate/{SKILL,agents/curate-extractor,agents/curate-writer,agents/curate-drafter}.md`) drives `bin/curate.mjs` (loaded from `bin/cmd/curate.mjs`); one project and one commit per run (`docs/spec/memory/curator.md`, `docs/adr/0033-curate-trace-and-signals.md`, `docs/proposals/2026-10-24-curate-role-split.md`).
  - `bin/curate.mjs prep [--project p|--all] [--batch N] [--latest N] [--skip-session <id>]` (default 3; `--latest N` keeps only the N newest units, older ones stay uncurated): pairs uncurated logs and stubs by `session:` into units, skips live sessions and curated files (`curated:` run id with a matching hash, or no hash), lists noise stubs, makes no commit, records `startCommit` and writes `bank:.cache/curate/<run>/` (`units.json`, `batch-<k>.prompt.md`); log and stub lines are numbered in the batch prompt; `--skip-session` (id >= 8 chars, else exit 2) leaves out logs whose `session:` starts with the id and the stub `-stub-<first 8 chars>.md` (the /curate skill passes the orchestrator's own session id) and prints `skip session <id>: <n> files`.
  - Extract: `curate-extractor` subagents (one per batch, in parallel waves) write only `batch-<k>.json`; their task prompt comes from `bank context agent extractor`.
  - `bin/curate.mjs validate --run <id>` checks the batch JSONs (a candidate's `log` is its unit's log or its stub, `line` checked against that file's line count, `label` in fact|lesson, `keep` boolean), assigns claim ids, and writes `claims-fact.json`, `claims-lesson.json`, `drops.json`; a failed batch prints its errors and a last line `failed: 2,5`.
  - `bin/curate.mjs grep --run <id>` (`bin/curate-repo-grep.mjs`) greps each fact claim against its project's repo and writes `claims-fact-grepped.json` (claims carry `grep` hits, or `ungrepped: true` when the repo is unknown or grep failed); `bin/curate.mjs inputs --run <id>` (`bin/curate-inputs.mjs`) writes the drafter inputs `index.txt` (INDEX rows), `rules.json` (rule paths + summaries), `skills.txt` (skill names).
  - In parallel: one `curate-writer` subagent writes the `knowledge/` notes and `writer/manifest.json` (status `new|updated|skip`); one `curate-drafter` subagent writes staged rules under `<run>/rules/` and `drafts.json` (with `decline_hint`).
  - `bin/curate.mjs verify --run <id>` checks the writer manifest (note mtime vs `started` in `units.json`, rejecting false receipts), claim id invariants, and the staged draft files, and writes `summary.txt` (writer manifest schema: see Invariants and gotchas).
  - The orchestrator reports the run's changes and shows drafts via `bin/curate.mjs apply --run <id> --show` (writer manifest block first, `decline-hint:` lines, `declined-before:` on ledger-matched drafts); approved drafts are written via `bin/curate.mjs apply --run <id> --yes <numbers>` which copies to `rules/` and records `apply.json`; drafts declined via `--decline-reasons` (JSON `{"<n>": "<reason>"}`, required per declined draft) are recorded as `declined` in `apply.json` and recorded in `bank:curate/decisions.jsonl`; `--veto-notes <scope>/<slug>,...` undoes writer notes (`new` removes the file, `updated` restores it from `startCommit`).
  - `bin/curate.mjs commit --run <id>` (exit 1 on a unit file changed since prep, missing `apply.json`, or an already committed run) stamps `curated: <run-id> <hash12>` on processed logs (`<run-id>` only on stubs), prints bank check as warnings (never halts), writes `body.txt` (note summary from the manifest, rule decisions from `apply.json`), calls `bank sync --msg body.txt`, and writes `committed.txt` (sha of the commit whose body has `run: <id>`; a rerun refuses). Nothing deletes logs or stubs.
  - Run dir `bank:.cache/curate/<run>/` (self-gitignored): `units.json` (incl. `started` ms, `startCommit`), `batch-<k>.prompt.md`, `batch-<k>.json`, `claims-fact.json`, `claims-lesson.json`, `drops.json`, `claims-fact-grepped.json`, `index.txt`, `rules.json`, `skills.txt`, `writer/manifest.json`, `rules/<scope>/<slug>.md`, `drafts.json`, `apply.json`, `summary.txt`, `body.txt`, `committed.txt`.
- Backlog: `backlogCmd()` add writes `bank:work/<p>/backlog/<id>.md`; claim writes `<id>.claim` (owner = `claimKey()`, the branch or `dir:<repo>`); done moves the item to `backlog/done/<id>-<date>.md` (`docs/adr/0034-backlog-replaces-state.md`).
- `bank setup`: `bin/setup.mjs` creates the bank skeleton (`git init`), links `~/.config/luna-bank/{framework,bank}`, `~/.local/bin/bank`, skills into `~/.claude/skills/`, the curate agents and `implementer.md` into `~/.claude/agents/`, rules into `~/.claude/rules/bank`, installs the Claude plugin, links the opencode plugin, critic, implementer, curate agents and commands (`handoff`, `log`, `overview`); ends with `check()`.
- `bank ui`: `bin/serve.mjs` serves `bin/serve.html` on 127.0.0.1; page has project filter, semantic search (knowledge only, button or Enter), chips for curated/state/dead; `POST /api/commit` creates a local snapshot commit (no push, secrets held back); delete moves a file to `BANK_TRASH` (restorable). After a UI change, verify interactively: render a sample doc containing inline code and click each control through its values - headless screenshots alone miss layout bugs (flex container turning each text node and inline `<code>` into its own column) and value mismatches (`<option value=mtime>` vs sort key `modified`).
- opencode: `adapters/opencode/bank.js` calls the same `bin/bank.mjs` per event (`docs/spec/memory/adapters.md`); at session start it runs `context glossary`, `context protocol`, `context rules --global` and `context index`, once per session.
- pi: `adapters/pi/bank.ts` calls the same `bin/bank.mjs` per event (`docs/spec/memory/adapters.md`); it runs `context glossary`, `context protocol`, `context rules --global` and `context index` on the first `before_agent_start` run per session; the output is cached and appended to the system prompt on every run (pi resets the returned `systemPrompt` per run).

## Data and storage layout

No DB of record. State is the bank git repo plus links under `~/.config/luna-bank`; `bank search` keeps a rebuildable, self-gitignored cache `bank:.cache/bank.db`.
- Layers (Rules / Knowledge / Work), scope axis (`<project>` | `global`) and per-layer CRUD: `protocol/protocol.md` `## Bank`; spec `docs/spec/memory/README.md` Layers.
- `bank:knowledge/`: durable notes, `global/` and per project; the index is built by `indexOutput()`. `bank:knowledge/<p>/overview.md` holds project pointers (Purpose, Aliases, Repo path, Docs, Entry points, Related; template in `protocol/knowledge.md`), updated by sessions, /curate and /overview.
- `bank:work/<p>/log/`: session logs and stubs; never deleted, `curated: <run-id> <hash12>` marks the processed logs, stubs carry `curated: <run-id>` (hash and re-curation: Invariants).
- `bank:.cache/curate/<run>/`: curate run files (see the /curate flow).
- `bank:work/<p>/backlog/`: open items `<id>.md` and claims `<id>.claim`; closed items in `backlog/done/`. Only `bin/backlog.mjs` reads this layout; exceptions: `bin/serve.html` open chip (browser code) and eval fixture banks (`eval/questions.mjs`, `eval/run.mjs`).
- `bank:work/<p>/handoff/`: handoff notes.
- `bank:work/<p>/docs/`: project work docs: plans always; proposals, specs, reports, design notes when the repo forbids docs.
- `bank:rules/`: `global/` and per-project rules loaded at session start.
- `bank:curate/decisions.jsonl`: decision ledger (one bank-wide file), written by `curate apply` (declines) and `curate commit` (skips) through `recordDecisions()`, read by `curateInputs()` into the slices; not a rule file.
- Format and budgets: `protocol/protocol.md` and reference files; `bank check` enforces them.

## Annotated directory tree

- `adapters/`: opencode and pi ports (`adapters/opencode/`, `adapters/pi/`); touch when changing hook behavior, to keep parity.
- `agent-skills/`: skills (list: `ls agent-skills/`; `changelog` updates CHANGELOG.md, `map` refreshes this map, `pr` is the PR body template, `redesign` opens the option space before constraints, `writing-plans` writes plans for /orchestrate); touch to change an agent workflow.
- `auto-learn-skills/`: learned skills routed from moment-of-use lessons (`compressing-prompt-files`, `editing-agent-files`, `implementer-brief`).
- `agents/`: shared subagent definitions `agents/critic.md` and `agents/implementer.md`; touch to change the reviewer or implementer. Curate agents live in `agent-skills/curate/agents/*.md`. The plugin does not ship them; `bank setup` links the curate agents and `implementer.md` into `~/.claude/agents/`, and `critic.md` and `implementer.md` into opencode.
- `.claude-plugin/`: Claude Code plugin manifest and marketplace; touch when changing plugin metadata.
- `tools/`: dev tools outside the bank loop (`tools/session-audit.mjs`: token-waste audit of Claude Code transcripts); not loaded by hooks.
- `bin/`: CLI dispatch `bin/bank.mjs`, registry `bin/registry.mjs`, command descriptors `bin/cmd/`, and flat modules (per-module list: Entry points), `bin/util.mjs` (leaf, like `bin/paths.mjs`), `bin/setup.mjs`, `bin/uninstall.mjs`, `bin/serve.mjs`, `bin/curate.mjs` (dispatcher), `bin/curate-lib.mjs`, `bin/curate-ledger.mjs`, `bin/curate-{prep,validate,verify,apply,commit,repo-grep,inputs}.mjs`, tests in `bin/curate-*.test.mjs`, shared test helpers in `bin/testkit.mjs`; touch for any behavior change.
- `docs/`: spec, ADRs, proposals, reports, overview; touch with every design change.
- `eval/`: bank benchmark (`eval/run.mjs`, `eval/questions.mjs`; `eval/select.mjs`: pure question selection and `refsRead`; `eval/search.mjs`: search eval, rg baseline vs fts/sem/hybrid on `eval/search-queries*.jsonl`; `eval/curate-pilot/`: curate extractor pilot harness; `eval/curate-roles/`: curate writer/dedup/extractor role eval, haiku vs sonnet); touch when changing what the bank must inject.
- `hooks/`: `hooks/hooks.json`; touch to add or change a hook event.
- `protocol/`: `glossary.md` (term definitions) then `protocol.md` printed at SessionStart, each by its own command; the other files are refs read on demand via `${BANK_REF}`.

## Code architecture

Current: flat `bin/` modules; imports go down from `bin/cmd/` to domain modules to the leaf owners (`paths`, `frontmatter`, `logs`, `secrets`, `time`, `util`, `curate-lib`); `bin/map.test.mjs` checks import direction and 6 owner regexes.
Target: layers as folders under `bin/` (`cmd` → `feature` → `entity` → `infra`, `source/` at the edge), one `LAYERS` table, hot path derived from `hooks/hooks.json` and adapters, contract tests on recorded adapter fixtures.
`main` does not match the target yet; rules for new code are in `CODING_STANDARDS.md`.
Decisions, target tree, migration order and open questions: `docs/proposals/2026-10-31-code-architecture.md`.

## Entry points and external dependencies

Entry points:
- `bin/bank.mjs`: builds `USAGE` from `COMMANDS`, `printUsage()`, handles `--help`/`-h`, unknown command, the `NO_BANK` pre-check, the stdin TTY check, then calls the command's `run`; no module imports it (no cycle).
- `bin/registry.mjs`: exports `COMMANDS` (ordered array of `{name, help, needsBank, stdin, run}`); cmd files do not import it (no cycle).
- `bin/cmd/`: one default-export descriptor file per command (`bin/cmd/context.mjs`, `bin/cmd/log-stub.mjs`, `bin/cmd/log-close.mjs`, `bin/cmd/context-guard.mjs`, `bin/cmd/git-guard.mjs`, `bin/cmd/check.mjs`, `bin/cmd/backlog.mjs`, `bin/cmd/recent.mjs`, `bin/cmd/curate.mjs`, `bin/cmd/search.mjs`, `bin/cmd/sync.mjs`, `bin/cmd/ui.mjs`, `bin/cmd/setup.mjs`, `bin/cmd/uninstall.mjs`); `setup`, `uninstall`, `ui`, `curate`, `search` use dynamic import inside `run` so hook commands never load them.
- Modules (flat in `bin/`; leaf first, imports go downward):
  - `bin/paths.mjs` (leaf): `BANK`, `NO_BANK`, `HOME`, `CFG` (`~/.config/luna-bank`, where `bank setup` links live), `ROOT` (framework checkout) consts (no parameterisation), `git()`, `gitBank()`, `project()`, `branch()`, `cfgBank()`, fs helpers `mds()`, `mdsDeep()`, `inRoot()`, `isDir()`, `dirs()`, `load()`, `load2()`, `lines()`, text helpers `clip()`, `cap()`.
  - `bin/frontmatter.mjs`: frontmatter and curated state: `parse()`, `setFm()`, `bodyOf()`, `FM_RE`, `unitHash()`, `isCuratedText()`.
  - `bin/logs.mjs`: log files and signals; owns the log/stub name format and the `session:` field, consumed by `bin/stub.mjs` and `bin/curate-prep.mjs`: `logs()`, `logState()` (live-transcript check skips `opencode ` pointer stubs), `extractSignals()`, `stubNoise()`, `isStub()`, `STUB_PREFIX`, `STUB_PREFIX_RE`, `stubId()`, `stubName()`, `sessionOf()`, `closeLogFile()`, `setClosedFrontmatter()`, `closedMs()`, `OUTCOME_RE`.
  - `bin/backlog.mjs`: backlog items and claims: `backlogCmd()`, `items()`, `claimKey()`, `bdir()`, `itemPath()`, `claimPath()`, `itemRel()`, `bdirRel()`, `isOpen()`, `okId()`, `doneChecker()`, `claimedBy()`, `backlogOf()`, `slug()`, `byTaken()`, `itemLine()`, `closedTargets()`; sole owner of the backlog file layout; other modules ask it.
  - `bin/context.mjs`: SessionStart output: `rulesOutput()`, `indexOutput()`, `rulesOf()`, `protocol()`, `protocolOutput()`, `glossary()`, `glossaryOutput()`; budget constants `INDEX_MAX`, `OUT_WARN`, `OC_MAX` exported (check imports them; `OUT_MAX` is in `bin/paths.mjs`); `ITEM_WARN`, `BACKLOG_MAX`, `CURATE_AT` internal to `rulesOutput()`.
  - `bin/recent.mjs`: session timeline: `recent()`, `recentData()`, `recentLine()`.
  - `bin/stub-claude.mjs` (leaf): Claude Code session source for the log stub: transcript JSONL, subagent transcripts, command markup; exports `applies(h, sid)` and `read(h, sid)` (normalized records).
  - `bin/stub-opencode.mjs` (leaf): opencode session source for the log stub: `ses_` ids, `opencode session export`, export to normalized records; exports `applies(h, sid)` and `read(h, sid)`.
  - `bin/stub.mjs`: generic stub writer + `SOURCES` pick of a session source: `logStub()`; internal `stubRun()` (stub rewrite, keeps `curated:` while signals are unchanged); sources hand it normalized records per the contract in its header comment.
  - `bin/secrets.mjs`: secret-scan regexes: `SECRETS`; used by `bin/stub.mjs` (redaction), `bin/check.mjs` (lint) and `bin/sync.mjs` (snapshot hold-back).
  - `bin/time.mjs`: local date formatting helpers, zero dependencies: `today()`; used by `bin/sync.mjs`, `bin/curate-apply.mjs`, `bin/backlog.mjs`.
  - `bin/guards.mjs`: hook guards: `contextGuard()`, `gitGuard()`.
  - `bin/check.mjs`: bank validation: `check()`, `checkData()`, `lintLog()`, `checkProtocolRefs()` (exempts `glossary.md`, which is printed, from the "not named" rule), `checkRoleSections()`; `RULES_MAX` defined here.
  - `bin/sync.mjs`: bank commit and push: `syncBank()`, `snapshotBank()` (async local commit, no push; used by `bin/serve.mjs` `POST /api/commit`).
  - `bin/util.mjs` (leaf): neutral helpers, no bank or curate imports: `readJson()`, `writeJson()`, `one()`; consumed by curate modules, `bin/testkit.mjs`, `bin/map.test.mjs` and eval.
  - `bin/curate.mjs`: curate dispatcher: `curateCmd(sub, args)` builds ctx `{o, git, has, cacheDir}`, loads run `R`, dispatches; re-exports pure helpers and `unitHash` for tests.
    - `bin/curate-lib.mjs`: constants (`LABELS`, `DROP`, `STATUSES`, `WRITES`, `SKIP_REASONS`, `DRAFT_SKIPS`, `RUN_RE`, `SLUG`, `EXTRACT_SECTIONS`, `ROLE_SECTIONS`), small helpers (`sameText`, `numbered`, `TAG`, `logOf`), pure helpers (`sliceSections`, `sliceMarkdownSections`, `pairUnits`, `unitText`, `validateBatch`, `validateReport`, `summaryLines`, `appendTodo`, `outcomeLines`, `reportSlug`/`Path`/`Src`, `groupSrc`) and shared run helpers (`readReports`, `readReportFiles`, `factGroups`, `lessonGroups`, `unitProblems`, `groupErrors`, `buildRolePrompt`); `one`/`readJson`/`writeJson` re-exported from `bin/util.mjs`.
    - `bin/curate-{prep,validate,verify,apply,commit,repo-grep,inputs}.mjs`: per-command modules: `prep(ctx)`, `validate(R, ctx)`, `repoGrep(R)`, `curateInputs(R, ctx)`, `verify(R, ctx)`, `apply(R, ctx)`, `commit(R, ctx)`.
  - `bin/search.mjs`: `searchFull()`, `indexAll()`, `formatPlain()`, `rrf()`, `ftsQuery()`.
  - `bin/setup.mjs`, `bin/uninstall.mjs`, `bin/serve.mjs`: `setup`, `uninstall` and `ui`; import leaf modules directly.
  - `bin/testkit.mjs`: shared test helpers (`tmp()` dirs removed after the test file, `SCRIPT`); not a test file.
- Commands (registry `bin/registry.mjs`, one file each in `bin/cmd/`):
  - `check`: `check()` validates budgets (`RULES_MAX` on rules only, over-budget warns (D16) and `context rules` sheds to `not loaded` lines (D18), `INDEX_MAX`, output sizes `OUT_MAX`/`OUT_WARN` per CC hook command, `OC_MAX` for opencode `rules --global` + `index` total; no opencode warn); `glossary` and `protocol` outputs are each bound once, scope-independent (`OUT_MAX`/`OUT_WARN`); opencode total = glossary + protocol + `rules --global` + `index`; prints one `size glossary: N chars` and one `size protocol: N chars` info line, then one `size <scope>:` info line per scope (global + each project: context rules chars, index chars and lines, opencode total) before bad/warn lines; `checkData()` returns it as `info`, never in bad/warn, never fails; frontmatter, sources, secrets checked; a rule with `paths:` frontmatter is an error (`paths:` is dropped, see `docs/proposals/2026-10-25-drop-paths-rules.md`); logs with missing/out-of-order headings warn; `staleRefs()` warns on knowledge refs with a line number, a missing path or an unknown commit.
  - `context`: `glossaryOutput()`, `protocolOutput()`, `rulesOutput()`, `indexOutput()`; `glossary` prints `protocol/glossary.md` and `protocol` prints `protocol/protocol.md` (each SessionStart's own command; glossary first).
  - `backlog`: `backlogCmd()`, `items()` (`list|add|claim|done|release|drop`); `backlog add --intent` writes the item's `Intent:` line (empty without the flag).
  - `curate`: dispatcher `bin/curate.mjs` (loaded from `bin/cmd/curate.mjs` by dynamic import; `curateCmd(sub, args)` imports leaf modules directly, never `bin/bank.mjs`; per-command code lives in `bin/curate-<cmd>.mjs`, `grep` in `bin/curate-repo-grep.mjs`, `inputs` in `bin/curate-inputs.mjs`): subcommands `prep`, `validate`, `grep`, `inputs`, `verify`, `apply` (`--show`, `--yes`), `commit`. `curate prep [--project p|--all] [--batch N] [--latest N] [--skip-session <id>]` writes run dir `bank:.cache/curate/<yyyymmdd-hhmmss>-<p>/` (`units.json` incl. `started` (ms) and `startCommit`, `files`: content hash of every unit log, stub and noise stub; `batch-<k>.prompt.md`), no git writes; `curate validate --run <id>` checks `batch-<k>.json` per batch (a candidate's `log` is its unit's log or its stub, `line` checked against that file's line count, any other `log` fails; last line `failed: 2,5`), assigns claim ids, and writes `claims-fact.json`, `claims-lesson.json`, `drops.json` (extractor `keep: false` becomes drop `not-durable`; a `<p>/<slug>` target for another project is kept only when `knowledge/<p>/` or `work/<p>/` exists, else the candidate becomes drop `unknown-project:<p>`); `curate grep --run <id>` greps each fact claim against its project's repo and writes `claims-fact-grepped.json` (claims carry `grep` hits, or `ungrepped: true` when the repo is unknown or grep failed); `curate inputs --run <id>` writes the drafter inputs `index.txt` (INDEX rows), `rules.json` (rule paths + summaries), `skills.txt` (skill names); `curate verify --run <id>` checks the writer manifest against note mtimes vs `started` (rejects false receipts), claim id invariants, and staged draft rule files, and writes `summary.txt`; `curate apply --run <id> --show` shows the writer manifest block and staged rule drafts; `curate apply --run <id> --yes <numbers>` copies approved drafts into `rules/`, sets frontmatter (`source`, `created`, `summary`), deletes any `from` path, writes `apply.json` `{applied, declined, vetoed}`, and records each declined draft in `bank:curate/decisions.jsonl` (`curateInputs()` slices it into the drafter's `decisions-rule.txt` for `declined_before` matching); `--decline-reasons '{"<n>": "<reason>"}'` supplies the required user reason per declined draft (declining without one exits 1), `--veto-notes <scope>/<slug>,...` undoes writer notes (`new` removes the file, `updated` restores it from `startCommit`); `curate commit --run <id>` exits 1 on a unit file changed since prep, missing `apply.json` or an already committed run, stamps `curated: <run-id> <hash12>` on processed unit logs (`<run-id>` on stubs), prints `checkData()` errors as warnings (never halts), writes `body.txt` (note summary from the manifest, rule decisions from `apply.json`), then `bank sync --msg body.txt` (commits and pushes the whole bank); `committed.txt` records the sha and a rerun refuses.
  - `recent`: `recent()` (`recent [--days N]`), read-only timeline of sessions across projects.
  - `search`: loaded from `bin/cmd/search.mjs` by dynamic import of `bin/search.mjs`; `searchFull()` hybrid FTS5 BM25 + ollama embeddings merged by `rrf()` (design: `docs/adr/0036-ollama-embeddings.md`); index `bank:.cache/bank.db` is a read-only cache (corrupt or stale: delete and rebuild once). Result line: `path<TAB>via(fts|sem|fts+sem)<TAB>strength<TAB>summary` + `  > snippet` (strength `cos=0.612` when via includes sem, else `bm25=4.31`; RRF score only in `--json`); `# no matches` when empty; `# mode: ...` first when degraded. `search <terms...> [--k N] [--fts-only|--sem-only] [--json]`, `search --index` (full index). No usable terms: usage on stderr, exit 0; unexpected error: exit 2. Env `BANK_EMBED_MODEL`, `OLLAMA_HOST` (non-loopback refused), `BANK_EMBED_BUDGET_MS`. Notes with `invalid_at` are not indexed. Knowledge walks (`search`, `mdsDeep`, `serve` `walk`) do not follow symlinked dirs; symlinked `.md` files count only if their target is inside the bank (applies to `check`, `ui`, `search`).
  - `sync`: `syncBank()` (`sync [--msg <file>] [--bg]`): `git add -A` on the whole bank, possible-secret files held back and named, commits `--msg` content or `bank: <project> <YYYY-MM-DD>` when staged, then fetch, rebase `--autostash`, push; `--bg` spawns detached (SessionEnd only).
  - `setup`: loaded from `bin/cmd/setup.mjs` by dynamic import of `bin/setup.mjs`; `--dry` previews.
  - `uninstall`: loaded from `bin/cmd/uninstall.mjs` by dynamic import of `bin/uninstall.mjs`; `--dry` previews.
  - `ui`: loaded from `bin/cmd/ui.mjs` by dynamic import of `bin/serve.mjs`.
  - `log-stub`: `logStub()`; `log-close`: `closeLogFile()` and `setClosedFrontmatter()`.
  - `context-guard`: `contextGuard()`; `git-guard`: `gitGuard()`.
- `hooks/hooks.json`: events to commands, via `${BANK_FRAMEWORK:-$HOME/.config/luna-bank/framework}/bin/bank.mjs`.
- `.claude-plugin/plugin.json`: plugin manifest that ships the hooks.
- `adapters/opencode/bank.js`: opencode v2 plugin.
- `bin/serve.mjs`: `GET /`, `GET /api/state`, `GET /api/file`, `GET /api/search?q=` (wraps `searchFull()` of `bin/search.mjs`, k=20, returns `{status, hits}`, empty/no-term query returns no hits), `POST /api/commit` (local commit via `snapshotBank()`, no push, secrets held back), `DELETE /api/file`, `POST /api/restore`; non-GET needs header `x-bank: 1`; optional per-file fields of `/api/state`: `curated` (logs and stubs under `work/<p>/log/`, via `isCuratedText()`), `dead` (frontmatter `invalid_at`), `state` (`taken`|`blocked` open items, `done` for `backlog/done/`).

External CLIs shelled out to:
- `git`: bank commits (`bank sync` via `syncBank()`, incl. `curate commit`), repo root and branch lookup (`git()`, `gitBank()` in `bin/paths.mjs`), `syncBank()` fetch/rebase/push, `bank setup` init, `bin/serve.mjs` (`git -C <bank>`).
- `gh`: `git-guard` push runs `gh pr view <branch>` to see if the PR is merged.
- `opencode`: `bin/stub-opencode.mjs` runs `opencode session export` for stubs.
- `claude`: `bin/setup.mjs` plugin install; `eval/run.mjs` runs `claude -p` as the model under test.

Env vars: `MEMORY_BANK` (bank path), `BANK_FRAMEWORK` (framework path used by `hooks/hooks.json`), `BANK_TRASH` (`bank ui` trash dir), `CLAUDE_CONFIG_DIR` (set by `eval/run.mjs` to an isolated dir for the model under test).

## Boundaries and conventions

- `adapters/opencode/bank.js` and `adapters/pi/bank.ts` talk to the bank only by spawning `node bin/bank.mjs`, never by import. The 5 s timeout applies to the `execFile` calls only; `log-stub` is spawned detached without a timeout.
- Hook commands (`log-stub`, `context-guard`, `git-guard`) read JSON from stdin; `git-guard` answers by JSON on stdout.
- Exit codes:
  - `check`: 1 on problems or a missing bank.
  - Other commands that need a bank (`backlog`, `curate`, `recent`): 2 when it is missing, and 2 on usage errors; `backlog` also 1 on runtime failure (gh failed, main checkout refused).
  - `recent`: also 1 when `recent()` throws.
  - `sync`: 1 only for not-a-repo, detached HEAD, unreadable `--msg`; 0 otherwise, including runtime failures (one stderr line).
  - Hook commands: 2 only when stdin is a TTY, otherwise 0 even on error (error to stderr).
  - `log-close`: always 0.
- Tests: `*.test.mjs` next to the code, `node:test`; `bin/map.test.mjs` guards this map.
- Writer manifest schema (frozen; `bank:.cache/curate/<run>/writer/manifest.json`, one JSON array of entries): `{target, status: new|updated|skip, claims: [id] (non-empty), summary (<=80 chars), reason?, note?, ungrepped?}`; `target` = `<scope>/<slug>` (scope = project or `global`, as in `agent-skills/curate/agents/curate-writer.md`); skip entries need `reason` `in-repo|dup-note|thin|pointer` and still carry their claim ids in `claims`; `src` (source log file names) is derived by the script from claim ids via `drafts.json` (`lessonGroups`). `curate verify` rejects invented, duplicate or missing claim ids (the manifest's id union must equal `claims-fact-grepped.json`/`claims-fact.json`), false receipts (`new|updated` whose note mtime predates run `started`, `skip` whose note changed during the run), bad note frontmatter (missing `source`/`created`/`summary`, `summary` >80 chars) and bad staged rule drafts; `summary.txt` gets one `<status> <slug>: <summary> (src: ...)` line per write and `skip <reason>: <n>` per skip reason.
- `curated: <run-id> <hash12>` frontmatter on a log (`curated: <run-id>` on a stub) marks it processed; `isCuratedText()` (`bin/frontmatter.mjs`) is true with a run id and either no hash or a hash equal to `unitHash(text).slice(0, 12)`, so a log whose body was edited after the stamp is uncurated again (`unitHash` hashes the body, frontmatter excluded: `closed:`, `session:`, `cwd:` are written at SessionEnd); `logs()`, `curateCmd()` prep, `check()` log lint, the recent listing and the nudge use it; `stubRun()` keeps it on rewrite only while the stub's signals and `user turns:`/`tool uses:` counts are unchanged (a resumed session drops it); nothing deletes logs. Run paths for a run of project `<p>`: notes from writer manifest entries (`knowledge/<scope>/`, any existing project or `global`), unit logs/stubs (`work/<p>/log/`), and the rules approved via `apply --yes` (recorded in run-dir `apply.json` `{applied, declined, vetoed}`; declined rows carry a user-supplied reason from `apply --decline-reasons`).
- Log files: `<yyyy-mm-dd>-<hhmm>-<slug>.md`; stubs `<yyyy-mm-dd>-<hhmm>-stub-<sid8>.md`. Backlog: `<id>.md`, `<id>.claim`.
- Workflow rules (worktrees, PRs) are in `CLAUDE.md`; code rules (Node version, no npm deps, imports, owners) are in `CODING_STANDARDS.md`.

## Invariants and gotchas

- `bin/setup.mjs`, `bin/uninstall.mjs`, `bin/serve.mjs`, `bin/curate.mjs`, and `bin/search.mjs` are loaded from `bin/cmd/setup.mjs`, `bin/cmd/uninstall.mjs`, `bin/cmd/ui.mjs`, `bin/cmd/curate.mjs`, and `bin/cmd/search.mjs` by dynamic import (lazy: hook startup cost) and import leaf modules directly; no module imports `bin/bank.mjs`.
- `NO_BANK` lives in `bin/paths.mjs`, so `bin/cmd/context.mjs`, `bin/cmd/recent.mjs`, and `bin/cmd/search.mjs` import it statically without touching `bin/registry.mjs`.
- `gitGuard()` denies `git checkout|switch` only on a main checkout (git dir equals common dir); worktrees are free.
- `gitGuard()` denies `git push` on a non-main branch whose PR is `MERGED` per `gh pr view`; with no `gh` or no PR it allows.
- `git-guard` checks the hook `cwd`, ignoring a preceding `cd` in the command.
- Claude Code cuts each hook command's stdout at 10,000 chars, so `cap()` (`bin/paths.mjs`) truncates `context` output below `OUT_MAX`; only `context rules --global` (opencode, no per-command cap) uses `OC_MAX` (28,000 chars, glossary + protocol + `rules --global` + index). New text in rules or INDEX can hit these caps; `check()` warns before it does.

## Docs map

| Folder | Holds | Naming |
|---|---|---|
| `docs/spec/memory/` | the bank spec: protocol, curator, adapters, eval | `<topic>.md` |
| `docs/adr/` | accepted decisions | `<NNNN>-<slug>.md` |
| `docs/proposals/` | discussion outcomes with decisions and rejected options | `<date>-<slug>.md` |
| `docs/reports/` | spikes, options, critic output | loose `<date>-<topic>.<ext>` files plus topic folder `2026-10-17-backlog/`; planned layout in `docs/proposals/2026-10-19-docs-layout.md` |
| `docs/reference/` | external systems and architecture reference notes | `<topic>.md` or `<topic>.archify.md` |
| `docs/overview/` | HTML explainer pages | `NN-<topic>.html` or `<topic>.html` |
