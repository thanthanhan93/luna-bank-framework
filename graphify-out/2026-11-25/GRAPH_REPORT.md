# Graph Report - luna-bank-framework  (2026-11-25)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 3013 nodes · 9657 edges · 133 communities (127 shown, 6 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 324 edges (avg confidence: 0.91)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `44480048`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- feature/setup.mjs
- session-analysis.mjs
- session-audit.mjs
- bank.test.mjs
- feature/check.mjs
- ref_node_path
- session-audit.mjs
- feature/search.mjs
- audit-history.mjs
- today
- check.test.mjs
- feature/search.mjs
- Findings Data Schema
- commit.mjs
- feature/check.mjs
- measure-kit.mjs
- feature/context.mjs
- serve.mjs
- verify.mjs
- Work: `work/<project>/`
- log-list.mjs
- prep.mjs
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
- driver.mjs
- map.test.mjs
- feature/log-sweep.mjs
- commit.mjs
- ledger.mjs
- Skill Usage Tracking
- feature/context-check.mjs
- Memory Bank ADRs
- role-map.mjs
- feature/log-stub.mjs
- sections.mjs
- Item Sync State
- cfg
- setup-helpers.mjs
- parse
- Cost
- curate/bg.mjs
- feature/sync.mjs
- fs.mjs
- Bank (memory data repo)
- entity/guard.mjs
- Memory: adapters
- Repo Grep Overview
- Bank Guard Checks
- Module Catalog Spec
- feature/uninstall.mjs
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
- backlog-sync.test.mjs
- Steps
- run-state.mjs
- audit-history.mjs
- commit.mjs
- measure-run.mjs
- cache.mjs
- feature/skill-use.mjs
- test-select.mjs
- Audit framework spec
- Ollama Embeddings Decision
- skill-use.test.mjs
- Audit framework spec
- capture-measure.mjs
- bank-use.test.mjs
- inputs.mjs
- Curate Pipeline Design
- bank-use.test.mjs
- protocol.md
- capture-measure.mjs
- bank-use.test.mjs
- Bank (memory data repo)
- measures.mjs
- dependency-install.mjs
- audit-bank-scan.mjs
- Code index: how this code space is indexed and asked
- Dispatch Timeout Guards
- isoWeek
- guard-limits.mjs
- cfg
- GitHub PR Utilities
- guard-block-fires-per-session.mjs
- guard-inject-fires-per-session.mjs
- parse
- 0032-memory-bank.md
- Quality
- Config Loading
- checkParity
- report.mjs
- Adapter Command Parity
- cmd/guard.mjs
- walkFiles
- graphFrom
- 0032: One memory bank, shared by all projects and CLIs, curated manually
- pstackSheetsStep
- walkFiles
- 0033: Curate keeps a trace of every candidate and reads mechanical session signals
- 0035: Stub signals carry tool error text; session log uses a fixed template
- 0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand
- Memory: eval
- 0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand
- 0035: Stub signals carry tool error text; session log uses a fixed template
- 0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand
- 0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand
- bank-memory
- Memory: eval
- cmd/agent-isolation.mjs
- fakeGroup
- color.mjs
- work layer (task and session state)

## God Nodes (most connected - your core abstractions)
1. `tmp()` - 157 edges
2. `runFiles()` - 107 edges
3. `cfg()` - 95 edges
4. `readJson()` - 66 edges
5. `today()` - 62 edges
6. `checkData()` - 56 edges
7. `parse()` - 49 edges
8. `g()` - 49 edges
9. `BANK` - 46 edges
10. `project()` - 44 edges

## Surprising Connections (you probably didn't know these)
- `bank-memory / Lean context` --references--> `checkData()`  [INFERRED]
  docs/spec/audit/instruments.md → bin/feature/check.mjs
- `Undecided` --references--> `indexOutput()`  [INFERRED]
  docs/spec/memory/README.md → bin/feature/context.mjs
- `2. Session start: main inject` --references--> `contextMain()`  [INFERRED]
  docs/spec/memory/adapters.md → bin/feature/context.mjs
- `4. Subagent start` --references--> `subagentMain()`  [INFERRED]
  docs/spec/memory/adapters.md → bin/feature/context.mjs
- `Decisions` --references--> `pairUnits()`  [INFERRED]
  docs/adr/0043-curate-pipeline-shape.md → bin/feature/curate/sections.mjs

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

## Communities (133 total, 6 thin omitted)

### Community 0 - "feature/setup.mjs"
Cohesion: 0.05
Nodes (22): baseEnv, fakeBin, fresh(), fxCache, here, home, child(), MOD (+14 more)

### Community 1 - "session-analysis.mjs"
Cohesion: 0.07
Nodes (76): adapterCfg(), adapterMs(), bank(), canonInput(), canonTool(), CONFIG_PATH, detach(), dispatched() (+68 more)

### Community 2 - "session-audit.mjs"
Cohesion: 0.07
Nodes (43): whyBank(), datesIn(), heldIn(), settledIn(), inBank(), fakeGh(), put, SHARED_BANK (+35 more)

### Community 3 - "bank.test.mjs"
Cohesion: 0.09
Nodes (48): DOCS_DIR, LAYERS, WORK_DIR, archivedLog(), logs(), logDate(), extractFactSource(), factSources() (+40 more)

### Community 4 - "feature/check.mjs"
Cohesion: 0.11
Nodes (41): readFindings(), movePre(), rj(), staged(), units(), stagedNotes(), wDrafts(), yes0() (+33 more)

### Community 5 - "ref_node_path"
Cohesion: 0.05
Nodes (31): { t, repo, bank, put, withReal, withCustom, spawnReal }, blockBank(), brokenCtx(), brokenFw(), guardRun(), PRE, REPO_ROOT, staleBank() (+23 more)

### Community 6 - "session-audit.mjs"
Cohesion: 0.07
Nodes (51): add(), attributeGrowth(), auditSubagents(), bashKey(), collect(), collectForks(), countTurns(), ctxOf() (+43 more)

### Community 7 - "feature/search.mjs"
Cohesion: 0.09
Nodes (47): run(), dbPath(), stripInvalidFacts(), blobVec(), budgeted(), budgetError(), checked(), chunkNote() (+39 more)

### Community 8 - "audit-history.mjs"
Cohesion: 0.11
Nodes (46): RELOAD, run(), ARCHIVE_SKILLS_DIR, CLAUDE_SKILLS_REL, descLines(), firstDescLine(), FRAMEWORK_COMMANDS_DIR, FRAMEWORK_SKILLS_DIR (+38 more)

### Community 9 - "today"
Cohesion: 0.08
Nodes (47): appendComment(), backlogOf(), bdirRel(), byTaken(), clipBytes(), commentMs(), commentsOf(), DISPATCHER_LANES (+39 more)

### Community 10 - "check.test.mjs"
Cohesion: 0.08
Nodes (39): CELLS, CHECK_FILE, declVersion(), EFFECTS, EVENTS, GUARD_BODY_MAX, GUARD_FILE, GUARD_ID_MAX (+31 more)

### Community 11 - "feature/search.mjs"
Cohesion: 0.09
Nodes (48): run(), guardFoldersWithoutDecl(), folderProblems(), guardProblems(), layerDirs(), isOverview(), readSkillOverrides(), BANK_REF (+40 more)

### Community 12 - "Findings Data Schema"
Cohesion: 0.12
Nodes (45): LAYER, apFile(), appliedRow(), apply(), applyChosen(), applyVetoes(), bankSha(), buildPlan() (+37 more)

### Community 13 - "commit.mjs"
Cohesion: 0.06
Nodes (44): 0042: Orchestrate: one item per run, tiered planning, auto as a mode, Auto is an arg of orchestrate, not a second skill, Auto mode runs an idea phase and picks options by two thinkers, Auto mode overrides ask-and-wait text with one injected block, Brief carries decisions verbatim and points to sources by line range, Claims are quoted from real output, Context, Decisions (+36 more)

### Community 14 - "feature/check.mjs"
Cohesion: 0.07
Nodes (42): bank check, BANK_FRAMEWORK environment variable, bank guard list|show, BANK_TOOL_CAP_TABLE environment variable, CELLS and UNROUTED tables, check.mjs(event, ctx) check function, check.mjs(event, ctx), CLI limits (+34 more)

### Community 15 - "measure-kit.mjs"
Cohesion: 0.14
Nodes (37): run(), causeWarning(), claimKey(), claimPath(), closeItem(), formatComment(), ID_MAX, itemPath() (+29 more)

### Community 16 - "feature/context.mjs"
Cohesion: 0.10
Nodes (34): run(), worktreeLines(), readSyncFail(), file(), groupNames(), isOff(), offSet(), setOff() (+26 more)

### Community 17 - "serve.mjs"
Cohesion: 0.13
Nodes (35): run(), backlogItemOf(), doneItems(), itemRel(), bankFile(), KINDS, isProjectName(), SKILLS_DIR (+27 more)

### Community 18 - "verify.mjs"
Cohesion: 0.09
Nodes (27): environment(), names, setup(), CHECK_DECL(), checkDataIn(), checkGuard(), checkIn(), DECL() (+19 more)

### Community 19 - "Work: `work/<project>/`"
Cohesion: 0.13
Nodes (31): appendFinding(), CLASSES, countFindings(), stepFolders(), SKIP_REASONS, newRunId(), readUnits(), ROLE_STEP (+23 more)

### Community 20 - "log-list.mjs"
Cohesion: 0.06
Nodes (12): NOW, NOW, clearDir(), SERVE_HTML, SERVE_SCRIPT, stateOf(), unpackState(), useBank() (+4 more)

### Community 21 - "prep.mjs"
Cohesion: 0.11
Nodes (34): curateDir(), liveHold(), logState(), settledLogDates(), stubState(), runStamp(), isStub(), stubTranscript() (+26 more)

### Community 22 - "ref_node_url"
Cohesion: 0.07
Nodes (22): fileStub(), gb(), linked(), mkbank(), pstub(), put, addWt(), excludeFile() (+14 more)

### Community 23 - "tmp"
Cohesion: 0.05
Nodes (38): Backlog item, Bank, Bank docs, Bank glossary, Explaining fact, Fact, Guard, Guards: `guards/<scope>/` (+30 more)

### Community 24 - "Ledger Lock Testing"
Cohesion: 0.10
Nodes (18): section(), NOW, NOW, compute(), ROWS, guardFiresPerSession(), hasPreRemovalPiMonth(), hasPreRemovalPiWeek() (+10 more)

### Community 25 - "driver.mjs"
Cohesion: 0.12
Nodes (33): runFiles(), runFilesOrFlat(), mkrun(), apNoSha(), applyJson(), wStaged(), wStaged(), batchText() (+25 more)

### Community 26 - "feature/backlog.mjs"
Cohesion: 0.12
Nodes (23): withLedgerLock(), RUN_STALE_MS, CLI_TIMEOUT_MS, failedRun(), rmLock(), world(), isPidDead(), LOCK_NAME (+15 more)

### Community 27 - "entity/guard.mjs"
Cohesion: 0.15
Nodes (33): run(), rulesDir(), agyHooksStep(), agySkillsStep(), bankSkeleton(), claudeLinks(), colorStatus(), configAndCliLinks() (+25 more)

### Community 28 - "curate/bg.mjs"
Cohesion: 0.10
Nodes (25): run(), clearSyncFail(), syncFailPath(), writeSyncFail(), firstLine(), GIT_ENV, pushBank(), runGit() (+17 more)

### Community 29 - "serve.mjs"
Cohesion: 0.14
Nodes (30): FILE_LINES_MAX, fileSessions(), realish(), repoRel(), repoRelAny(), whyOf(), closedMs(), cwdOf() (+22 more)

### Community 30 - "guard-check.mjs"
Cohesion: 0.11
Nodes (24): stuckError(), ALIAS, ALIASES, preflight(), routed(), env, cleanJson(), valueEnd() (+16 more)

### Community 31 - "guard-check.mjs"
Cohesion: 0.14
Nodes (27): appendRows(), endsWithNewline(), HISTORY_REL, historyPath(), lastSnapshotAt(), LEGACY_AUDIT_REL, migrateAudit(), readHistory() (+19 more)

### Community 32 - "driver.mjs"
Cohesion: 0.13
Nodes (31): dirs(), projectList(), BANK_JS, BG_PARALLEL, check(), extractStep(), failNoRun(), firstBad() (+23 more)

### Community 33 - "map.test.mjs"
Cohesion: 0.15
Nodes (30): run(), bankItemOf(), itemOfRel(), ruleItems(), backlogLine(), catPaths(), END_EVENTS, esc() (+22 more)

### Community 34 - "feature/log-sweep.mjs"
Cohesion: 0.06
Nodes (20): ADAPTER_CLIS, ADAPTERS, ALLOWED, ENTRY, FAIL_MODE, hooksPath, hookTokens(), HOT_LAYERS (+12 more)

### Community 35 - "commit.mjs"
Cohesion: 0.12
Nodes (22): FIXTURE_NAME_RE, hasMatch(), input(), matchError(), matchGuard(), test, pathOf(), texts() (+14 more)

### Community 36 - "ledger.mjs"
Cohesion: 0.12
Nodes (21): clip80(), decisionKey(), DRAFT_SKIPS, isDraftLayer(), LEDGER_REL, MERGE_FIELDS, mergeDecisions(), norm() (+13 more)

### Community 37 - "Skill Usage Tracking"
Cohesion: 0.15
Nodes (29): logOf(), archiveOne(), archiveProof(), archiveSourceFiles(), arr(), combineByTarget(), exists(), fsyncDir() (+21 more)

### Community 38 - "feature/context-check.mjs"
Cohesion: 0.11
Nodes (19): COLLECTORS, COMMON, HERE, ROOT, FOREVER, GROUPING, loadKinds(), missingFields() (+11 more)

### Community 39 - "Memory Bank ADRs"
Cohesion: 0.15
Nodes (27): claudeRows(), claudeSessionRows(), opencodeRows(), projectOf(), projects, readMeta(), sessionCostRows(), skipTmp() (+19 more)

### Community 40 - "role-map.mjs"
Cohesion: 0.18
Nodes (25): run(), cacheRoot(), ensureCache(), HANDLE_RE, isOrcaLaunch(), isValidHandle(), isWorkerRole(), isWorkerSession() (+17 more)

### Community 41 - "feature/log-stub.mjs"
Cohesion: 0.13
Nodes (24): appendSignal(), clip(), DETAIL_MAX, pruneSignals(), readSignals(), shape(), sidSafe(), SIGNAL_EFFECTS (+16 more)

### Community 42 - "sections.mjs"
Cohesion: 0.19
Nodes (25): sourceFiles(), appendRunEnd(), costText(), ERROR_MAX, FAIL_CLASSES, failClass(), FAILED_COOLDOWN_MS, infraBreaker() (+17 more)

### Community 43 - "Item Sync State"
Cohesion: 0.15
Nodes (26): extractSignals(), FILES_CAP, fitSection(), ITEM_USES, ITEMS_CAP, lineBytes(), READ_MAX, renderFiles() (+18 more)

### Community 44 - "cfg"
Cohesion: 0.14
Nodes (25): roleSaveFiles(), httpPing(), drive(), driveRun(), goneWithin(), line(), needWork(), prepFailure() (+17 more)

### Community 45 - "setup-helpers.mjs"
Cohesion: 0.21
Nodes (21): agyBin(), claudeBin(), claudeEnv(), cleanPath(), gitRepoWithHook(), graphifyBin(), mk, oldLinks() (+13 more)

### Community 46 - "parse"
Cohesion: 0.14
Nodes (19): run(), stubId(), eligible(), indexStubs(), LOCK_STALE_MS, lockDir(), markSeen(), readSeen() (+11 more)

### Community 47 - "Cost"
Cohesion: 0.08
Nodes (25): Audit instruments, Automation, bank-memory / Every platform, bank-memory / Knowledge measures (snapshot history), bank-memory / Lean context, bank-memory / Used, bank-memory / Worth its context, Cost (+17 more)

### Community 48 - "curate/bg.mjs"
Cohesion: 0.12
Nodes (19): BG_FORMS, run(), run(), BG_LOG_FILE, BG_OFF_FILE, BG_SKIP_FILE, RUNS_LOG_FILE, STATES (+11 more)

### Community 49 - "feature/sync.mjs"
Cohesion: 0.13
Nodes (17): run(), MOMENT_OF, collect(), contextCheck(), TURN_EVENTS, turnNudge(), composeReply(), DEFAULT (+9 more)

### Community 50 - "fs.mjs"
Cohesion: 0.08
Nodes (17): perPlatformSessions(), cacheHit(), GAPS, NOW, POST, ROWS, tok, GAPS (+9 more)

### Community 51 - "Bank (memory data repo)"
Cohesion: 0.22
Nodes (22): bdir(), closedTargets(), deriveLane(), doneChecker(), doneNames(), doneParents(), donePath(), intentOf() (+14 more)

### Community 52 - "entity/guard.mjs"
Cohesion: 0.15
Nodes (22): NO_REPO_PATH, reportSlug(), validateReport(), check(), checkDraft(), checkDrafts(), checkInputClaims(), checkManifest() (+14 more)

### Community 53 - "Memory: adapters"
Cohesion: 0.17
Nodes (17): BY_LAYER, CURATE_RUN_V1, CURATE_RUN_V2, GUARD_V1, KIND_TABLE, missingPaths(), sampleRow(), bare() (+9 more)

### Community 54 - "Repo Grep Overview"
Cohesion: 0.18
Nodes (17): applies(), chunkLines(), claudeRecords(), cmdParse(), cmdText(), idOf(), isNoise(), jsonl() (+9 more)

### Community 55 - "Bank Guard Checks"
Cohesion: 0.19
Nodes (21): readPstackVersion(), versionProblems(), agyPstackVersion(), checkScriptOf(), claudePstackEntry(), claudePstackMarketplace(), findAgyPstackSource(), findCheckPlaybooks() (+13 more)

### Community 56 - "Module Catalog Spec"
Cohesion: 0.13
Nodes (20): ADR 0032: One memory bank, shared by all projects and CLIs, curated manually, ADR 0033: Curate keeps a trace of every candidate and reads mechanical session signals, ADR 0034: Backlog of plain files in the bank replaces state.md and branch states, ADR 0035: Stub signals carry tool error text; session log uses a fixed template, ADR 0036: Ollama as an optional external tool for note embeddings, ADR 0037: Layer membership defined by intrinsic properties, priced by load cost, ADR 0038: pi coding agent support via a user-level bank extension, ADR 0039: Work layer: links mean ownership, item state is derived (+12 more)

### Community 57 - "feature/uninstall.mjs"
Cohesion: 0.20
Nodes (17): run(), AGY_HOOK_KEY, agyHooksFile(), agyHookSpec(), DRY, pointsTo(), removeAgyHooks(), removeAgyLinks() (+9 more)

### Community 58 - "Curate Run Findings"
Cohesion: 0.23
Nodes (18): CLIS, answer(), CHECK(), dispatch(), dlog(), fail(), fireOf(), flow() (+10 more)

### Community 59 - "Guard Dispatch"
Cohesion: 0.17
Nodes (17): CLI_SET, CLIS, escRe(), isSepRow(), modelNames(), parseModels(), parseTable(), PSTACK_MODELS_REL (+9 more)

### Community 60 - "Coding Standards"
Cohesion: 0.14
Nodes (18): collect(), freshRows(), id(), args(), call(), claudeRoot(), full(), measured() (+10 more)

### Community 61 - "pure.test.mjs"
Cohesion: 0.15
Nodes (16): BAND, buildSpec(), catalog(), cut(), drift(), LAYERS, REPO, role() (+8 more)

### Community 62 - "knowledge-notes-unread-90d.mjs"
Cohesion: 0.17
Nodes (16): run(), claimedBy(), claimedItem(), KINDS, prs(), ARG, GIT, gitGuard() (+8 more)

### Community 63 - "guard-dispatch.test.mjs"
Cohesion: 0.11
Nodes (9): compute(), LAYERS, ROWS, CLEAN, ROWS, CLEAN, ROWS, latestPer() (+1 more)

### Community 64 - "testkit.mjs"
Cohesion: 0.18
Nodes (15): finish(), agentOutput(), analyse(), compacts(), ctxOf(), firstPrompt(), HIGH_CTX, rereads() (+7 more)

### Community 65 - "curate-accept-share.mjs"
Cohesion: 0.11
Nodes (17): agent-skills/user-invoked/curate/SKILL.md, Abstention questions (3), Budget tuning, Cross-project leakage questions (2), Curate question (1), KNOWLEDGE recall questions (7), Memory: eval, Memory trigger questions (8) (+9 more)

### Community 66 - "guard-reply.mjs"
Cohesion: 0.14
Nodes (17): bank.mjs CLI dispatcher, entity/guard.mjs guard reader and dispatcher, curate/index.mjs dispatcher, registry.mjs command registry, Memory bank spec, hooks.json hook declarations, Backlog work layer, Bank UI flow (+9 more)

### Community 67 - "guard-dispatch.mjs"
Cohesion: 0.16
Nodes (12): isoWeek(), collect(), rowOf(), opencodeDbPath(), applies(), opencodeRecords(), read(), SESSION_TABLES (+4 more)

### Community 68 - "Luna Bank Framework Map"
Cohesion: 0.23
Nodes (16): overviewPath(), countKeywords(), expandHome(), extractKeywords(), gitLogHits(), gitRoot(), grepMs(), makeTop() (+8 more)

### Community 69 - "gate.test.mjs"
Cohesion: 0.11
Nodes (18): 10. Check, 11. UI, 2. Context switch, 6. Stub and sweep, 7. Recent, 8. Search, 9. Sync, Bank layout (+10 more)

### Community 70 - "backlog-sync.test.mjs"
Cohesion: 0.13
Nodes (12): envOf(), fakeGh(), MERGED, RUNNER, setup(), SHARED_BANK, SHARED_BIN, SHARED_CD (+4 more)

### Community 71 - "Steps"
Cohesion: 0.14
Nodes (12): addGuard(), AFTER, BLOCK, ev(), go(), NOW, PROMPT, scoped() (+4 more)

### Community 72 - "run-state.mjs"
Cohesion: 0.20
Nodes (12): invalidDate(), CLEARED, compute(), NOW, OVERLAP_CUTOFF_EDGE, OVERLAP_POST_REMOVAL, TREE, cfgDefault() (+4 more)

### Community 73 - "audit-history.mjs"
Cohesion: 0.24
Nodes (14): commandText(), matchCommand(), runsCommand(), collect(), claudeSessions(), loadedSkills(), projectOf(), projects (+6 more)

### Community 74 - "commit.mjs"
Cohesion: 0.27
Nodes (15): applyLines(), archiveResolved(), commit(), commitMessage(), decisionsOf(), fail(), hasUndecidedDraft(), listOf() (+7 more)

### Community 75 - "measure-run.mjs"
Cohesion: 0.22
Nodes (13): grepOut(), grepRepo(), makeRepo(), makeRun(), nextRun(), realTool(), repoBank(), runGrepInProc() (+5 more)

### Community 76 - "cache.mjs"
Cohesion: 0.15
Nodes (12): config/defaults.json (curate timeouts and windows), curate/decisions.jsonl (decline ledger), ADR 0033: curate trace and signals, ADR 0043: curate pipeline shape, docs/goals.md, docs/map.md (/curate map), Proposal: curate role split, Proposal: curate funnel (+4 more)

### Community 77 - "feature/skill-use.mjs"
Cohesion: 0.12
Nodes (16): 2. Dispatcher entry, 3. Target and decide, 4. Reply, 5. Record signals, 6. Read: list, show, absence, Code versus intent, Interfaces, Invariants (+8 more)

### Community 78 - "test-select.mjs"
Cohesion: 0.23
Nodes (14): main(), parseArgs(), runNodeTest(), buildImportGraph(), changedFilesFromGit(), collectRepoFiles(), isCodeFile(), isDocsFile() (+6 more)

### Community 79 - "Audit framework spec"
Cohesion: 0.19
Nodes (11): any(), bank, env, logs(), logsOn(), mkrun(), readyRun(), reviewedRun() (+3 more)

### Community 80 - "Ollama Embeddings Decision"
Cohesion: 0.27
Nodes (12): burn(), dbBurn(), decodeGeneration(), DEFAULT_DIR, genBlob(), main(), render(), tagged() (+4 more)

### Community 81 - "skill-use.test.mjs"
Cohesion: 0.16
Nodes (10): bash(), call(), fakeBin, OTHER, PAST, put, REPO, session() (+2 more)

### Community 82 - "Audit framework spec"
Cohesion: 0.14
Nodes (13): Audit framework spec, Automation, Charter proposals: ground truth and out of scope, Cost, Owner decisions, Piece 1: the standard, Piece 2: the audit set, Piece 4: the policy and register (+5 more)

### Community 83 - "capture-measure.mjs"
Cohesion: 0.22
Nodes (11): adapterMs(), canonicalEvent(), denyOf(), HANDLERS, main(), parse(), RENAME, root (+3 more)

### Community 84 - "bank-use.test.mjs"
Cohesion: 0.24
Nodes (10): ctx(), iso(), line(), NOW, ocCtx(), ocDb(), put, result() (+2 more)

### Community 85 - "inputs.mjs"
Cohesion: 0.18
Nodes (8): bank, cache, chainFx(), env, lockDir, mkready(), reset(), skipFile

### Community 86 - "Curate Pipeline Design"
Cohesion: 0.15
Nodes (13): Appendix: judge prompts, J10 Captured: repeat after curation, J11 Used: which items applied, J12 Valuable: answer meets the item, J1 Verified: PR body facts, J2 No bugs from the process: catchable fix, J3 Consistency: run kind, J4 No repeated mistakes: recurrence (+5 more)

### Community 87 - "bank-use.test.mjs"
Cohesion: 0.18
Nodes (12): Bank (memory data repo), guards layer, knowledge layer, Project, rules layer, Scope, skills layer, Body (+4 more)

### Community 88 - "protocol.md"
Cohesion: 0.26
Nodes (11): Backlog item format, Backlog item, Bank, Guards, Knowledge, Log, Memory bank protocol, Rules (+3 more)

### Community 89 - "capture-measure.mjs"
Cohesion: 0.18
Nodes (10): BANK_CLI, EVENTS, fail(), file, o, once(), parseArgs(), ROOT (+2 more)

### Community 90 - "bank-use.test.mjs"
Cohesion: 0.32
Nodes (10): run(), fileLines(), fileScore(), cwdSpelling(), recent(), recentFile(), recentMain(), cap() (+2 more)

### Community 91 - "Bank (memory data repo)"
Cohesion: 0.30
Nodes (9): applyLists(), entryKind(), KIND_OF_DIR, applyCounts(), curateRunRows(), layerCounts(), RUN_FILES, runRow() (+1 more)

### Community 92 - "measures.mjs"
Cohesion: 0.17
Nodes (10): 0034: Backlog of plain files in the bank replaces state.md and branch states, Consequences, Context, Decision, Rejected options, 0039: Work layer: links mean ownership, item state is derived, Consequences, Context (+2 more)

### Community 93 - "dependency-install.mjs"
Cohesion: 0.40
Nodes (8): DEPENDENCY_SKILLS, fetchSkill(), validateSkillContent(), download(), entry(), inspectExisting(), installDependencySkills(), writeSkill()

### Community 94 - "audit-bank-scan.mjs"
Cohesion: 0.35
Nodes (9): bashSearch(), claudeScan(), claudeSession(), isZeroHit(), opencodeScan(), projectOf(), projects, resultText() (+1 more)

### Community 95 - "Code index: how this code space is indexed and asked"
Cohesion: 0.18
Nodes (10): Asking, Code index: how this code space is indexed and asked, Invariants, Layers, Maintenance, Open, Purpose, Reference (+2 more)

### Community 96 - "Dispatch Timeout Guards"
Cohesion: 0.18
Nodes (11): Code versus intent, Interfaces, Invariants, Memory: adapters, Open, Parity, Purpose, Reference (+3 more)

### Community 97 - "isoWeek"
Cohesion: 0.20
Nodes (10): 10. Session end, 2. Session start: main inject, 3. Session start: background jobs, 4. Subagent start, 5. Prompt submit, 6. Before tool, 7. After tool, 8. Turn end: context check (+2 more)

### Community 98 - "guard-limits.mjs"
Cohesion: 0.28
Nodes (6): entry, listed, rawArgs, ALIASES, COMMANDS, config/defaults.json

### Community 99 - "cfg"
Cohesion: 0.42
Nodes (6): claim(), DISPATCH_TIMEOUT_MS(), marker(), safe(), unclaimed(), withDeadline()

### Community 100 - "GitHub PR Utilities"
Cohesion: 0.25
Nodes (9): checkCmdThin(), checkHot(), checkImports(), checkRoot(), findCycle(), importViolations(), isCmdInfra(), layerOf() (+1 more)

### Community 101 - "guard-block-fires-per-session.mjs"
Cohesion: 0.25
Nodes (4): NOW, POST, ROWS, V1

### Community 102 - "guard-inject-fires-per-session.mjs"
Cohesion: 0.25
Nodes (4): NOW, POST, ROWS, V1

### Community 103 - "parse"
Cohesion: 0.46
Nodes (6): canQuoteDesc(), FM_RE, isQuotedDescLine(), parse(), quoteDesc(), setFm()

### Community 104 - "0032-memory-bank.md"
Cohesion: 0.32
Nodes (4): 0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs, Context, Decisions, Superseded

### Community 105 - "Quality"
Cohesion: 0.25
Nodes (8): bank-memory / Right requirement, curate / Reliable, curate / Survives, orchestrate / Consistency, orchestrate / High quality, orchestrate / No bugs from the process, orchestrate / Verified, Quality

### Community 106 - "Config Loading"
Cohesion: 0.25
Nodes (8): Code versus intent, Interfaces, Invariants, Memory: curator, Open, Purpose, Reference, Undecided

### Community 107 - "checkParity"
Cohesion: 0.25
Nodes (7): Design review, Diagnosis, Eval, How the activities connect, Practices spec: eval, diagnosis, design review, Purpose, Rejected

### Community 108 - "report.mjs"
Cohesion: 0.48
Nodes (5): run(), line(), newest(), report(), reportMain()

### Community 109 - "Adapter Command Parity"
Cohesion: 0.29
Nodes (7): adapterCallsCommand(), adapterCommands(), checkParity(), escRe(), hookCommands(), parseParityTable(), registeredCommands()

### Community 111 - "cmd/guard.mjs"
Cohesion: 0.53
Nodes (5): guardRun(), parseRun(), readHookJson(), run(), SUBS

### Community 112 - "walkFiles"
Cohesion: 0.40
Nodes (6): boundaryFiles(), designFiles(), isDesignSource(), src(), toolFiles(), walkFiles()

### Community 113 - "graphFrom"
Cohesion: 0.47
Nodes (6): checkBoundary(), checkTools(), graphFrom(), graphOf(), importSpecs(), resolveSpec()

### Community 114 - "0032: One memory bank, shared by all projects and CLIs, curated manually"
Cohesion: 0.33
Nodes (6): 0032: One memory bank, shared by all projects and CLIs, curated manually, Amendment (2026-11-08): background curate, Consequences, Context, Decision, Rejected options

### Community 115 - "pstackSheetsStep"
Cohesion: 0.33
Nodes (5): 0036: Ollama as an optional external tool for note embeddings, Alternatives considered, Consequences, Context, Decision

### Community 116 - "walkFiles"
Cohesion: 0.33
Nodes (5): 0037: Layer membership defined by intrinsic properties, priced by load cost, Consequences, Context, Decision, Rejected options

### Community 117 - "0033: Curate keeps a trace of every candidate and reads mechanical session signals"
Cohesion: 0.33
Nodes (5): 0038: pi coding agent support via a user-level bank extension, Alternatives considered, Consequences, Context, Decision

### Community 118 - "0035: Stub signals carry tool error text; session log uses a fixed template"
Cohesion: 0.33
Nodes (5): 0040: Rule/skill boundary as retrieval reachability, Consequences, Context, Decision, Rejected options

### Community 119 - "0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand"
Cohesion: 0.33
Nodes (5): 0041: Guards: definition, two effects, one declaration for every CLI, authored by hand, Consequences, Context, Decisions, Superseded

### Community 121 - "Memory: eval"
Cohesion: 0.53
Nodes (4): git(), gitRepoState(), isGraphFresh(), stampGraph()

### Community 122 - "0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand"
Cohesion: 0.60
Nodes (3): run(), closeLogFile(), 5. Session log and close

### Community 123 - "0035: Stub signals carry tool error text; session log uses a fixed template"
Cohesion: 0.40
Nodes (5): claudeConfigDir(), isPstackOcPlugin(), pstackSheetsStep(), syncOpencodeJson(), syncSheet()

### Community 124 - "0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand"
Cohesion: 0.40
Nodes (5): 0033: Curate keeps a trace of every candidate and reads mechanical session signals, Consequences, Context, Decision, Rejected options

### Community 125 - "0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand"
Cohesion: 0.40
Nodes (5): 0035: Stub signals carry tool error text; session log uses a fixed template, Consequences, Context, Decision, Rejected options

### Community 126 - "bank-memory"
Cohesion: 0.40
Nodes (4): 0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand, Context, Decisions, Status

### Community 127 - "Memory: eval"
Cohesion: 0.40
Nodes (5): bank-memory, Component: adapters, Component: backlog (work layer), Component: bank, Component: guards

### Community 131 - "work layer (task and session state)"
Cohesion: 0.67
Nodes (3): Log stub, Uncurated log or stub, work layer (task and session state)

## Ambiguous Edges - Review These
- `KNOWLEDGE recall questions (7)` → `Declined lesson draft archives its source (A1, by design)`  [AMBIGUOUS]
  docs/spec/memory/eval.md · relation: conceptually_related_to

## Knowledge Gaps
- **41 isolated node(s):** `ADR-0038`, `../../bin/y.mjs`, `../registry.mjs`, `ADR-0034`, `bank guard list|show` (+36 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 831 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **6 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Memory: bank spec` connect `bank.test.mjs` to `map.test.mjs`, `guard-limits.mjs`, `audit-history.mjs`, `today`, `Item Sync State`, `feature/search.mjs`, `cache.mjs`, `feature/check.mjs`, `measure-kit.mjs`, `curate/bg.mjs`, `feature/context.mjs`, `bank-use.test.mjs`, `protocol.md`, `entity/guard.mjs`?**
  _High betweenness centrality (0.047) - this node is a cross-community bridge._
- **Are the 4 inferred relationships involving `tmp()` (e.g. with `bank-guards.test.mjs` and `bank-lifecycle.test.mjs`) actually correct?**
  _`tmp()` has 4 INFERRED edges - model-reasoned connections that need verification._
- **What connects `ADR-0038`, `../../bin/y.mjs`, `../registry.mjs` to the rest of the system?**
  _41 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `feature/setup.mjs` be split into smaller, more focused modules?**
  _Cohesion score 0.05158324821246169 - nodes in this community are weakly interconnected._
- **Why does `runFiles()` connect `driver.mjs` to `feature/setup.mjs`, `bank.test.mjs`, `feature/check.mjs`, `ref_node_path`, `Findings Data Schema`, `Work: `work/<project>/``, `prep.mjs`, `feature/backlog.mjs`, `guard-check.mjs`, `driver.mjs`, `Skill Usage Tracking`, `sections.mjs`, `cfg`, `Cost`, `entity/guard.mjs`, `Luna Bank Framework Map`, `commit.mjs`, `measure-run.mjs`, `Audit framework spec`, `Audit framework spec`, `inputs.mjs`?**
  _High betweenness centrality (0.037) - this node is a cross-community bridge._
- **Should `session-analysis.mjs` be split into smaller, more focused modules?**
  _Cohesion score 0.06566347469220246 - nodes in this community are weakly interconnected._

### Low-confidence Hints
_AMBIGUOUS edges — the extractor was unsure. Verify before acting on these._

- **What is the exact relationship between `KNOWLEDGE recall questions (7)` and `Declined lesson draft archives its source (A1, by design)`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._