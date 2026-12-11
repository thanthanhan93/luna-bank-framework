# Graph Report - luna-bank-framework  (2026-11-24)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 2856 nodes · 9031 edges · 127 communities (124 shown, 3 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 291 edges (avg confidence: 0.92)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `aecec85a`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- feature/setup.mjs
- session-analysis.mjs
- session-audit.mjs
- bank.test.mjs
- feature/check.mjs
- ref_node_path
- runFiles
- skill.mjs
- audit-history.mjs
- today
- check.test.mjs
- feature/search.mjs
- Findings Data Schema
- commit.mjs
- feature/check.mjs
- measure-kit.mjs
- entity/backlog.mjs
- Bank Git Sync
- verify.mjs
- Work: `work/<project>/`
- log-list.mjs
- apply.mjs
- ref_node_url
- tmp
- Ledger Lock Testing
- driver.mjs
- feature/backlog.mjs
- entity/guard.mjs
- curate/bg.mjs
- serve.mjs
- guard-check.mjs
- guard-check.mjs
- ledger.mjs
- map.test.mjs
- feature/log-sweep.mjs
- commit.mjs
- guard-show.mjs
- Skill Usage Tracking
- feature/context-check.mjs
- Memory Bank ADRs
- mkbank
- feature/log-stub.mjs
- sections.mjs
- Item Sync State
- guard-signal.mjs
- audit-session-cost.mjs
- parse
- parse
- archive.mjs
- feature/sync.mjs
- fs.mjs
- Bank (memory data repo)
- entity/guard.mjs
- Memory: adapters
- Repo Grep Overview
- Bank Guard Checks
- Module Catalog Spec
- Project index
- Curate Run Findings
- Guard Dispatch
- Coding Standards
- pure.test.mjs
- knowledge-notes-unread-90d.mjs
- guard-dispatch.test.mjs
- testkit.mjs
- curate-accept-share.mjs
- guard-reply.mjs
- guard-dispatch.mjs
- Luna Bank Framework Map
- gate.test.mjs
- Audit framework spec
- Steps
- run-state.mjs
- audit-history.mjs
- guard-dispatch.test.mjs
- measure-run.mjs
- cache.mjs
- feature/skill-use.mjs
- preflight.mjs
- Audit framework spec
- Ollama Embeddings Decision
- skill-use.test.mjs
- Session log format
- capture-measure.mjs
- guard-list.mjs
- inputs.mjs
- Curate Pipeline Design
- bank-use.test.mjs
- protocol.md
- capture-measure.mjs
- bank-use.test.mjs
- Bank (memory data repo)
- measures.mjs
- feature/git-guard.mjs
- registry.mjs
- Code index: how this code space is indexed and asked
- Dispatch Timeout Guards
- isoWeek
- guard-limits.mjs
- cfg
- GitHub PR Utilities
- Session Guard Blocking
- guard-inject-fires-per-session.mjs
- 0032-memory-bank.md
- Memory: curator
- Code index: how this code space is indexed and asked
- Config Loading
- checkParity
- post-checkout
- Adapter Command Parity
- 0041: Guards: definition, two effects, one declaration for every CLI, authored by hand
- post-merge
- graphify-fresh.mjs
- closeLogFile
- pstackSheetsStep
- walkFiles
- 0033: Curate keeps a trace of every candidate and reads mechanical session signals
- 0035: Stub signals carry tool error text; session log uses a fixed template
- bank-memory
- Memory: eval
- 0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand
- bank-memory
- walkFiles
- 0032-memory-bank.md

## God Nodes (most connected - your core abstractions)
1. `tmp()` - 143 edges
2. `runFiles()` - 106 edges
3. `cfg()` - 87 edges
4. `readJson()` - 66 edges
5. `today()` - 62 edges
6. `checkData()` - 55 edges
7. `g()` - 50 edges
8. `parse()` - 48 edges
9. `project()` - 44 edges
10. `BANK` - 44 edges

## Surprising Connections (you probably didn't know these)
- `4. Subagent start` --references--> `subagentMain()`  [INFERRED]
  docs/spec/memory/adapters.md → bin/feature/context.mjs
- `2. Session start: main inject` --references--> `contextMain()`  [INFERRED]
  docs/spec/memory/adapters.md → bin/feature/context.mjs
- `8. Inputs` --references--> `readLedger()`  [INFERRED]
  docs/spec/memory/curator.md → bin/entity/ledger.mjs
- `8. Search` --references--> `knowledgeFiles()`  [INFERRED]
  docs/spec/memory/README.md → bin/entity/note.mjs
- `Interfaces` --references--> `claimedBy()`  [INFERRED]
  docs/spec/memory/README.md → bin/entity/backlog.mjs

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Backlog item lifecycle and sync** — docs_spec_memory_readme_backlog_item_format, docs_spec_memory_readme_item_status, docs_spec_memory_readme_sync_cache, bin_entity_backlog, bin_feature_backlog [EXTRACTED 0.90]
- **Archive and log-stub race signals (C1–C3)** — bin_feature_curate_archive, bin_feature_log_stub, docs_spec_memory_curator_orphan_stub [EXTRACTED 0.90]
- **Session-start injection flow** — docs_spec_memory_readme_session_start_inject, bin_feature_context, bin_infra_fs, protocol_protocol, protocol_glossary, docs_spec_memory_adapters [EXTRACTED 0.90]
- **Stateful guard authoring and fixture lifecycle** — protocol_guard_stateful_guard, protocol_guard_check_mjs, protocol_guard_fixtures, protocol_guard_tool_cap_block, protocol_guard_tool_cap_warn [EXTRACTED 0.90]
- **Memory eval question suite** — docs_spec_memory_eval_knowledge_recall, docs_spec_memory_eval_stale_fact, docs_spec_memory_eval_abstention, docs_spec_memory_eval_temporal, docs_spec_memory_eval_rule_compliance, docs_spec_memory_eval_cross_project_leakage, docs_spec_memory_eval_work_resume, docs_spec_memory_eval_memory_trigger, docs_spec_memory_eval_curate [EXTRACTED 0.95]
- **Memory bank entity model** — protocol_protocol, protocol_protocol_bank, protocol_protocol_rules, protocol_protocol_knowledge, protocol_protocol_skills, protocol_protocol_guards, protocol_protocol_log, protocol_protocol_backlog_item, protocol_protocol_work_doc [EXTRACTED 0.95]
- **Bank layers (rules, skills, knowledge, guards, work)** — docs_spec_memory_readme_rules_layer, docs_spec_memory_readme_skills_layer, docs_spec_memory_readme_knowledge_layer, docs_spec_memory_readme_guards_layer, docs_spec_memory_readme_work_layer [EXTRACTED 1.00]
- **Memory bank architecture ADR chain** — docs_adr_0032_memory_bank_adr, docs_adr_0033_curate_trace_and_signals_adr, docs_adr_0034_backlog_replaces_state_adr, docs_adr_0035_session_error_signals_adr, docs_adr_0036_ollama_embeddings_adr, docs_adr_0037_layer_membership_definitions_adr, docs_adr_0038_pi_coding_agent_adapter_adr, docs_adr_0039_work_layer_derived_states_adr, docs_adr_0040_rule_skill_boundary_retrieval_reachability_adr, docs_adr_0041_guards_definition_and_engine_adr [EXTRACTED 1.00]
- **Item worktree, parallel worktrees, verify-per-call and isolation hook** — docs_adr_0042_orchestrate_one_item_loop_one_item_one_worktree_one_pr, docs_adr_0042_orchestrate_one_item_loop_sequential_and_parallel_worktrees, docs_adr_0042_orchestrate_one_item_loop_verify_after_every_call, docs_adr_0042_orchestrate_one_item_loop_isolation_hook [INFERRED 0.75]
- **Auto mode as an arg with idea phase and override block** — docs_adr_0042_orchestrate_one_item_loop_auto_is_an_arg, docs_adr_0042_orchestrate_one_item_loop_auto_mode_override_block, docs_adr_0042_orchestrate_one_item_loop_auto_mode_idea_phase [INFERRED 0.80]
- **Knowledge note authoring, testing, indexing and splitting** — protocol_knowledge_note_format, protocol_knowledge_knowledge_test, protocol_knowledge_overview_note, protocol_knowledge_index, protocol_knowledge_note_warn_chars [INFERRED 0.80]
- **Bank protocol format specifications (guard, knowledge, log)** — protocol_guard, protocol_knowledge, protocol_log [INFERRED 0.80]
- **Tiered planning path decisions** — docs_adr_0042_orchestrate_one_item_loop_two_tiers, docs_adr_0042_orchestrate_one_item_loop_level1_plan_of_slices, docs_adr_0042_orchestrate_one_item_loop_settled_edit_skips_planning, docs_adr_0042_orchestrate_one_item_loop_found_plan_gets_one_reviewer [INFERRED 0.80]

## Communities (127 total, 3 thin omitted)

### Community 0 - "feature/setup.mjs"
Cohesion: 0.05
Nodes (48): adapterMs(), bank(), canonInput(), canonTool(), CONFIG_PATH, detach(), dispatched(), dump() (+40 more)

### Community 1 - "session-analysis.mjs"
Cohesion: 0.10
Nodes (14): AGENTS_DIR, EXPECTED, NOW, put, inHead(), jl(), made, SCRIPT (+6 more)

### Community 2 - "session-audit.mjs"
Cohesion: 0.10
Nodes (48): RELOAD, run(), ARCHIVE_SKILLS_DIR, CLAUDE_SKILLS_REL, descLines(), firstDescLine(), FRAMEWORK_COMMANDS_DIR, FRAMEWORK_SKILLS_DIR (+40 more)

### Community 3 - "bank.test.mjs"
Cohesion: 0.07
Nodes (51): appendComment(), backlogOf(), bdirRel(), byTaken(), clipBytes(), commentMs(), commentsOf(), DISPATCHER_LANES (+43 more)

### Community 4 - "feature/check.mjs"
Cohesion: 0.10
Nodes (42): countFindings(), readFindings(), stepFolders(), runFiles(), rj(), staged(), units(), apNoSha() (+34 more)

### Community 5 - "ref_node_path"
Cohesion: 0.07
Nodes (51): add(), attributeGrowth(), auditSubagents(), bashKey(), collect(), collectForks(), countTurns(), ctxOf() (+43 more)

### Community 6 - "runFiles"
Cohesion: 0.06
Nodes (33): blockBank(), brokenCtx(), brokenFw(), guardRun(), PRE, REPO_ROOT, staleBank(), STOP (+25 more)

### Community 7 - "skill.mjs"
Cohesion: 0.09
Nodes (45): run(), dbPath(), stripInvalidFacts(), blobVec(), budgeted(), budgetError(), checked(), chunkNote() (+37 more)

### Community 8 - "audit-history.mjs"
Cohesion: 0.09
Nodes (46): run(), folderProblems(), guardProblems(), layerDirs(), isOverview(), readSkillOverrides(), BANK_REF, check() (+38 more)

### Community 9 - "today"
Cohesion: 0.07
Nodes (27): LOG_PLATFORMS, section(), NOW, NOW, compute(), LAYERS, ROWS, compute() (+19 more)

### Community 10 - "check.test.mjs"
Cohesion: 0.04
Nodes (47): Appendix: judge prompts, Audit instruments, Automation, bank-memory / Every platform, bank-memory / Followed, bank-memory / Knowledge measures (snapshot history), bank-memory / Lean context, bank-memory / Right requirement (+39 more)

### Community 11 - "feature/search.mjs"
Cohesion: 0.06
Nodes (44): 0042: Orchestrate: one item per run, tiered planning, auto as a mode, Auto is an arg of orchestrate, not a second skill, Auto mode runs an idea phase and picks options by two thinkers, Auto mode overrides ask-and-wait text with one injected block, Brief carries decisions verbatim and points to sources by line range, Claims are quoted from real output, Context, Decisions (+36 more)

### Community 12 - "Findings Data Schema"
Cohesion: 0.07
Nodes (42): bank check, BANK_FRAMEWORK environment variable, bank guard list|show, BANK_TOOL_CAP_TABLE environment variable, CELLS and UNROUTED tables, check.mjs(event, ctx) check function, check.mjs(event, ctx), CLI limits (+34 more)

### Community 13 - "commit.mjs"
Cohesion: 0.12
Nodes (38): LAYER, logOf(), readUnits(), runDir(), runExists(), statusUnreadable(), unitsPath(), archiveSourceFiles() (+30 more)

### Community 14 - "feature/check.mjs"
Cohesion: 0.14
Nodes (42): apFile(), appliedRow(), apply(), applyChosen(), applyVetoes(), bankSha(), buildPlan(), changedSince() (+34 more)

### Community 15 - "measure-kit.mjs"
Cohesion: 0.12
Nodes (39): run(), causeWarning(), claimKey(), claimPath(), closeItem(), formatComment(), ID_MAX, KINDS (+31 more)

### Community 16 - "entity/backlog.mjs"
Cohesion: 0.08
Nodes (32): child(), MOD, why(), whyBank(), datesIn(), heldIn(), settledIn(), inBank() (+24 more)

### Community 17 - "Bank Git Sync"
Cohesion: 0.10
Nodes (27): lastSnapshotAt(), auditDir(), withLedgerLock(), RUN_STALE_MS, auditMain(), isDue(), removeMeasureRows(), snapshot() (+19 more)

### Community 18 - "verify.mjs"
Cohesion: 0.10
Nodes (32): run(), readSyncFail(), file(), groupNames(), isOff(), offSet(), setOff(), SUBAGENT_SWITCHABLE (+24 more)

### Community 19 - "Work: `work/<project>/`"
Cohesion: 0.07
Nodes (22): fileStub(), gb(), linked(), mkbank(), pstub(), put, addWt(), excludeFile() (+14 more)

### Community 20 - "log-list.mjs"
Cohesion: 0.05
Nodes (38): Backlog item, Bank, Bank docs, Bank glossary, Explaining fact, Fact, Guard, Guards: `guards/<scope>/` (+30 more)

### Community 21 - "apply.mjs"
Cohesion: 0.14
Nodes (32): run(), backlogItemOf(), itemRel(), bankFile(), isProjectName(), args, BANK, bodyCache (+24 more)

### Community 22 - "ref_node_url"
Cohesion: 0.09
Nodes (24): environment(), names, setup(), fakeGh(), put, syncSetup(), checkDataIn(), checkIn() (+16 more)

### Community 23 - "tmp"
Cohesion: 0.12
Nodes (31): dropItems(), firstBy(), dedupeManifestClaims(), F(), mergeDraftTargets(), notesMissingCreated(), repair(), staleStagedNotes() (+23 more)

### Community 24 - "Ledger Lock Testing"
Cohesion: 0.10
Nodes (26): run(), clearSyncFail(), syncFailPath(), writeSyncFail(), firstLine(), GIT_ENV, pushBank(), runGit() (+18 more)

### Community 25 - "driver.mjs"
Cohesion: 0.07
Nodes (25): adapterCallsCommand(), adapterCommands(), ADAPTERS, ALLOWED, checkParity(), ENTRY, escRe(), FAIL_MODE (+17 more)

### Community 26 - "feature/backlog.mjs"
Cohesion: 0.12
Nodes (33): dirs(), projectList(), runStamp(), BANK_JS, check(), extractStep(), failNoRun(), drive() (+25 more)

### Community 27 - "entity/guard.mjs"
Cohesion: 0.11
Nodes (22): clip80(), decisionKey(), DRAFT_SKIPS, isDraftLayer(), LEDGER_REL, MERGE_FIELDS, mergeDecisions(), norm() (+14 more)

### Community 28 - "curate/bg.mjs"
Cohesion: 0.12
Nodes (23): FIXTURE_NAME_RE, hasMatch(), input(), MATCH_KEYS, matchError(), matchGuard(), test, pathOf() (+15 more)

### Community 29 - "serve.mjs"
Cohesion: 0.14
Nodes (27): sidSafe(), archivedLog(), logs(), logDate(), extractFactSource(), factSources(), fieldProblems(), indexItems() (+19 more)

### Community 30 - "guard-check.mjs"
Cohesion: 0.14
Nodes (26): finish(), analyseSession(), k(), M(), main(), readMeta(), render(), resolve() (+18 more)

### Community 31 - "guard-check.mjs"
Cohesion: 0.16
Nodes (27): archiveOne(), archiveProof(), arr(), combineByTarget(), exists(), fsyncDir(), hold(), holdEntries() (+19 more)

### Community 32 - "ledger.mjs"
Cohesion: 0.15
Nodes (21): run(), cacheRoot(), ensureCache(), stubId(), eligible(), indexStubs(), LOCK_STALE_MS, lockDir() (+13 more)

### Community 33 - "map.test.mjs"
Cohesion: 0.13
Nodes (22): CHECK_FILE, CLIS, declVersion(), EFFECTS, EVENTS, GUARD_BODY_MAX, GUARD_FILE, GUARD_ID_MAX (+14 more)

### Community 34 - "feature/log-sweep.mjs"
Cohesion: 0.16
Nodes (27): bankItemOf(), itemOfRel(), ruleItems(), fitSection(), renderFiles(), renderItems(), catPaths(), END_EVENTS (+19 more)

### Community 35 - "commit.mjs"
Cohesion: 0.20
Nodes (26): bdir(), claimedBy(), claimedItem(), closedTargets(), deriveLane(), doneChecker(), doneNames(), intentOf() (+18 more)

### Community 36 - "guard-show.mjs"
Cohesion: 0.13
Nodes (20): curateDir(), applyLists(), entryKind(), KIND_OF_DIR, RUN_RE, runFilesOrFlat(), readRunEnds(), endRows() (+12 more)

### Community 37 - "Skill Usage Tracking"
Cohesion: 0.17
Nodes (24): FILE_LINES_MAX, fileLines(), fileScore(), fileSessions(), realish(), repoRel(), repoRelAny(), whyOf() (+16 more)

### Community 38 - "feature/context-check.mjs"
Cohesion: 0.14
Nodes (24): newRunId(), STATES, writeUnits(), liveTranscripts(), classifyUnits(), intFlag(), packBatches(), parseOptions() (+16 more)

### Community 39 - "Memory Bank ADRs"
Cohesion: 0.13
Nodes (21): run(), BG_LOG_FILE, BG_OFF_FILE, BG_SKIP_FILE, RUNS_LOG_FILE, infraBreaker(), readyRuns(), args2() (+13 more)

### Community 40 - "mkbank"
Cohesion: 0.16
Nodes (20): appendSignal(), clip(), DETAIL_MAX, pruneSignals(), readSignals(), shape(), SIGNAL_EFFECTS, SIGNAL_KINDS (+12 more)

### Community 41 - "feature/log-stub.mjs"
Cohesion: 0.13
Nodes (18): COMMON, HERE, ROOT, FOREVER, GROUPING, loadKinds(), missingFields(), pick() (+10 more)

### Community 42 - "sections.mjs"
Cohesion: 0.15
Nodes (18): stuckError(), cleanJson(), valueEnd(), AGENT_DIR, agentsJson(), BARE_NOTE, parseResult(), resultEntry() (+10 more)

### Community 43 - "Item Sync State"
Cohesion: 0.08
Nodes (4): openSrv(), put, stateOf(), unpackState()

### Community 44 - "guard-signal.mjs"
Cohesion: 0.16
Nodes (16): appendFinding(), CLASSES, ROLE_STEP, LABELS, STATUSES, validateBatch(), curatableLines(), rj() (+8 more)

### Community 45 - "audit-session-cost.mjs"
Cohesion: 0.21
Nodes (22): sourceFiles(), appendRunEnd(), costText(), ERROR_MAX, FAIL_CLASSES, failClass(), FAILED_COOLDOWN_MS, noticeRun() (+14 more)

### Community 46 - "parse"
Cohesion: 0.19
Nodes (17): rulesOf(), byPath(), curateInputs(), lines(), load(), mdsDeep(), realOrSelf(), BANK (+9 more)

### Community 47 - "parse"
Cohesion: 0.14
Nodes (18): run(), claudeConfigDir(), DRY, EXCLUDED_PLUGIN_STATE, findAgyPstackSource(), getRealBank(), GRAPHIFY_PLATFORMS, isPstackOcPlugin() (+10 more)

### Community 48 - "archive.mjs"
Cohesion: 0.17
Nodes (17): BY_LAYER, CURATE_RUN_V1, CURATE_RUN_V2, GUARD_V1, KIND_TABLE, missingPaths(), sampleRow(), bare() (+9 more)

### Community 49 - "feature/sync.mjs"
Cohesion: 0.18
Nodes (22): rulesDir(), bankSkeleton(), claudeLinks(), colorStatus(), configAndCliLinks(), dependencyStep(), gitHooksStep(), graphifyStep() (+14 more)

### Community 50 - "fs.mjs"
Cohesion: 0.19
Nodes (20): extractSignals(), FILES_CAP, ITEM_USES, ITEMS_CAP, lineBytes(), READ_MAX, STUB_MARK, STUB_PREFIX (+12 more)

### Community 51 - "Bank (memory data repo)"
Cohesion: 0.19
Nodes (15): httpPing(), startWindowMs(), ALIAS, ALIASES, preflight(), preflightWorstMs(), routed(), env (+7 more)

### Community 52 - "entity/guard.mjs"
Cohesion: 0.12
Nodes (15): envOf(), fakeGh(), MERGED, setup(), sync(), syncRaw(), cliEnv(), bareSync() (+7 more)

### Community 53 - "Memory: adapters"
Cohesion: 0.11
Nodes (10): curateFx(), fakeGhLog(), put, wtAdd(), NOW, NOW, guardMd(), putGuard() (+2 more)

### Community 54 - "Repo Grep Overview"
Cohesion: 0.18
Nodes (17): claudeSessions(), applies(), claudeRecords(), cmdParse(), cmdText(), idOf(), isNoise(), jsonl() (+9 more)

### Community 55 - "Bank Guard Checks"
Cohesion: 0.19
Nodes (15): byVersion(), eventsOf(), findGuard(), mine(), tally(), bank(), NOW, SAMPLE (+7 more)

### Community 56 - "Module Catalog Spec"
Cohesion: 0.19
Nodes (18): claudeRows(), claudeSessionRows(), opencodeRows(), projectOf(), projects, readMeta(), sessionCostRows(), skipTmp() (+10 more)

### Community 57 - "Project index"
Cohesion: 0.13
Nodes (20): ADR 0032: One memory bank, shared by all projects and CLIs, curated manually, ADR 0033: Curate keeps a trace of every candidate and reads mechanical session signals, ADR 0034: Backlog of plain files in the bank replaces state.md and branch states, ADR 0035: Stub signals carry tool error text; session log uses a fixed template, ADR 0036: Ollama as an optional external tool for note embeddings, ADR 0037: Layer membership defined by intrinsic properties, priced by load cost, ADR 0038: pi coding agent support via a user-level bank extension, ADR 0039: Work layer: links mean ownership, item state is derived (+12 more)

### Community 58 - "Curate Run Findings"
Cohesion: 0.12
Nodes (14): BG_FORMS, run(), config/defaults.json (curate timeouts and windows), curate/decisions.jsonl (decline ledger), ADR 0033: curate trace and signals, ADR 0043: curate pipeline shape, docs/goals.md, docs/map.md (/curate map) (+6 more)

### Community 59 - "Guard Dispatch"
Cohesion: 0.14
Nodes (18): collect(), freshRows(), id(), args(), call(), claudeRoot(), full(), measured() (+10 more)

### Community 60 - "Coding Standards"
Cohesion: 0.15
Nodes (16): BAND, buildSpec(), catalog(), cut(), drift(), LAYERS, REPO, role() (+8 more)

### Community 61 - "pure.test.mjs"
Cohesion: 0.18
Nodes (15): run(), prs(), ARG, GIT, gitGuard(), verb(), defaultBranch(), ghJson() (+7 more)

### Community 62 - "knowledge-notes-unread-90d.mjs"
Cohesion: 0.21
Nodes (17): CLOSED_TOLERANCE, CURATE_AT, liveHold(), logLines(), logState(), recentLines(), settledLogDates(), stubState() (+9 more)

### Community 63 - "guard-dispatch.test.mjs"
Cohesion: 0.21
Nodes (17): overviewPath(), countKeywords(), expandHome(), extractKeywords(), gitLogHits(), gitRoot(), grepMs(), makeTop() (+9 more)

### Community 64 - "testkit.mjs"
Cohesion: 0.19
Nodes (16): CLI_SET, CLIS, escRe(), isSepRow(), modelNames(), parseModels(), parseTable(), PSTACK_MODELS_REL (+8 more)

### Community 65 - "curate-accept-share.mjs"
Cohesion: 0.19
Nodes (14): CHECK_DECL(), checkGuard(), DECL(), guard(), guardRaw(), inHome(), pluginFix(), put (+6 more)

### Community 66 - "guard-reply.mjs"
Cohesion: 0.25
Nodes (17): answer(), CHECK(), dispatch(), dlog(), fail(), fireOf(), flow(), isObj() (+9 more)

### Community 67 - "guard-dispatch.mjs"
Cohesion: 0.11
Nodes (17): agent-skills/user-invoked/curate/SKILL.md, Abstention questions (3), Budget tuning, Cross-project leakage questions (2), Curate question (1), KNOWLEDGE recall questions (7), Memory: eval, Memory trigger questions (8) (+9 more)

### Community 68 - "Luna Bank Framework Map"
Cohesion: 0.14
Nodes (17): bank.mjs CLI dispatcher, entity/guard.mjs guard reader and dispatcher, curate/index.mjs dispatcher, registry.mjs command registry, Memory bank spec, hooks.json hook declarations, Backlog work layer, Bank UI flow (+9 more)

### Community 69 - "gate.test.mjs"
Cohesion: 0.22
Nodes (17): roleSaveFiles(), drive(), driveRun(), goneWithin(), line(), needWork(), prepFailure(), printWhy() (+9 more)

### Community 70 - "Audit framework spec"
Cohesion: 0.13
Nodes (13): addGuard(), AFTER, BLOCK, ev(), go(), kinds(), NOW, PROMPT (+5 more)

### Community 71 - "Steps"
Cohesion: 0.13
Nodes (14): deadRun(), filesModifiedFor(), put, bash(), call(), fakeBin, OTHER, PAST (+6 more)

### Community 72 - "run-state.mjs"
Cohesion: 0.14
Nodes (10): FILE, flat(), KEYS, MODULE, read(), GH, git(), gitRepoState() (+2 more)

### Community 73 - "audit-history.mjs"
Cohesion: 0.11
Nodes (18): 10. Check, 11. UI, 2. Context switch, 6. Stub and sweep, 7. Recent, 8. Search, 9. Sync, Bank layout (+10 more)

### Community 74 - "guard-dispatch.test.mjs"
Cohesion: 0.24
Nodes (17): readPstackVersion(), versionProblems(), agyPstackVersion(), checkScriptOf(), claudePstackEntry(), claudePstackMarketplace(), findCheckPlaybooks(), hasCheckPlaybooks() (+9 more)

### Community 75 - "measure-run.mjs"
Cohesion: 0.12
Nodes (12): NOW, POST, ROWS, V1, guardFiresPerSession(), hasPreRemovalPiWeek(), CLEARED, compute() (+4 more)

### Community 76 - "cache.mjs"
Cohesion: 0.12
Nodes (17): 2. Dispatcher entry, 3. Target and decide, 4. Reply, 5. Record signals, 6. Read: list, show, absence, Code versus intent, Interfaces, Invariants (+9 more)

### Community 77 - "feature/skill-use.mjs"
Cohesion: 0.24
Nodes (12): appendRows(), endsWithNewline(), historyPath(), LEGACY_AUDIT_REL, migrateAudit(), readHistory(), stripCommon(), GUARD (+4 more)

### Community 78 - "preflight.mjs"
Cohesion: 0.12
Nodes (11): perPlatformSessions(), GAPS, NOW, POST, ROWS, tok, GAPS, NOW (+3 more)

### Community 79 - "Audit framework spec"
Cohesion: 0.17
Nodes (14): fakeBin, fixtureBank(), GOLDEN, normalized(), put(), fakeBin, iso(), measureBank() (+6 more)

### Community 80 - "Ollama Embeddings Decision"
Cohesion: 0.19
Nodes (10): isoWeek(), collect(), rowOf(), opencodeDbPath(), applies(), opencodeRecords(), read(), SESSION_TABLES (+2 more)

### Community 81 - "skill-use.test.mjs"
Cohesion: 0.19
Nodes (11): CELLS, MOMENT_OF, composeReply(), DEFAULT, eventOf(), keep(), line(), NONE (+3 more)

### Community 82 - "Session log format"
Cohesion: 0.25
Nodes (13): commandText(), matchCommand(), matchCommandProblem(), runsCommand(), collect(), loadedSkills(), projectOf(), projects (+5 more)

### Community 83 - "capture-measure.mjs"
Cohesion: 0.13
Nodes (14): Audit framework spec, Automation, Charter proposals: ground truth and out of scope, Cost, Owner decisions, Piece 1: the standard, Piece 2: the audit set, Piece 3: the recorders (+6 more)

### Community 84 - "guard-list.mjs"
Cohesion: 0.27
Nodes (12): burn(), dbBurn(), decodeGeneration(), DEFAULT_DIR, genBlob(), main(), render(), tagged() (+4 more)

### Community 85 - "inputs.mjs"
Cohesion: 0.21
Nodes (8): run(), HISTORY_REL, line(), newest(), report(), reportMain(), measure(), rows()

### Community 86 - "Curate Pipeline Design"
Cohesion: 0.26
Nodes (12): run(), DRY, pointsTo(), removeClaudeLinks(), removeEmptyConfigDir(), removeLink(), removeOpencodeLinks(), removePlugin() (+4 more)

### Community 87 - "bank-use.test.mjs"
Cohesion: 0.21
Nodes (8): entry, listed, rawArgs, run(), agentIsolation(), ALIASES, COMMANDS, config/defaults.json

### Community 88 - "protocol.md"
Cohesion: 0.22
Nodes (10): run(), run(), closeLogFile(), backlogLine(), logStub(), stubRun(), isDir(), branch() (+2 more)

### Community 89 - "capture-measure.mjs"
Cohesion: 0.28
Nodes (11): bashSearch(), claudeScan(), claudeSession(), isZeroHit(), opencodeScan(), projectOf(), projects, resultText() (+3 more)

### Community 90 - "bank-use.test.mjs"
Cohesion: 0.15
Nodes (5): CLEAN, ROWS, CLEAN, ROWS, perRunFindings()

### Community 91 - "Bank (memory data repo)"
Cohesion: 0.18
Nodes (9): 0035: Stub signals carry tool error text; session log uses a fixed template, Consequences, Context, Decision, Rejected options, 0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs, Context, Decisions (+1 more)

### Community 92 - "measures.mjs"
Cohesion: 0.26
Nodes (11): Backlog item format, Backlog item, Bank, Guards, Knowledge, Log, Memory bank protocol, Rules (+3 more)

### Community 93 - "feature/git-guard.mjs"
Cohesion: 0.18
Nodes (10): BANK_CLI, EVENTS, fail(), file, o, once(), parseArgs(), ROOT (+2 more)

### Community 94 - "registry.mjs"
Cohesion: 0.36
Nodes (9): run(), cwdSpelling(), recent(), recentFile(), recentMain(), cap(), project(), repoRoot() (+1 more)

### Community 95 - "Code index: how this code space is indexed and asked"
Cohesion: 0.17
Nodes (10): 0034: Backlog of plain files in the bank replaces state.md and branch states, Consequences, Context, Decision, Rejected options, 0039: Work layer: links mean ownership, item state is derived, Consequences, Context (+2 more)

### Community 96 - "Dispatch Timeout Guards"
Cohesion: 0.42
Nodes (8): DEPENDENCY_SKILLS, fetchSkill(), validateSkillContent(), download(), entry(), inspectExisting(), installDependencySkills(), writeSkill()

### Community 97 - "isoWeek"
Cohesion: 0.18
Nodes (5): bank, cache, fakeGroup(), g, mkRun()

### Community 98 - "guard-limits.mjs"
Cohesion: 0.20
Nodes (11): checkCmdThin(), checkHot(), checkImports(), checkRoot(), designFiles(), findCycle(), importViolations(), isCmdInfra() (+3 more)

### Community 99 - "cfg"
Cohesion: 0.18
Nodes (11): Code versus intent, Interfaces, Invariants, Memory: adapters, Open, Parity, Purpose, Reference (+3 more)

### Community 100 - "GitHub PR Utilities"
Cohesion: 0.20
Nodes (9): Asking, Code index: how this code space is indexed and asked, Invariants, Layers, Maintenance, Open, Purpose, Reference (+1 more)

### Community 101 - "Session Guard Blocking"
Cohesion: 0.20
Nodes (10): 10. Session end, 2. Session start: main inject, 3. Session start: background jobs, 4. Subagent start, 5. Prompt submit, 6. Before tool, 7. After tool, 8. Turn end: context check (+2 more)

### Community 102 - "guard-inject-fires-per-session.mjs"
Cohesion: 0.39
Nodes (8): readGuards(), cmp(), HEADER, listLines(), main(), rowOf(), rowsOf(), NO_BANK

### Community 103 - "0032-memory-bank.md"
Cohesion: 0.42
Nodes (6): claim(), DISPATCH_TIMEOUT_MS(), marker(), safe(), unclaimed(), withDeadline()

### Community 104 - "Memory: curator"
Cohesion: 0.25
Nodes (4): NOW, POST, ROWS, V1

### Community 105 - "Code index: how this code space is indexed and asked"
Cohesion: 0.25
Nodes (8): Code versus intent, Interfaces, Invariants, Memory: curator, Open, Purpose, Reference, Undecided

### Community 106 - "Config Loading"
Cohesion: 0.25
Nodes (7): Design review, Diagnosis, Eval, How the activities connect, Practices spec: eval, diagnosis, design review, Purpose, Rejected

### Community 107 - "checkParity"
Cohesion: 0.48
Nodes (5): run(), collect(), contextCheck(), TURN_EVENTS, turnNudge()

### Community 108 - "post-checkout"
Cohesion: 0.52
Nodes (5): canQuoteDesc(), FM_RE, isQuotedDescLine(), parse(), quoteDesc()

### Community 109 - "Adapter Command Parity"
Cohesion: 0.29
Nodes (7): Bank (memory data repo), guards layer, knowledge layer, Project, rules layer, Scope, skills layer

### Community 111 - "0041: Guards: definition, two effects, one declaration for every CLI, authored by hand"
Cohesion: 0.53
Nodes (5): guardRun(), parseRun(), readHookJson(), run(), SUBS

### Community 112 - "post-merge"
Cohesion: 0.47
Nodes (6): checkBoundary(), checkTools(), graphFrom(), graphOf(), importSpecs(), resolveSpec()

### Community 113 - "graphify-fresh.mjs"
Cohesion: 0.33
Nodes (6): 0032: One memory bank, shared by all projects and CLIs, curated manually, Amendment (2026-11-08): background curate, Consequences, Context, Decision, Rejected options

### Community 114 - "closeLogFile"
Cohesion: 0.33
Nodes (5): 0036: Ollama as an optional external tool for note embeddings, Alternatives considered, Consequences, Context, Decision

### Community 115 - "pstackSheetsStep"
Cohesion: 0.33
Nodes (5): 0037: Layer membership defined by intrinsic properties, priced by load cost, Consequences, Context, Decision, Rejected options

### Community 116 - "walkFiles"
Cohesion: 0.33
Nodes (5): 0038: pi coding agent support via a user-level bank extension, Alternatives considered, Consequences, Context, Decision

### Community 117 - "0033: Curate keeps a trace of every candidate and reads mechanical session signals"
Cohesion: 0.33
Nodes (5): 0040: Rule/skill boundary as retrieval reachability, Consequences, Context, Decision, Rejected options

### Community 118 - "0035: Stub signals carry tool error text; session log uses a fixed template"
Cohesion: 0.33
Nodes (5): 0041: Guards: definition, two effects, one declaration for every CLI, authored by hand, Consequences, Context, Decisions, Superseded

### Community 120 - "bank-memory"
Cohesion: 0.40
Nodes (5): Body, Description, File boundaries, Name, Rule and skill body

### Community 121 - "Memory: eval"
Cohesion: 0.40
Nodes (5): 0033: Curate keeps a trace of every candidate and reads mechanical session signals, Consequences, Context, Decision, Rejected options

### Community 122 - "0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand"
Cohesion: 0.40
Nodes (4): 0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand, Context, Decisions, Status

### Community 123 - "bank-memory"
Cohesion: 0.40
Nodes (5): bank-memory, Component: adapters, Component: backlog (work layer), Component: bank, Component: guards

### Community 124 - "walkFiles"
Cohesion: 0.67
Nodes (4): boundaryFiles(), src(), toolFiles(), walkFiles()

### Community 125 - "0032-memory-bank.md"
Cohesion: 0.67
Nodes (3): Log stub, Uncurated log or stub, work layer (task and session state)

## Ambiguous Edges - Review These
- `Declined lesson draft archives its source (A1, by design)` → `KNOWLEDGE recall questions (7)`  [AMBIGUOUS]
  docs/spec/memory/eval.md · relation: conceptually_related_to

## Knowledge Gaps
- **42 isolated node(s):** `ADR-0038`, `../../bin/y.mjs`, `ADR-0034`, `ADR-0033`, `../registry.mjs` (+37 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 803 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **3 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Memory: bank spec` connect `parse` to `session-audit.mjs`, `bank.test.mjs`, `feature/log-sweep.mjs`, `Memory Bank ADRs`, `audit-history.mjs`, `Findings Data Schema`, `measure-kit.mjs`, `parse`, `verify.mjs`, `fs.mjs`, `bank-use.test.mjs`, `bank-memory`, `Curate Run Findings`, `measures.mjs`, `serve.mjs`, `registry.mjs`?**
  _High betweenness centrality (0.065) - this node is a cross-community bridge._
- **What connects `ADR-0038`, `../../bin/y.mjs`, `ADR-0034` to the rest of the system?**
  _42 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `feature/setup.mjs` be split into smaller, more focused modules?**
  _Cohesion score 0.05213089802130898 - nodes in this community are weakly interconnected._
- **Why does `cfg()` connect `Bank (memory data repo)` to `session-audit.mjs`, `bank.test.mjs`, `skill.mjs`, `audit-history.mjs`, `measure-kit.mjs`, `Bank Git Sync`, `apply.mjs`, `Ledger Lock Testing`, `feature/backlog.mjs`, `entity/guard.mjs`, `curate/bg.mjs`, `serve.mjs`, `ledger.mjs`, `feature/context-check.mjs`, `Memory Bank ADRs`, `mkbank`, `sections.mjs`, `parse`, `parse`, `feature/sync.mjs`, `Repo Grep Overview`, `pure.test.mjs`, `knowledge-notes-unread-90d.mjs`, `guard-dispatch.test.mjs`, `gate.test.mjs`, `run-state.mjs`, `Ollama Embeddings Decision`, `Session log format`, `registry.mjs`, `Dispatch Timeout Guards`, `0032-memory-bank.md`, `checkParity`?**
  _High betweenness centrality (0.026) - this node is a cross-community bridge._
- **Should `session-analysis.mjs` be split into smaller, more focused modules?**
  _Cohesion score 0.09615384615384616 - nodes in this community are weakly interconnected._
- **Why does `runFiles()` connect `feature/check.mjs` to `session-analysis.mjs`, `runFiles`, `check.test.mjs`, `commit.mjs`, `feature/check.mjs`, `Bank Git Sync`, `tmp`, `feature/backlog.mjs`, `guard-check.mjs`, `guard-show.mjs`, `feature/context-check.mjs`, `sections.mjs`, `guard-signal.mjs`, `audit-session-cost.mjs`, `parse`, `guard-dispatch.test.mjs`, `gate.test.mjs`, `capture-measure.mjs`, `isoWeek`?**
  _High betweenness centrality (0.025) - this node is a cross-community bridge._

### Low-confidence Hints
_AMBIGUOUS edges — the extractor was unsure. Verify before acting on these._

- **What is the exact relationship between `Declined lesson draft archives its source (A1, by design)` and `KNOWLEDGE recall questions (7)`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._