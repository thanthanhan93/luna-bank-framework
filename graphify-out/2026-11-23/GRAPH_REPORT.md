# Graph Report - luna-bank-framework  (2026-11-23)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 2825 nodes · 8914 edges · 111 communities (106 shown, 5 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 288 edges (avg confidence: 0.92)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `2bafeaba`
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
- Code index: how this code space is indexed and asked
- Dispatch Timeout Guards
- isoWeek
- guard-limits.mjs
- cfg
- GitHub PR Utilities
- Session Guard Blocking
- 0032-memory-bank.md
- Memory: curator
- Code index: how this code space is indexed and asked
- Config Loading
- checkParity
- post-checkout
- Adapter Command Parity

## God Nodes (most connected - your core abstractions)
1. `tmp()` - 142 edges
2. `runFiles()` - 106 edges
3. `cfg()` - 86 edges
4. `readJson()` - 65 edges
5. `today()` - 60 edges
6. `checkData()` - 54 edges
7. `g()` - 50 edges
8. `parse()` - 48 edges
9. `project()` - 44 edges
10. `BANK` - 44 edges

## Surprising Connections (you probably didn't know these)
- `bank-memory / Every platform` --references--> `logPlatform()`  [INFERRED]
  docs/spec/audit/instruments.md → bin/entity/log.mjs
- `curate / Good drafts` --references--> `runFiles()`  [INFERRED]
  docs/spec/audit/instruments.md → bin/entity/run.mjs
- `Start here by task` --references--> `recent()`  [INFERRED]
  docs/map.md → bin/feature/recent.mjs
- `Consequences` --references--> `logStub()`  [INFERRED]
  docs/adr/0035-session-error-signals.md → bin/feature/log-stub.mjs
- `5. Record signals` --references--> `appendSignal()`  [INFERRED]
  docs/spec/memory/guards.md → bin/entity/guard-signal.mjs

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

## Communities (111 total, 5 thin omitted)

### Community 0 - "feature/setup.mjs"
Cohesion: 0.04
Nodes (69): child(), MOD, why(), whyBank(), datesIn(), heldIn(), settledIn(), inBank() (+61 more)

### Community 1 - "session-analysis.mjs"
Cohesion: 0.05
Nodes (88): run(), DEPENDENCY_SKILLS, fetchSkill(), validateSkillContent(), CLI_SET, CLIS, escRe(), HEADERS (+80 more)

### Community 2 - "session-audit.mjs"
Cohesion: 0.08
Nodes (58): countFindings(), readFindings(), stepFolders(), runFiles(), mkrun(), movePre(), rj(), staged() (+50 more)

### Community 3 - "bank.test.mjs"
Cohesion: 0.08
Nodes (71): LAYER, apFile(), appliedRow(), apply(), applyChosen(), applyVetoes(), bankSha(), buildPlan() (+63 more)

### Community 4 - "feature/check.mjs"
Cohesion: 0.07
Nodes (67): RELOAD, run(), run(), ARCHIVE_SKILLS_DIR, CLAUDE_SKILLS_REL, descLines(), firstDescLine(), FRAMEWORK_SKILLS_DIR (+59 more)

### Community 5 - "ref_node_path"
Cohesion: 0.07
Nodes (66): run(), run(), file(), groupNames(), isOff(), offSet(), setOff(), SUBAGENT_SWITCHABLE (+58 more)

### Community 6 - "runFiles"
Cohesion: 0.05
Nodes (47): adapterMs(), bank(), canonInput(), canonTool(), CONFIG_PATH, detach(), dispatched(), dump() (+39 more)

### Community 7 - "skill.mjs"
Cohesion: 0.05
Nodes (55): clip80(), decisionKey(), DRAFT_SKIPS, isDraftLayer(), LEDGER_REL, MERGE_FIELDS, mergeDecisions(), norm() (+47 more)

### Community 8 - "audit-history.mjs"
Cohesion: 0.08
Nodes (54): appendFinding(), CLASSES, ruleProblems(), newRunId(), readUnits(), ROLE_STEP, RUN_RE, runDir() (+46 more)

### Community 9 - "today"
Cohesion: 0.08
Nodes (50): run(), dbPath(), blobVec(), budgeted(), budgetError(), checked(), chunkNote(), cosine() (+42 more)

### Community 10 - "check.test.mjs"
Cohesion: 0.08
Nodes (52): run(), closeLogFile(), stubState(), setClosedFrontmatter(), backlogLine(), extractSignals(), FILES_CAP, fitSection() (+44 more)

### Community 11 - "feature/search.mjs"
Cohesion: 0.07
Nodes (51): add(), attributeGrowth(), auditSubagents(), bashKey(), collect(), collectForks(), countTurns(), ctxOf() (+43 more)

### Community 12 - "Findings Data Schema"
Cohesion: 0.07
Nodes (28): LOG_PLATFORMS, section(), NOW, NOW, compute(), LAYERS, ROWS, compute() (+20 more)

### Community 13 - "commit.mjs"
Cohesion: 0.04
Nodes (48): Appendix: judge prompts, Audit instruments, Automation, bank-memory / Every platform, bank-memory / Faster, bank-memory / Followed, bank-memory / Knowledge measures (snapshot history), bank-memory / Lean context (+40 more)

### Community 14 - "feature/check.mjs"
Cohesion: 0.13
Nodes (43): FILE_LINES_MAX, fileSessions(), realish(), repoRel(), repoRelAny(), whyOf(), closedMs(), cwdOf() (+35 more)

### Community 15 - "measure-kit.mjs"
Cohesion: 0.06
Nodes (35): adapterCallsCommand(), adapterCommands(), ADAPTERS, ALLOWED, checkCmdThin(), checkHot(), checkImports(), checkParity() (+27 more)

### Community 16 - "entity/backlog.mjs"
Cohesion: 0.06
Nodes (44): 0042: Orchestrate: one item per run, tiered planning, auto as a mode, Auto is an arg of orchestrate, not a second skill, Auto mode runs an idea phase and picks options by two thinkers, Auto mode overrides ask-and-wait text with one injected block, Brief carries decisions verbatim and points to sources by line range, Claims are quoted from real output, Context, Decisions (+36 more)

### Community 17 - "Bank Git Sync"
Cohesion: 0.09
Nodes (41): backlogOf(), bdirRel(), byTaken(), clipBytes(), commentsOf(), DISPATCHER_LANES, doneLine(), donePath() (+33 more)

### Community 18 - "verify.mjs"
Cohesion: 0.07
Nodes (42): bank check, BANK_FRAMEWORK environment variable, bank guard list|show, BANK_TOOL_CAP_TABLE environment variable, CELLS and UNROUTED tables, check.mjs(event, ctx) check function, check.mjs(event, ctx), CLI limits (+34 more)

### Community 19 - "Work: `work/<project>/`"
Cohesion: 0.07
Nodes (27): blockBank(), brokenCtx(), brokenFw(), guardRun(), PRE, REPO_ROOT, staleBank(), STOP (+19 more)

### Community 20 - "log-list.mjs"
Cohesion: 0.08
Nodes (25): environment(), names, setup(), envOf(), fakeGh(), MERGED, setup(), sync() (+17 more)

### Community 21 - "apply.mjs"
Cohesion: 0.10
Nodes (26): lastSnapshotAt(), auditDir(), withLedgerLock(), auditMain(), isDue(), removeMeasureRows(), snapshot(), bank (+18 more)

### Community 22 - "ref_node_url"
Cohesion: 0.12
Nodes (36): dirs(), projectList(), runStamp(), appendRunEnd(), failClass(), writeStatus(), BANK_JS, check() (+28 more)

### Community 23 - "tmp"
Cohesion: 0.05
Nodes (38): Backlog item, Bank, Bank docs, Bank glossary, Explaining fact, Fact, Guard, Guards: `guards/<scope>/` (+30 more)

### Community 24 - "Ledger Lock Testing"
Cohesion: 0.11
Nodes (24): stuckError(), startWindowMs(), ALIAS, ALIASES, preflight(), preflightWorstMs(), routed(), env (+16 more)

### Community 25 - "driver.mjs"
Cohesion: 0.12
Nodes (23): bankItemOf(), DOCS_DIR, itemOfRel(), layerDirs(), LAYERS, WORK_DIR, ruleItems(), rulesDir() (+15 more)

### Community 26 - "feature/backlog.mjs"
Cohesion: 0.13
Nodes (25): run(), run(), run(), fileLines(), fileScore(), recentLines(), projectOf(), collect() (+17 more)

### Community 27 - "entity/guard.mjs"
Cohesion: 0.13
Nodes (25): CHECK_FILE, CLIS, declVersion(), EFFECTS, EVENTS, GUARD_BODY_MAX, GUARD_FILE, GUARD_ID_MAX (+17 more)

### Community 28 - "curate/bg.mjs"
Cohesion: 0.16
Nodes (26): run(), backlogItemOf(), bankFile(), args, BANK, bodyCache, bodyOf(), checkState() (+18 more)

### Community 29 - "serve.mjs"
Cohesion: 0.16
Nodes (28): appendComment(), formatComment(), ID_MAX, linkText(), mutateItem(), okId(), okNewId(), writeAtomic() (+20 more)

### Community 30 - "guard-check.mjs"
Cohesion: 0.14
Nodes (22): run(), cacheRoot(), ensureCache(), CLOSED_TOLERANCE, httpPing(), eligible(), LOCK_STALE_MS, lockDir() (+14 more)

### Community 31 - "guard-check.mjs"
Cohesion: 0.12
Nodes (19): curateDir(), applyLists(), entryKind(), KIND_OF_DIR, runFilesOrFlat(), readRunEnds(), endRows(), FIELDS (+11 more)

### Community 32 - "ledger.mjs"
Cohesion: 0.14
Nodes (22): FIXTURE_NAME_RE, hasMatch(), input(), matchError(), matchGuard(), test, pathOf(), texts() (+14 more)

### Community 33 - "map.test.mjs"
Cohesion: 0.16
Nodes (24): analyseSession(), k(), M(), main(), readMeta(), render(), resolve(), top() (+16 more)

### Community 34 - "feature/log-sweep.mjs"
Cohesion: 0.11
Nodes (22): BG_FORMS, run(), run(), BG_LOG_FILE, BG_OFF_FILE, BG_SKIP_FILE, clearSyncFail(), readSyncFail() (+14 more)

### Community 35 - "commit.mjs"
Cohesion: 0.15
Nodes (22): appendSignal(), clip(), DETAIL_MAX, pruneSignals(), readSignals(), shape(), sidSafe(), SIGNAL_EFFECTS (+14 more)

### Community 36 - "guard-show.mjs"
Cohesion: 0.14
Nodes (22): appendRows(), endsWithNewline(), HISTORY_REL, historyPath(), LEGACY_AUDIT_REL, migrateAudit(), readHistory(), stripCommon() (+14 more)

### Community 37 - "Skill Usage Tracking"
Cohesion: 0.14
Nodes (18): byVersion(), eventsOf(), findGuard(), mine(), tally(), bank(), NOW, SAMPLE (+10 more)

### Community 38 - "feature/context-check.mjs"
Cohesion: 0.18
Nodes (23): bdir(), claimedItem(), closedTargets(), deriveLane(), doneChecker(), doneItems(), doneNames(), doneParents() (+15 more)

### Community 39 - "Memory Bank ADRs"
Cohesion: 0.20
Nodes (23): sourceFiles(), costText(), ERROR_MAX, FAIL_CLASSES, FAILED_COOLDOWN_MS, infraBreaker(), noticeRun(), openRuns() (+15 more)

### Community 40 - "mkbank"
Cohesion: 0.16
Nodes (22): liveTranscripts(), classifyUnits(), intFlag(), packBatches(), parseOptions(), prep(), prepProject(), writeRun() (+14 more)

### Community 41 - "feature/log-stub.mjs"
Cohesion: 0.18
Nodes (19): claudeRows(), claudeSessionRows(), opencodeRows(), projectOf(), projects, readMeta(), sessionCostRows(), skipTmp() (+11 more)

### Community 43 - "Item Sync State"
Cohesion: 0.17
Nodes (17): BY_LAYER, CURATE_RUN_V1, CURATE_RUN_V2, GUARD_V1, KIND_TABLE, missingPaths(), sampleRow(), bare() (+9 more)

### Community 44 - "guard-signal.mjs"
Cohesion: 0.14
Nodes (17): invalidDate(), CLEARED, compute(), NOW, OVERLAP_CUTOFF_EDGE, OVERLAP_POST_REMOVAL, TREE, cfgDefault() (+9 more)

### Community 45 - "audit-session-cost.mjs"
Cohesion: 0.13
Nodes (20): ADR 0032: One memory bank, shared by all projects and CLIs, curated manually, ADR 0033: Curate keeps a trace of every candidate and reads mechanical session signals, ADR 0034: Backlog of plain files in the bank replaces state.md and branch states, ADR 0035: Stub signals carry tool error text; session log uses a fixed template, ADR 0036: Ollama as an optional external tool for note embeddings, ADR 0037: Layer membership defined by intrinsic properties, priced by load cost, ADR 0038: pi coding agent support via a user-level bank extension, ADR 0039: Work layer: links mean ownership, item state is derived (+12 more)

### Community 46 - "parse"
Cohesion: 0.18
Nodes (15): CHECK_DECL(), checkGuard(), daysAgo(), DECL(), guard(), guardRaw(), inHome(), pluginFix() (+7 more)

### Community 47 - "parse"
Cohesion: 0.19
Nodes (15): applies(), chunkLines(), claudeRecords(), cmdParse(), cmdText(), idOf(), isNoise(), jsonl() (+7 more)

### Community 48 - "archive.mjs"
Cohesion: 0.15
Nodes (16): BAND, buildSpec(), catalog(), cut(), drift(), LAYERS, REPO, role() (+8 more)

### Community 49 - "feature/sync.mjs"
Cohesion: 0.19
Nodes (14): run(), FOREVER, GROUPING, loadKinds(), missingFields(), pick(), project(), runMeasure() (+6 more)

### Community 50 - "fs.mjs"
Cohesion: 0.16
Nodes (14): CELLS, MOMENT_OF, composeReply(), DEFAULT, eventOf(), keep(), line(), NONE (+6 more)

### Community 51 - "Bank (memory data repo)"
Cohesion: 0.25
Nodes (15): archivedLog(), extractFactSource(), factSources(), fieldProblems(), indexItems(), isInvalid(), isInvalidFactLine(), knowledgeFiles() (+7 more)

### Community 52 - "entity/guard.mjs"
Cohesion: 0.21
Nodes (17): overviewPath(), countKeywords(), expandHome(), extractKeywords(), gitLogHits(), gitRoot(), grepMs(), makeTop() (+9 more)

### Community 53 - "Memory: adapters"
Cohesion: 0.20
Nodes (18): roleSaveFiles(), drive(), driveRun(), goneWithin(), line(), needWork(), prepFailure(), printWhy() (+10 more)

### Community 54 - "Repo Grep Overview"
Cohesion: 0.25
Nodes (17): answer(), CHECK(), dispatch(), dlog(), fail(), fireOf(), flow(), isObj() (+9 more)

### Community 55 - "Bank Guard Checks"
Cohesion: 0.11
Nodes (17): agent-skills/user-invoked/curate/SKILL.md, Abstention questions (3), Budget tuning, Cross-project leakage questions (2), Curate question (1), KNOWLEDGE recall questions (7), Memory: eval, Memory trigger questions (8) (+9 more)

### Community 56 - "Module Catalog Spec"
Cohesion: 0.14
Nodes (17): bank.mjs CLI dispatcher, entity/guard.mjs guard reader and dispatcher, curate/index.mjs dispatcher, registry.mjs command registry, Memory bank spec, hooks.json hook declarations, Backlog work layer, Bank UI flow (+9 more)

### Community 57 - "Project index"
Cohesion: 0.18
Nodes (15): run(), claimedBy(), KINDS, prs(), ARG, GIT, gitGuard(), verb() (+7 more)

### Community 58 - "Curate Run Findings"
Cohesion: 0.21
Nodes (16): run(), git(), statusCounts(), firstLine(), GIT_ENV, pushBank(), runGit(), secretIn() (+8 more)

### Community 59 - "Guard Dispatch"
Cohesion: 0.16
Nodes (11): COMMON, HERE, ROOT, guardFiresPerSession(), hasPreRemovalPiWeek(), perPlatformSessions(), cut(), groupBy() (+3 more)

### Community 60 - "Coding Standards"
Cohesion: 0.13
Nodes (14): config/defaults.json (curate timeouts and windows), curate/decisions.jsonl (decline ledger), ADR 0033: curate trace and signals, ADR 0043: curate pipeline shape, docs/goals.md, docs/map.md (/curate map), Proposal: curate role split, Proposal: curate funnel (+6 more)

### Community 61 - "pure.test.mjs"
Cohesion: 0.11
Nodes (18): 10. Check, 2. Context switch, 6. Stub and sweep, 7. Recent, 8. Search, 9. Sync, Bank layout, Code versus intent (+10 more)

### Community 62 - "knowledge-notes-unread-90d.mjs"
Cohesion: 0.21
Nodes (13): isoWeek(), collect(), rowOf(), ctx(), iso(), line(), NOW, ocCtx() (+5 more)

### Community 63 - "guard-dispatch.test.mjs"
Cohesion: 0.14
Nodes (13): addGuard(), AFTER, BLOCK, ev(), go(), kinds(), NOW, PROMPT (+5 more)

### Community 64 - "testkit.mjs"
Cohesion: 0.16
Nodes (15): args(), call(), claudeRoot(), full(), measured(), none, NOW, ocDb() (+7 more)

### Community 65 - "curate-accept-share.mjs"
Cohesion: 0.19
Nodes (11): any(), bank, env, logs(), logsOn(), mkrun(), readyRun(), reviewedRun() (+3 more)

### Community 66 - "guard-reply.mjs"
Cohesion: 0.13
Nodes (14): Audit framework spec, Automation, Charter proposals: ground truth and out of scope, Cost, Owner decisions, Piece 1: the standard, Piece 2: the audit set, Piece 3: the recorders (+6 more)

### Community 67 - "guard-dispatch.mjs"
Cohesion: 0.13
Nodes (15): 2. Dispatcher entry, 3. Target and decide, 5. Record signals, 6. Read: list, show, absence, Code versus intent, Interfaces, Invariants, Memory: guards (+7 more)

### Community 68 - "Luna Bank Framework Map"
Cohesion: 0.27
Nodes (12): burn(), dbBurn(), decodeGeneration(), DEFAULT_DIR, genBlob(), main(), render(), tagged() (+4 more)

### Community 69 - "gate.test.mjs"
Cohesion: 0.34
Nodes (14): causeWarning(), claimKey(), claimPath(), closeItem(), linkOf(), ownerOf(), withItemLock(), claimVerb() (+6 more)

### Community 70 - "Audit framework spec"
Cohesion: 0.27
Nodes (12): commandText(), runsCommand(), collect(), claudeSessions(), loadedSkills(), projectOf(), projects, sessionHits() (+4 more)

### Community 71 - "Steps"
Cohesion: 0.22
Nodes (9): cmp(), HEADER, listLines(), main(), rowOf(), rowsOf(), NOW, NO_BANK (+1 more)

### Community 72 - "run-state.mjs"
Cohesion: 0.16
Nodes (10): bash(), call(), fakeBin, OTHER, PAST, put, REPO, session() (+2 more)

### Community 73 - "audit-history.mjs"
Cohesion: 0.21
Nodes (8): entry, listed, rawArgs, run(), agentIsolation(), ALIASES, COMMANDS, config/defaults.json

### Community 74 - "guard-dispatch.test.mjs"
Cohesion: 0.15
Nodes (5): CLEAN, ROWS, CLEAN, ROWS, perRunFindings()

### Community 75 - "measure-run.mjs"
Cohesion: 0.18
Nodes (9): 0033: Curate keeps a trace of every candidate and reads mechanical session signals, Consequences, Context, Decision, Rejected options, 0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs, Context, Decisions (+1 more)

### Community 76 - "cache.mjs"
Cohesion: 0.18
Nodes (12): Bank (memory data repo), knowledge layer, Project, rules layer, Scope, skills layer, work layer (task and session state), Body (+4 more)

### Community 77 - "feature/skill-use.mjs"
Cohesion: 0.26
Nodes (11): Backlog item format, Backlog item, Bank, Guards, Knowledge, Log, Memory bank protocol, Rules (+3 more)

### Community 78 - "preflight.mjs"
Cohesion: 0.18
Nodes (10): BANK_CLI, EVENTS, fail(), file, o, once(), parseArgs(), ROOT (+2 more)

### Community 79 - "Audit framework spec"
Cohesion: 0.20
Nodes (7): run(), isProjectName(), backlogMain(), syncVerb(), BANK_MJS, spawnBankBg(), BANK_MJS

### Community 80 - "Ollama Embeddings Decision"
Cohesion: 0.17
Nodes (10): 0034: Backlog of plain files in the bank replaces state.md and branch states, Consequences, Context, Decision, Rejected options, 0039: Work layer: links mean ownership, item state is derived, Consequences, Context (+2 more)

### Community 81 - "skill-use.test.mjs"
Cohesion: 0.36
Nodes (9): bashSearch(), claudeScan(), claudeSession(), isZeroHit(), opencodeScan(), projects, resultText(), underTmp() (+1 more)

### Community 82 - "Session log format"
Cohesion: 0.18
Nodes (11): Code versus intent, Interfaces, Invariants, Memory: adapters, Open, Parity, Purpose, Reference (+3 more)

### Community 83 - "capture-measure.mjs"
Cohesion: 0.20
Nodes (10): 10. Session end, 2. Session start: main inject, 3. Session start: background jobs, 4. Subagent start, 5. Prompt submit, 6. Before tool, 7. After tool, 8. Turn end: context check (+2 more)

### Community 84 - "guard-list.mjs"
Cohesion: 0.42
Nodes (6): claim(), DISPATCH_TIMEOUT_MS(), marker(), safe(), unclaimed(), withDeadline()

### Community 85 - "inputs.mjs"
Cohesion: 0.25
Nodes (6): applies(), opencodeRecords(), read(), SESSION_TABLES, SWEEP_EVENT, V2_TOOLS

### Community 86 - "Curate Pipeline Design"
Cohesion: 0.25
Nodes (4): NOW, POST, ROWS, V1

### Community 87 - "bank-use.test.mjs"
Cohesion: 0.25
Nodes (4): NOW, POST, ROWS, V1

### Community 88 - "protocol.md"
Cohesion: 0.25
Nodes (5): GAPS, NOW, POST, ROWS, tok

### Community 89 - "capture-measure.mjs"
Cohesion: 0.29
Nodes (4): SECRETS, NEAR, OUT, S

### Community 90 - "bank-use.test.mjs"
Cohesion: 0.25
Nodes (8): Code versus intent, Interfaces, Invariants, Memory: curator, Open, Purpose, Reference, Undecided

### Community 91 - "Bank (memory data repo)"
Cohesion: 0.25
Nodes (7): Design review, Diagnosis, Eval, How the activities connect, Practices spec: eval, diagnosis, design review, Purpose, Rejected

### Community 92 - "measures.mjs"
Cohesion: 0.29
Nodes (5): GAPS, NOW, POST, ROWS, tok

### Community 93 - "feature/git-guard.mjs"
Cohesion: 0.38
Nodes (7): boundaryFiles(), designFiles(), graphOf(), src(), toolFiles(), walkFiles(), Boundaries and conventions

### Community 95 - "Code index: how this code space is indexed and asked"
Cohesion: 0.53
Nodes (5): guardRun(), parseRun(), readHookJson(), run(), SUBS

### Community 96 - "Dispatch Timeout Guards"
Cohesion: 0.33
Nodes (6): 0032: One memory bank, shared by all projects and CLIs, curated manually, Amendment (2026-11-08): background curate, Consequences, Context, Decision, Rejected options

### Community 97 - "isoWeek"
Cohesion: 0.33
Nodes (5): 0036: Ollama as an optional external tool for note embeddings, Alternatives considered, Consequences, Context, Decision

### Community 98 - "guard-limits.mjs"
Cohesion: 0.33
Nodes (5): 0037: Layer membership defined by intrinsic properties, priced by load cost, Consequences, Context, Decision, Rejected options

### Community 99 - "cfg"
Cohesion: 0.33
Nodes (5): 0038: pi coding agent support via a user-level bank extension, Alternatives considered, Consequences, Context, Decision

### Community 100 - "GitHub PR Utilities"
Cohesion: 0.33
Nodes (5): 0040: Rule/skill boundary as retrieval reachability, Consequences, Context, Decision, Rejected options

### Community 101 - "Session Guard Blocking"
Cohesion: 0.33
Nodes (5): 0041: Guards: definition, two effects, one declaration for every CLI, authored by hand, Consequences, Context, Decisions, Superseded

### Community 103 - "0032-memory-bank.md"
Cohesion: 0.53
Nodes (4): git(), gitRepoState(), isGraphFresh(), stampGraph()

### Community 104 - "Memory: curator"
Cohesion: 0.60
Nodes (5): checkBoundary(), checkTools(), graphFrom(), importSpecs(), resolveSpec()

### Community 105 - "Code index: how this code space is indexed and asked"
Cohesion: 0.40
Nodes (5): 0035: Stub signals carry tool error text; session log uses a fixed template, Consequences, Context, Decision, Rejected options

### Community 106 - "Config Loading"
Cohesion: 0.40
Nodes (4): 0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand, Context, Decisions, Status

### Community 107 - "checkParity"
Cohesion: 0.40
Nodes (5): bank-memory, Component: adapters, Component: backlog (work layer), Component: bank, Component: guards

### Community 108 - "post-checkout"
Cohesion: 0.83
Nodes (3): collect(), freshRows(), id()

## Ambiguous Edges - Review These
- `KNOWLEDGE recall questions (7)` → `Declined lesson draft archives its source (A1, by design)`  [AMBIGUOUS]
  docs/spec/memory/eval.md · relation: conceptually_related_to

## Knowledge Gaps
- **42 isolated node(s):** `ADR-0033`, `../../bin/y.mjs`, `ADR-0034`, `../registry.mjs`, `ADR-0038` (+37 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 793 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **5 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Memory: bank spec` connect `driver.mjs` to `session-analysis.mjs`, `feature/log-sweep.mjs`, `feature/check.mjs`, `ref_node_path`, `audit-history.mjs`, `check.test.mjs`, `cache.mjs`, `feature/skill-use.mjs`, `Bank Git Sync`, `verify.mjs`, `Bank (memory data repo)`, `feature/backlog.mjs`, `Coding Standards`, `serve.mjs`?**
  _High betweenness centrality (0.051) - this node is a cross-community bridge._
- **What connects `ADR-0033`, `../../bin/y.mjs`, `ADR-0034` to the rest of the system?**
  _42 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `feature/setup.mjs` be split into smaller, more focused modules?**
  _Cohesion score 0.04210303607320427 - nodes in this community are weakly interconnected._
- **Why does `runFiles()` connect `session-audit.mjs` to `feature/setup.mjs`, `curate-accept-share.mjs`, `guard-reply.mjs`, `bank.test.mjs`, `feature/check.mjs`, `Memory Bank ADRs`, `audit-history.mjs`, `skill.mjs`, `mkbank`, `commit.mjs`, `Work: `work/<project>/``, `entity/guard.mjs`, `apply.mjs`, `ref_node_url`, `Memory: adapters`, `Ledger Lock Testing`, `guard-check.mjs`?**
  _High betweenness centrality (0.043) - this node is a cross-community bridge._
- **Should `session-analysis.mjs` be split into smaller, more focused modules?**
  _Cohesion score 0.05009276437847866 - nodes in this community are weakly interconnected._
- **Why does `Luna Bank Framework Map` connect `Module Catalog Spec` to `session-analysis.mjs`, `feature/check.mjs`, `audit-session-cost.mjs`, `feature/skill-use.mjs`, `ref_node_url`, `feature/backlog.mjs`, `feature/git-guard.mjs`?**
  _High betweenness centrality (0.034) - this node is a cross-community bridge._

### Low-confidence Hints
_AMBIGUOUS edges — the extractor was unsure. Verify before acting on these._

- **What is the exact relationship between `KNOWLEDGE recall questions (7)` and `Declined lesson draft archives its source (A1, by design)`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._