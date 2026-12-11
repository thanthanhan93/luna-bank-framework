# Graph Report - luna-bank-framework  (2026-12-01)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 3938 nodes · 12417 edges · 181 communities (171 shown, 10 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 371 edges (avg confidence: 0.89)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `781450ad`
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
- Component Architecture Map
- cmd/guard.mjs
- walkFiles
- graphFrom
- 0032: One memory bank, shared by all projects and CLIs, curated manually
- pstackSheetsStep
- walkFiles
- 0033: Curate keeps a trace of every candidate and reads mechanical session signals
- 0035: Stub signals carry tool error text; session log uses a fixed template
- 0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand
- bank-memory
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
- .exec
- report.mjs
- sessions-per-week.mjs
- Audit Measures System
- post-checkout
- cmd/guard.mjs
- search-index.test.mjs
- One Item Per Run
- 0032: One memory bank, shared by all projects and CLIs, curated manually
- 0036: Ollama as an optional external tool for note embeddings
- 0040: Rule/skill boundary as retrieval reachability
- 0041: Guards: definition, two effects, one declaration for every CLI, authored by hand
- Prompt-change testing ladder
- post-merge
- pstackSheetsStep
- walkFiles
- Bank UI Documentation
- 0033: Curate keeps a trace of every candidate and reads mechanical session signals
- 0035: Stub signals carry tool error text; session log uses a fixed template
- 0037: Layer membership defined by intrinsic properties, priced by load cost
- cmd/agent-isolation.mjs
- walkFiles
- Layer Architecture (cmd → feature → entity → infra → source)
- 0042: Orchestrate: one item per run, tiered planning, auto as a mode
- Subagent
- layerOf
- 0040: Rule/skill boundary as retrieval reachability
- post-merge
- claude.test.mjs
- 0033: Curate keeps a trace of every candidate and reads mechanical session signals
- 0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs
- color.mjs
- 0033: Curate keeps a trace of every candidate and reads mechanical session signals
- session-cost.mjs
- Layer Architecture (cmd → feature → entity → infra → source)
- 0042: Orchestrate: one item per run, tiered planning, auto as a mode
- 0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs
- Subagent
- post-commit
- .exec
- ADR 0036: Ollama as an optional external tool for note embeddings
- mermaid-theme.js
- 0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs

## God Nodes (most connected - your core abstractions)
1. `cfg()` - 188 edges
2. `tmp()` - 182 edges
3. `runFiles()` - 115 edges
4. `today()` - 80 edges
5. `readJson()` - 64 edges
6. `BANK` - 60 edges
7. `isoWeek()` - 59 edges
8. `project()` - 56 edges
9. `checkData()` - 54 edges
10. `g()` - 50 edges

## Surprising Connections (you probably didn't know these)
- `bank-memory / Every platform` --references--> `logPlatform()`  [INFERRED]
  docs/spec/audit/instruments.md → bin/entity/log.mjs
- `8. Search` --references--> `knowledgeFiles()`  [INFERRED]
  docs/spec/memory/README.md → bin/entity/note.mjs
- `bank-memory / Lean context` --references--> `checkData()`  [INFERRED]
  docs/spec/audit/instruments.md → bin/feature/check.mjs
- `2. Session start: main inject` --references--> `contextMain()`  [INFERRED]
  docs/spec/memory/adapters.md → bin/feature/context.mjs
- `Undecided` --references--> `indexOutput()`  [INFERRED]
  docs/spec/memory/README.md → bin/feature/context.mjs

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Code index maintenance flow** — docs_spec_code_index_readme_doc, docs_spec_code_index_readme_fresh_graph, docs_policies_graphify_doc, hooks_git_post_checkout_doc [EXTRACTED 0.85]
- **Per-unit effort dispatch configuration flow** — docs_adr_0045_orchestrator_picks_per_unit_effort_per_unit_effort, docs_adr_0045_orchestrator_picks_per_unit_effort_pstack_models, docs_adr_0045_orchestrator_picks_per_unit_effort_models_lint, docs_adr_0045_orchestrator_picks_per_unit_effort_opencode_variant, docs_adr_0045_orchestrator_picks_per_unit_effort_default_comment [EXTRACTED 0.85]
- **Role Context Delivery Channels** — adapters_opencode_bank, adapters_agy_bank, hooks_hooks_json, bin_feature_skills_sync [EXTRACTED 0.85]
- **Adapter Hosts (Claude Code, opencode, agy)** — docs_spec_memory_adapters, docs_spec_memory_adapters_agy_readme, docs_spec_memory_adapters__ref__docs_research_cli_effect_parity_matrix [EXTRACTED 0.90]
- **Documented agy adapter gaps** — adapters_agy_readme_orca_launch, adapters_agy_readme_sessionstart, adapters_agy_readme_log_stub, adapters_agy_readme_close_agy_adapter_gaps, adapters_agy_readme_agy_adapter_audit_report [EXTRACTED 0.90]
- **Audit flow: snapshot, report, judge** — docs_spec_audit_readme_collect_snapshot, docs_spec_audit_readme_read_report, docs_spec_audit_readme_judge_and_record, docs_spec_audit_readme_snapshot, docs_spec_audit_readme_measure, docs_spec_audit_readme_bar [EXTRACTED 0.90]
- **Audit Measurement System (Scripts + Judges + Populations)** — concept_audit_measures, concept_judge_instruments, concept_shared_populations, concept_session_cost_rows, concept_curate_rows, concept_platform_classification [EXTRACTED 0.90]
- **Bank External Tool Dependencies** — docs_spec_memory_readme_ollama, docs_spec_memory_readme_node_sqlite, docs_spec_memory_readme_gh, docs_spec_memory_readme_git [EXTRACTED 0.90]
- **Bank Session Roles** — commands_dispatcher, commands_brainstormer, agents_lead [EXTRACTED 0.90]
- **Claude Code hook event surface** — docs_map_sessionstart, docs_map_userpromptsubmit, docs_map_subagentstart, docs_map_precompact, docs_map_pretooluse, docs_map_posttooluse, docs_map_stop, docs_map_sessionend [EXTRACTED 0.90]
- **Five-layer code index architecture** — docs_adr_0044_code_index_layering_five_layers, docs_adr_0044_code_index_layering_graphify, docs_adr_0044_code_index_layering_semantic_pass, docs_adr_0044_code_index_layering_graphifyignore, docs_adr_0044_code_index_layering_docs_map, docs_adr_0044_code_index_layering_code_index_spec [EXTRACTED 0.90]
- **Archive and Commit Flow** — bin_feature_curate_archive_mjs, bin_feature_curate_commit_test_mjs, bin_feature_curate_commit_stamp_test_mjs, bin_feature_curate_archive_test_mjs, docs_spec_memory_curator_commit [EXTRACTED 0.90]
- **Curator Pipeline Roles** — docs_spec_memory_curator_extractor, docs_spec_memory_curator_writer, docs_spec_memory_curator_drafter, docs_spec_memory_curator_skill_md [EXTRACTED 0.90]
- **Eval Pipeline Components** — docs_spec_memory_eval_run, docs_spec_memory_eval_questions, docs_spec_memory_eval_run_test, docs_spec_memory_eval_results, bin_bank, claude_cli [EXTRACTED 0.90]
- **Guard lifecycle: author/lint, dispatch, decide, reply, record signals, read** — docs_spec_memory_guards_bank_check, docs_spec_memory_guards_dispatcher, docs_spec_memory_guards_reply, docs_spec_memory_guards_signal, docs_spec_memory_guards_guard_list, docs_spec_memory_guards_guard_show [EXTRACTED 0.90]
- **Test suite proving guard behaviour** — bin_feature_check_test, bin_entity_guard_lint_test, bin_feature_guard_check_test, bin_feature_guard_dispatch_test, bin_bank_cli_test, bin_feature_guard_reply_test, bin_entity_guard_signal_test, bin_feature_guard_list_test, bin_feature_guard_show_test [EXTRACTED 0.90]
- **Layer Architecture Enforcement** — concept_layer_architecture, bin_entity_layers, bin_map_test, bin_bank, bin_registry, bin_testkit [EXTRACTED 0.90]
- **Planning Tiers and Auto Mode Cluster** — concept_tiered_planning, concept_auto_mode, docs_proposals_2026_11_09_task_tiers_in_orchestrate, docs_proposals_2026_11_08_auto_mode_override_block [EXTRACTED 0.90]
- **Subagent Governance Cluster** — concept_subagent_management, concept_agent_roles, concept_isolation_hook, concept_orca_dispatch [EXTRACTED 0.90]
- **Bank CLI Command Steps (1-11)** — docs_spec_memory_readme_step_session_start, docs_spec_memory_readme_step_backlog_verbs, docs_spec_memory_readme_step_backlog_sync, docs_spec_memory_readme_step_search, docs_spec_memory_readme_step_sync, docs_spec_memory_readme_step_check, docs_spec_memory_readme_step_ui [EXTRACTED 0.95]
- **Curate Pipeline Core Decisions** — docs_adr_0043_curate_pipeline_shape_role_split, docs_adr_0043_curate_pipeline_shape_funnel, docs_adr_0043_curate_pipeline_shape_user_gate, docs_adr_0043_curate_pipeline_shape_background_runs, docs_adr_0043_curate_pipeline_shape_decision_ledger [EXTRACTED 0.95]
- **Curate Pipeline Stages** — bin_feature_curate_prep, bin_feature_curate_validate, bin_feature_curate_repo_grep, bin_feature_curate_inputs, bin_feature_curate_verify, bin_feature_curate_apply, bin_feature_curate_commit [EXTRACTED 0.95]
- **Curate Role Agent Prompts** — commands_curate_agents_curate_extractor_md, commands_curate_agents_curate_writer_md, commands_curate_agents_curate_drafter_md, commands_curate_skill_md [EXTRACTED 0.95]
- **Curate Subagent Roles (Extractor, Writer, Drafter)** — commands_curate_agents_extractor, commands_curate_agents_writer, commands_curate_agents_drafter, commands_curate_skill [EXTRACTED 0.95]
- **Bank Hook Event Lifecycle** — concept_session_start, concept_subagent_start, concept_pre_compact, concept_pre_tool_use, concept_post_tool_use, concept_session_end, concept_context_check, concept_guard_dispatcher [EXTRACTED 0.95]
- **One-Item-Per-Run Decision Cluster** — concept_one_item_per_run, concept_worktree_isolation, concept_verify_after_call, concept_brief_design [EXTRACTED 0.95]
- **bank-memory Part Components** — docs_project_index_bank_memory, docs_project_index_bank, docs_project_index_adapters, docs_project_index_guards, docs_project_index_backlog [EXTRACTED 1.00]
- **Curate Pipeline Sequential Stages** — docs_spec_memory_curator_role_call, docs_spec_memory_curator_extract, docs_spec_memory_curator_validate, docs_spec_memory_curator_grep, docs_spec_memory_curator_inputs, docs_spec_memory_curator_write_draft, docs_spec_memory_curator_repair_verify, docs_spec_memory_curator_review_apply, docs_spec_memory_curator_commit [EXTRACTED 1.00]
- **Guard constraints on orchestration** — docs_spec_orchestrate_readme_git_guard, docs_spec_orchestrate_readme_agent_isolation, docs_spec_orchestrate_readme_tool_cap_block, docs_spec_orchestrate_readme_no_nested_subagent, docs_spec_orchestrate_readme_auto_mode_override [EXTRACTED 1.00]
- **Orchestrate lifecycle stages** — docs_spec_orchestrate_readme_intake_and_playbook_choice, docs_spec_orchestrate_readme_backlog_lane, docs_spec_orchestrate_readme_worktree_and_claim, docs_spec_orchestrate_readme_dispatch [EXTRACTED 1.00]
- **Orchestrate role model** — docs_spec_orchestrate_readme_lead, docs_spec_orchestrate_readme_dispatcher, docs_spec_orchestrate_readme_owner, docs_spec_orchestrate_readme_preset, docs_spec_orchestrate_readme_orca [EXTRACTED 1.00]
- **Eval, diagnosis and design review practices** — docs_spec_practices_readme, docs_spec_practices_readme_eval, docs_spec_practices_readme_diagnosis, docs_spec_practices_readme_design_review [EXTRACTED 1.00]
- **Claim and status-write guards** — docs_spec_orchestrate_readme_dispatcher, docs_spec_orchestrate_readme_status_write, bin_feature_backlog_test, bin_feature_git_guard_test [INFERRED 0.80]
- **Worktree kinds and pstack model routing** — docs_map_backlog_and_orchestrate_backlog, docs_map_backlog_and_orchestrate_item_worktree, docs_map_backlog_and_orchestrate_agent_isolation_copy, docs_map_backlog_and_orchestrate_pstack_models, docs_map_backlog_and_orchestrate_lead_role [INFERRED 0.80]
- **agy hook event handling by bin/entity/agy-hooks.mjs** — bin_entity_agy_hooks, adapters_agy_readme_sessionstart, adapters_agy_readme_pretooluse, adapters_agy_readme_preinvocation, adapters_agy_readme_posttooluse, adapters_agy_readme_stop [INFERRED 0.85]
- **Fail-open behaviour across dispatcher, checks and match keys** — docs_spec_memory_guards_fail_open, docs_spec_memory_guards_dispatcher, docs_spec_memory_guards_check_script, docs_spec_memory_guards_bank_guard [INFERRED 0.85]
- **Independent review gate** — docs_spec_orchestrate_readme_review_step, docs_spec_orchestrate_readme_independent_review, agents_reviewer, docs_spec_orchestrate_readme_worker_done, docs_spec_orchestrate_readme_orca_lead [INFERRED 0.85]
- **Orchestrate one-item flow: claim, implement, review, PR, merge, handoff** — docs_spec_orchestrate_readme_dispatcher, docs_spec_orchestrate_readme_ready_item, docs_spec_orchestrate_readme_worktree, docs_spec_orchestrate_readme_implement_step, docs_spec_orchestrate_readme_review_step, docs_spec_orchestrate_readme_pull_request_step, docs_spec_orchestrate_readme_merge_approval_step, docs_spec_orchestrate_readme_handoff_step [INFERRED 0.90]

## Communities (181 total, 10 thin omitted)

### Community 0 - "feature/setup.mjs"
Cohesion: 0.08
Nodes (65): noMatch(), ok(), P(), logLines(), daysAgo(), ageText(), clock(), day() (+57 more)

### Community 1 - "session-analysis.mjs"
Cohesion: 0.05
Nodes (16): NOW, NOW, NOW, NOW, BANK_BIN, BIN, ROOT, FILE (+8 more)

### Community 2 - "session-audit.mjs"
Cohesion: 0.06
Nodes (76): run(), run(), folderProblems(), guardProblems(), AUDIT_DIR, CONTEXT_LAYERS, DOCS_DIR, layerDirs() (+68 more)

### Community 3 - "bank.test.mjs"
Cohesion: 0.06
Nodes (59): runFiles(), mkrun(), movePre(), rj(), staged(), units(), apNoSha(), applyJson() (+51 more)

### Community 4 - "feature/check.mjs"
Cohesion: 0.04
Nodes (55): ADAPTER_CLIS, adapterCallsCommand(), adapterCommands(), ADAPTERS, ALLOWED, boundaryFiles(), checkBoundary(), checkCmdThin() (+47 more)

### Community 5 - "ref_node_path"
Cohesion: 0.07
Nodes (58): run(), run(), run(), HANDLE_RE, isOrcaLaunch(), isSessionWorkerRole(), isValidHandle(), isWorkerRole() (+50 more)

### Community 6 - "session-audit.mjs"
Cohesion: 0.05
Nodes (39): blockBank(), brokenCtx(), brokenFw(), guardRun(), PRE, REPO_ROOT, staleBank(), STOP (+31 more)

### Community 7 - "feature/search.mjs"
Cohesion: 0.09
Nodes (50): RELOAD, run(), ARCHIVE_SKILLS_DIR, CLAUDE_SKILLS_REL, descLines(), firstDescLine(), FRAMEWORK_COMMANDS_DIR, FRAMEWORK_SKILLS_DIR (+42 more)

### Community 8 - "audit-history.mjs"
Cohesion: 0.07
Nodes (56): backfillKeys(), backlogOf(), bdirRel(), byTaken(), clipBytes(), commentMs(), commentsOf(), doneBranch() (+48 more)

### Community 9 - "today"
Cohesion: 0.06
Nodes (46): pidAlive(), datesIn(), heldIn(), settledIn(), inBank(), inBank(), ctx(), iso() (+38 more)

### Community 10 - "check.test.mjs"
Cohesion: 0.07
Nodes (51): add(), attributeGrowth(), auditSubagents(), bashKey(), collect(), collectForks(), countTurns(), ctxOf() (+43 more)

### Community 11 - "feature/search.mjs"
Cohesion: 0.11
Nodes (50): { t, repo, withMode, withSharedMode, withReal, withCustom, spawnReal }, fakeGhBin(), getChildCtxRun(), getFakeGhBin(), getLookupFailRun(), getMainCtxRun(), getMarkedWorkerRun(), getSyncRepo() (+42 more)

### Community 12 - "Findings Data Schema"
Cohesion: 0.08
Nodes (39): collect(), readSizes(), startWindowMs(), ALIAS, ALIASES, preflight(), preflightWorstMs(), routed() (+31 more)

### Community 13 - "commit.mjs"
Cohesion: 0.12
Nodes (44): run(), ITEM_ID, fileLines(), fileScore(), fileSessions(), realish(), repoRel(), repoRelAny() (+36 more)

### Community 14 - "feature/check.mjs"
Cohesion: 0.09
Nodes (48): bankItemOf(), itemOfRel(), backlogLine(), extractSignals(), fitSection(), ITEM_USES, lineBytes(), renderFiles() (+40 more)

### Community 15 - "measure-kit.mjs"
Cohesion: 0.12
Nodes (49): apFile(), appliedRow(), apply(), applyChosen(), applyVetoes(), bankSha(), buildPlan(), changedSince() (+41 more)

### Community 16 - "feature/context.mjs"
Cohesion: 0.10
Nodes (44): run(), stripInvalidFacts(), blobVec(), budgeted(), budgetError(), checked(), chunkNote(), cosine() (+36 more)

### Community 17 - "serve.mjs"
Cohesion: 0.11
Nodes (32): environment(), names, setup(), checkDataIn(), agyBin(), claudeBin(), claudeEnv(), cleanPath() (+24 more)

### Community 18 - "verify.mjs"
Cohesion: 0.12
Nodes (41): roleSaveFiles(), sourceFiles(), appendRunEnd(), costText(), ERROR_MAX, FAIL_CLASSES, infraBreaker(), noticeRun() (+33 more)

### Community 19 - "Work: `work/<project>/`"
Cohesion: 0.12
Nodes (39): LAYER, archiveSourceFiles(), applyLines(), archiveResolved(), commit(), commitMessage(), CURATE_COMMIT_PREFIX, decisionsOf() (+31 more)

### Community 20 - "log-list.mjs"
Cohesion: 0.05
Nodes (15): { t, repo, bank, put, withReal, withCustom, spawnReal }, child(), FILE_LINES_MAX, MOD, why(), whyBank(), clearDir(), put() (+7 more)

### Community 21 - "prep.mjs"
Cohesion: 0.10
Nodes (37): overviewPath(), AGENTS_DIR, EXPECTED, countKeywords(), expandHome(), extractKeywords(), gitLogHits(), gitRoot() (+29 more)

### Community 22 - "ref_node_url"
Cohesion: 0.07
Nodes (42): Bank Memory Spec (README), adapters.md, ADR 0032: Memory Bank, ADR 0034: Backlog Replaces State, ADR 0036: Ollama Embeddings, ADR 0037: Layer Membership Definitions, ADR 0039: Work Layer Derived States, ADR 0040: Rule-Skill Boundary (+34 more)

### Community 23 - "tmp"
Cohesion: 0.10
Nodes (25): appendFinding(), CLASSES, countFindings(), readFindings(), stepFolders(), bank, cache, dropItems() (+17 more)

### Community 24 - "Ledger Lock Testing"
Cohesion: 0.11
Nodes (36): newRunId(), readUnits(), ROLE_STEP, runDir(), runExists(), runStamp(), statusUnreadable(), unitsPath() (+28 more)

### Community 25 - "driver.mjs"
Cohesion: 0.12
Nodes (29): run(), recentLines(), ruleItems(), rulesDir(), rulesRoot(), collect(), collectScope(), toTokens() (+21 more)

### Community 26 - "feature/backlog.mjs"
Cohesion: 0.13
Nodes (35): run(), agyHooksStep(), agySkillsStep(), bankSkeleton(), claudeLinks(), colorStatus(), configAndCliLinks(), dependencyStep() (+27 more)

### Community 27 - "entity/guard.mjs"
Cohesion: 0.11
Nodes (24): HISTORY_REL, fakeBin, fixtureBank(), GOLDEN, put(), genFmArray(), genFmKey(), genFmKv() (+16 more)

### Community 28 - "curate/bg.mjs"
Cohesion: 0.12
Nodes (23): withLedgerLock(), CLI_TIMEOUT_MS, rmLock(), RUN_FAILED_AFTER_MS, world(), cfgDefault(), isPidDead(), LOCK_NAME (+15 more)

### Community 29 - "serve.mjs"
Cohesion: 0.07
Nodes (26): baseEnv, fakeBin, fresh(), fxCache, here, home, p1Records, writeTranscript() (+18 more)

### Community 30 - "guard-check.mjs"
Cohesion: 0.14
Nodes (30): adapterCfg(), adapterMs(), bank(), bankRoot(), canonInput(), canonTool(), CONFIG_PATH, detach() (+22 more)

### Community 31 - "guard-check.mjs"
Cohesion: 0.18
Nodes (34): weekBounds(), runProject(), stubFiles(), stubLogWrites(), stubSection(), clip(), contentText(), dayAt() (+26 more)

### Community 32 - "driver.mjs"
Cohesion: 0.11
Nodes (28): curateDir(), applyLists(), entryKind(), RUN_RE, runDate(), runFilesOrFlat(), collect(), curateFindingRows() (+20 more)

### Community 33 - "map.test.mjs"
Cohesion: 0.12
Nodes (28): run(), commandText(), runsCommand(), bashSearch(), claudeScan(), claudeSession(), isZeroHit(), opencodeScan() (+20 more)

### Community 34 - "feature/log-sweep.mjs"
Cohesion: 0.11
Nodes (23): clip80(), decisionKey(), DRAFT_SKIPS, isDraftLayer(), LEDGER_REL, MERGE_FIELDS, mergeDecisions(), norm() (+15 more)

### Community 35 - "commit.mjs"
Cohesion: 0.13
Nodes (32): failClass(), writeStatus(), BANK_JS, check(), extractStep(), failNoRun(), firstBad(), lines() (+24 more)

### Community 36 - "ledger.mjs"
Cohesion: 0.15
Nodes (24): run(), actionLedgerDir(), actionLedgerFile(), appendAction(), cleanLine(), cleanToken(), clipUtf8(), detectCli() (+16 more)

### Community 37 - "Skill Usage Tracking"
Cohesion: 0.16
Nodes (28): run(), agySessionsDir(), auditDir(), BG_LOG_FILE, BG_OFF_FILE, BG_SKIP_FILE, cacheRoot(), dbPath() (+20 more)

### Community 38 - "feature/context-check.mjs"
Cohesion: 0.14
Nodes (23): appendRows(), endsWithNewline(), historyPath(), ISO_WEEK_RE, lastEndedWeek(), lastSnapshotAt(), LEGACY_AUDIT_REL, migrateAudit() (+15 more)

### Community 39 - "Memory Bank ADRs"
Cohesion: 0.15
Nodes (30): appendComment(), DISPATCHER_LANES, formatComment(), ID_MAX, setCatchable(), setCause(), setHeaderField(), setIntent() (+22 more)

### Community 40 - "role-map.mjs"
Cohesion: 0.10
Nodes (22): checkRoleSections(), CHECK_DECL(), checkGuard(), DECL(), guard(), guardRaw(), inHome(), pluginFix() (+14 more)

### Community 41 - "feature/log-stub.mjs"
Cohesion: 0.12
Nodes (22): FIXTURE_NAME_RE, hasMatch(), input(), matchError(), matchGuard(), test, pathOf(), texts() (+14 more)

### Community 42 - "sections.mjs"
Cohesion: 0.14
Nodes (26): finish(), analyseSession(), k(), M(), main(), readMeta(), render(), resolve() (+18 more)

### Community 43 - "Item Sync State"
Cohesion: 0.15
Nodes (24): appendSignal(), clip(), DETAIL_MAX, pruneSignals(), readSignals(), shape(), sidSafe(), SIGNAL_EFFECTS (+16 more)

### Community 44 - "cfg"
Cohesion: 0.07
Nodes (29): adapters.md, agents/lead.md, onboard-agy-onto-the-bank-2026-11-24.md, role-session-context-spec.md, worker-sessions-get-subagent-context-2026-11-25.md, sessionstart-context-not-in-subagents.md, commands/brainstormer/SKILL.md, commands/dispatcher/SKILL.md (+21 more)

### Community 45 - "setup-helpers.mjs"
Cohesion: 0.13
Nodes (20): CHECK_FILE, byVersion(), eventsOf(), findGuard(), mine(), tally(), bank(), NOW (+12 more)

### Community 46 - "parse"
Cohesion: 0.09
Nodes (27): Agent: Implementer, Skill: Delegate to Subagent, Reference: Orchestrate Auto, Reference: Orchestrate Planning, Skill: Orchestrate SKILL.md, Judgment-Based Agent Roles, Auto Mode as Argument, Agent Isolation Hook (+19 more)

### Community 47 - "Cost"
Cohesion: 0.09
Nodes (22): listed, rawArgs, run(), agentIsolation(), ALIASES, COMMANDS, Opencode Adapter Integration, map/backlog-and-orchestrate.md (+14 more)

### Community 48 - "curate/bg.mjs"
Cohesion: 0.19
Nodes (26): readPstackVersion(), versionProblems(), agyPstackVersion(), checkScriptOf(), claudeConfigDir(), claudePstackEntry(), claudePstackMarketplace(), EXCLUDED_PLUGIN_STATE (+18 more)

### Community 49 - "feature/sync.mjs"
Cohesion: 0.09
Nodes (17): compute(), LAYERS, ROWS, compute(), DRAFT_LAYERS, reasonKey(), compute(), OK (+9 more)

### Community 50 - "fs.mjs"
Cohesion: 0.18
Nodes (22): isoWeek(), agyRows(), claudeRows(), claudeSessionRows(), opencodeRows(), projectOf(), projects, readMeta() (+14 more)

### Community 51 - "Bank (memory data repo)"
Cohesion: 0.14
Nodes (19): collect(), rowOf(), buildTranscriptLookup(), collect(), endedRunsForProject(), isPrMerge(), isRunEnd(), messageText() (+11 more)

### Community 52 - "entity/guard.mjs"
Cohesion: 0.10
Nodes (11): compute(), compute(), KINDS, ROWS, compute(), compute(), median(), percentile() (+3 more)

### Community 53 - "Memory: adapters"
Cohesion: 0.10
Nodes (24): Config Defaults (Timeouts and Windows), ADR 0033: Curate Trace and Signals, ADR 0043: Curate Pipeline Shape, Curate Pipeline Documentation, ADR 0033: Curate Trace and Signals, Curate Role Split Proposal (2026-10-24), Curate Failure Modes Audit, adapters.md (curate refs) (+16 more)

### Community 54 - "Repo Grep Overview"
Cohesion: 0.15
Nodes (19): CELLS, CLIS, declVersion(), EFFECTS, EVENTS, GUARD_BODY_MAX, GUARD_FILE, GUARD_ID_MAX (+11 more)

### Community 55 - "Bank Guard Checks"
Cohesion: 0.09
Nodes (24): Run State Entity Test Suite, Apply Test Suite, Archive Module, Archive Test Suite, Background Curate Module, Commit Stamp Test Suite, Commit Test Suite, Prep Module (+16 more)

### Community 56 - "Module Catalog Spec"
Cohesion: 0.20
Nodes (22): logOf(), archiveOne(), archiveProof(), arr(), combineByTarget(), exists(), fsyncDir(), hold() (+14 more)

### Community 57 - "feature/uninstall.mjs"
Cohesion: 0.15
Nodes (20): CLI_SET, CLIS, DISPATCH_REL, escRe(), isSepRow(), modelNames(), parseModels(), parseTable() (+12 more)

### Community 58 - "Curate Run Findings"
Cohesion: 0.13
Nodes (12): COLLECTORS, COMMON, HERE, ROOT, compute(), rowTokens(), MEASURES, cut() (+4 more)

### Community 59 - "Guard Dispatch"
Cohesion: 0.15
Nodes (21): 0041: Guards: definition, two effects, one declaration for every CLI, authored by hand, Consequences, Context, Decisions, Superseded, Guard engine overview (10-guard-engine.html), Proposal 2026-11-06: guard engine v2, CLI effect parity matrix (+13 more)

### Community 60 - "Coding Standards"
Cohesion: 0.17
Nodes (17): BY_LAYER, CURATE_RUN_V1, CURATE_RUN_V2, GUARD_V1, KIND_TABLE, missingPaths(), sampleRow(), bare() (+9 more)

### Community 61 - "pure.test.mjs"
Cohesion: 0.12
Nodes (13): invalidDate(), compute(), compute(), hasPreRemovalPiWeek(), CLEARED, compute(), NOW, OVERLAP_CUTOFF_EDGE (+5 more)

### Community 62 - "knowledge-notes-unread-90d.mjs"
Cohesion: 0.09
Nodes (22): 10. Session end, 1. Install, 2. Session start: main inject, 3. Session start: background jobs, 4. Subagent start, 5. Prompt submit, 6. Before tool, 7. After tool (+14 more)

### Community 63 - "guard-dispatch.test.mjs"
Cohesion: 0.21
Nodes (21): claudeCalls(), collectAgy(), collectClaude(), collectOpencode(), compareMeasure(), computeMeasures(), isoWeek(), JOIN_MS (+13 more)

### Community 64 - "testkit.mjs"
Cohesion: 0.13
Nodes (17): adapterCfg(), agyDir(), canonicalEvent(), configPath, denyOf(), findTranscript(), HANDLERS, hasUserInput() (+9 more)

### Community 65 - "curate-accept-share.mjs"
Cohesion: 0.11
Nodes (6): CLASSES, KINDS, compute(), emitScope(), UNWANTED, DAY_MS

### Community 66 - "guard-reply.mjs"
Cohesion: 0.11
Nodes (13): envOf(), fakeGh(), MERGED, RUNNER, setup(), SHARED_BANK, SHARED_BIN, SHARED_CD (+5 more)

### Community 67 - "guard-dispatch.mjs"
Cohesion: 0.12
Nodes (16): Curate Commit Module, 0035: Stub signals carry tool error text; session log uses a fixed template, Consequences, Context, Decision, Rejected options, 0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs, Curate Background Runs (+8 more)

### Community 68 - "Luna Bank Framework Map"
Cohesion: 0.10
Nodes (21): CLAUDE.md, context-check, Exit Code Conventions, git-guard, Guard Dispatcher, Hook Commands (log-stub, context-check, git-guard, log-sweep), log-stub, PostToolUse Hook Event (+13 more)

### Community 69 - "gate.test.mjs"
Cohesion: 0.22
Nodes (16): run(), AGY_HOOK_KEY, agyHooksFile(), agyHookSpec(), DRY, pointsTo(), removeAgyHooks(), removeAgyLinks() (+8 more)

### Community 70 - "backlog-sync.test.mjs"
Cohesion: 0.17
Nodes (13): CLEAN_TYPE_SET, compute(), CLEAN_TYPE_SET, compute(), CLEAN_TYPES, hasPreRemovalPiMonth(), month(), parseCleanTokens() (+5 more)

### Community 71 - "Steps"
Cohesion: 0.12
Nodes (20): Map Skill (commands/map/SKILL.md), ADR 0044: Code Index Layering, docs/goals.md, Repository Map (docs/map.md), Graphify Policy (docs/policies/graphify.md), Asking, Code index: how this code space is indexed and asked, Code Index Spec (+12 more)

### Community 72 - "run-state.mjs"
Cohesion: 0.15
Nodes (16): BAND, buildSpec(), catalog(), cut(), drift(), LAYERS, REPO, role() (+8 more)

### Community 73 - "audit-history.mjs"
Cohesion: 0.17
Nodes (16): run(), claimedBy(), claimedItem(), KINDS, ARG, GIT, gitGuard(), verb() (+8 more)

### Community 74 - "commit.mjs"
Cohesion: 0.12
Nodes (19): Ledger Entity Test Suite, Driver Test Suite, Inputs Test Suite, Repair Test Suite, Repo Grep Test Suite, Runner Test Suite, Validate Test Suite, Verify Test Suite (+11 more)

### Community 75 - "measure-run.mjs"
Cohesion: 0.15
Nodes (10): stubToolErrors(), compute(), ROWS, compute(), compute(), share(), compute(), CATEGORIES (+2 more)

### Community 76 - "cache.mjs"
Cohesion: 0.25
Nodes (17): answer(), CHECK(), dispatch(), dlog(), fail(), fireOf(), flow(), isObj() (+9 more)

### Community 77 - "feature/skill-use.mjs"
Cohesion: 0.21
Nodes (18): claudeSessions(), applies(), chunkLines(), claudeRecords(), cmdText(), idOf(), isNoiseContent(), isNoiseText() (+10 more)

### Community 78 - "test-select.mjs"
Cohesion: 0.11
Nodes (19): Audit instruments, bank-memory / Every platform, bank-memory / Followed, bank-memory / Right requirement, bank-memory / Used, curate / Reliable, curate / Survives, History rows (+11 more)

### Community 79 - "Audit framework spec"
Cohesion: 0.17
Nodes (13): BG_FORMS, run(), run(), args2(), curateBg(), GATE_SKIP_NOTICE, httpPing(), noteSkip() (+5 more)

### Community 80 - "Ollama Embeddings Decision"
Cohesion: 0.17
Nodes (14): run(), args, BANK, bodyCache, guide(), GUIDE_BUILD_ARGS, GUIDE_TYPES, guideBuild() (+6 more)

### Community 81 - "skill-use.test.mjs"
Cohesion: 0.16
Nodes (13): MOMENT_OF, composeReply(), DEFAULT, eventOf(), keep(), line(), NONE, plain() (+5 more)

### Community 82 - "Audit framework spec"
Cohesion: 0.20
Nodes (17): agyDir(), applies(), decodeArg(), decodeArgs(), extractUserText(), idOf(), lastCreatedAt(), logsTranscript() (+9 more)

### Community 83 - "capture-measure.mjs"
Cohesion: 0.15
Nodes (18): 0044: Code-index layering, 0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand, ADR 0032: Memory Bank layers, ADR 0039: work layer derived states, docs/spec/code-index/README.md (code-index spec), Context, Decisions, docs/map.md (orientation layer) (+10 more)

### Community 84 - "bank-use.test.mjs"
Cohesion: 0.16
Nodes (17): check-playbooks.mjs, figure-it-out playbook, Intake and playbook choice, Interfaces, Lead, Orchestrate, poteto-mode, project playbooks (+9 more)

### Community 85 - "inputs.mjs"
Cohesion: 0.24
Nodes (14): run(), firstLine(), GIT_ENV, pushBank(), runGit(), secretIn(), secretOf(), snapshotBank() (+6 more)

### Community 86 - "Curate Pipeline Design"
Cohesion: 0.20
Nodes (16): readProjectItems(), ISO_WEEK_RE, MONTH_RE, buildMeasureComparison(), classifyChangeType(), CODE_PREFIXES, computeSessionCosts(), findCitingFixItems() (+8 more)

### Community 87 - "bank-use.test.mjs"
Cohesion: 0.12
Nodes (9): NOW, POST, ROWS, V1, NOW, POST, ROWS, V1 (+1 more)

### Community 88 - "protocol.md"
Cohesion: 0.12
Nodes (12): perPlatformSessions(), AGY_UNK, GAPS, NOW, POST, ROWS, tok, GAPS (+4 more)

### Community 89 - "capture-measure.mjs"
Cohesion: 0.14
Nodes (12): addGuard(), AFTER, BLOCK, ev(), go(), NOW, PROMPT, scoped() (+4 more)

### Community 90 - "bank-use.test.mjs"
Cohesion: 0.12
Nodes (17): 10. Check, 2. Context switch, 6. Stub and sweep, 7. Recent, 8. Search, 9. Sync, Bank layout, Code versus intent (+9 more)

### Community 91 - "Bank (memory data repo)"
Cohesion: 0.14
Nodes (15): Adapter (host-to-bank event mapper), Close Agy Adapter Gaps Backlog, Context Injection, Bank Goals, Bank Map, Hook Standards Policy, Agent Isolation Hook Proposal, CLI Effect Parity Matrix (+7 more)

### Community 92 - "measures.mjs"
Cohesion: 0.26
Nodes (14): run(), addVerb(), entryPath(), handoffMain(), HEADER, listVerb(), lockOpts(), oneLine() (+6 more)

### Community 93 - "dependency-install.mjs"
Cohesion: 0.27
Nodes (16): causeWarning(), claimKey(), claimPath(), closeItem(), linkOf(), linkText(), ownerOf(), withItemLock() (+8 more)

### Community 94 - "audit-bank-scan.mjs"
Cohesion: 0.17
Nodes (12): any(), bank, env, FAILED_COOLDOWN_MS, logs(), logsOn(), mkrun(), readyRun() (+4 more)

### Community 95 - "Code index: how this code space is indexed and asked"
Cohesion: 0.12
Nodes (16): 2. Dispatcher entry, 3. Target and decide, 5. Record signals, 6. Read: list, show, absence, Code versus intent, Interfaces, Invariants, Memory: guards (+8 more)

### Community 96 - "Dispatch Timeout Guards"
Cohesion: 0.24
Nodes (14): main(), parseArgs(), runNodeTest(), buildImportGraph(), changedFilesFromGit(), collectRepoFiles(), isCodeFile(), isDocsFile() (+6 more)

### Community 97 - "isoWeek"
Cohesion: 0.34
Nodes (14): closedTargets(), deriveLane(), doneChecker(), intentOf(), isOpen(), items(), mutateItem(), okId() (+6 more)

### Community 98 - "guard-limits.mjs"
Cohesion: 0.14
Nodes (11): agyDir, claudeDir, NOW, NOW_ISO, opencodeDbPath, PAST, PAST_WEEK, put (+3 more)

### Community 99 - "cfg"
Cohesion: 0.19
Nodes (14): Claude CLI, docs/reference/eval-pilot-design.md, Budget tuning, eval/curate-roles/, Memory: eval, eval/questions.mjs, eval/README.md, Reference (+6 more)

### Community 100 - "GitHub PR Utilities"
Cohesion: 0.13
Nodes (15): 0. Invoke, mode and Entry gate, 1. Decide, 2. Split, 2a. Item and worktree, 2b. Find plan and 2c. Tier, 2d. Plan (complex), 2e. Plan check and split, 2f. Resume and 2g. Fresh split (+7 more)

### Community 101 - "guard-block-fires-per-session.mjs"
Cohesion: 0.20
Nodes (12): canStartRegex(), checkAddedComments(), HASH_EXTS, hasShebang(), isAllowedComment(), JS_EXTS, parseDiff(), REGEX_PREV_KEYWORDS (+4 more)

### Community 102 - "guard-inject-fires-per-session.mjs"
Cohesion: 0.15
Nodes (13): Orchestrate SKILL.md, Audit Measures System, Curate Rows (curate-end, curate-run v3), Judge Instruments (J1-J12), Platform Classification, Orchestrate vs Pstack Rater Brief, Recount Scripts (D/ directory), Session Cost Rows (+5 more)

### Community 103 - "parse"
Cohesion: 0.24
Nodes (13): agent-skills/utility/project-standard/SKILL.md, docs/goals.md, docs/policies/design-standards.md, docs/spec/audit/README.md, Design review, Diagnosis, Eval, How the activities connect (+5 more)

### Community 104 - "0032-memory-bank.md"
Cohesion: 0.14
Nodes (14): ADR 0032: Memory Bank, ADR 0041: Guards Definition and Engine, Goals Document, Audit Spec, Guards Spec, Eval README (Baseline), bank-memory, Component: adapters (+6 more)

### Community 105 - "Quality"
Cohesion: 0.14
Nodes (14): Audit framework spec, Automation, Charter proposals: ground truth and out of scope, Cost, Owner decisions, Piece 1: the standard, Piece 2: the audit set, Piece 3: the recorders (+6 more)

### Community 106 - "Config Loading"
Cohesion: 0.30
Nodes (12): burn(), dbBurn(), decodeGeneration(), DEFAULT_DIR, genBlob(), main(), render(), tagged() (+4 more)

### Community 107 - "checkParity"
Cohesion: 0.19
Nodes (13): agy adapter, docs/reports/2026-11-25-agy-adapter-audit-report.md, BANK_DUMP_EVENTS, BANK_FRAMEWORK, bank setup (writes luna-bank hook entry), bank uninstall (removes luna-bank hook entry), bank:work/luna-bank-framework/backlog/close-agy-adapter-gaps.md, ~/.gemini/config/hooks.json (+5 more)

### Community 108 - "report.mjs"
Cohesion: 0.23
Nodes (12): run(), bdir(), doneItems(), doneParents(), itemIntent(), itemPath(), resolveItemId(), backlogCmd() (+4 more)

### Community 109 - "Adapter Command Parity"
Cohesion: 0.27
Nodes (11): judgeDir(), shiftWeek(), judges(), judgeMain(), mapPool(), parseArgs(), parseJudgeOutput(), runAgy() (+3 more)

### Community 110 - "Component Architecture Map"
Cohesion: 0.15
Nodes (8): collect(), claudeDir, NOW, NOW_ISO, opencodeDbPath, PAST, PAST_WEEK, put

### Community 111 - "cmd/guard.mjs"
Cohesion: 0.15
Nodes (5): CLEAN, ROWS, CLEAN, ROWS, perRunFindings()

### Community 112 - "walkFiles"
Cohesion: 0.18
Nodes (8): bank, cache, chainFx(), env, lockDir, mkready(), reset(), skipFile

### Community 113 - "graphFrom"
Cohesion: 0.15
Nodes (13): Appendix: judge prompts, J10 Captured: repeat after curation, J11 Used: which items applied, J12 Valuable: answer meets the item, J1 Verified: PR body facts, J2 No bugs from the process: catchable fix, J3 Consistency: run kind, J4 No repeated mistakes: recurrence (+5 more)

### Community 114 - "0032: One memory bank, shared by all projects and CLIs, curated manually"
Cohesion: 0.18
Nodes (10): BANK_CLI, EVENTS, fail(), file, o, once(), parseArgs(), ROOT (+2 more)

### Community 115 - "pstackSheetsStep"
Cohesion: 0.24
Nodes (12): backlogItemOf(), bankFile(), bodyOf(), firstBlockedReason(), git(), indexFiles(), safe(), stampOf() (+4 more)

### Community 116 - "walkFiles"
Cohesion: 0.27
Nodes (9): FOREVER, GROUPING, loadKinds(), missingFields(), pick(), project(), runMeasure(), runMeasures() (+1 more)

### Community 117 - "0033: Curate keeps a trace of every candidate and reads mechanical session signals"
Cohesion: 0.18
Nodes (4): loadJudgePrompts(), SPEC_PATH, makeStubAgy(), makeStubGh()

### Community 118 - "0035: Stub signals carry tool error text; session log uses a fixed template"
Cohesion: 0.23
Nodes (9): fakeBin, iso(), measure(), measureBank(), mkBank(), put(), rows(), runDir() (+1 more)

### Community 119 - "0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand"
Cohesion: 0.26
Nodes (9): grepRepo(), makeRun(), nextRun(), realTool(), repoBank(), setOverview(), SHARED_BANK, shimPath() (+1 more)

### Community 120 - "bank-memory"
Cohesion: 0.27
Nodes (7): cmp(), HEADER, listLines(), main(), rowOf(), rowsOf(), NOW

### Community 121 - "Memory: eval"
Cohesion: 0.15
Nodes (11): 0032: One memory bank, shared by all projects and CLIs, curated manually, Amendment (2026-11-08): background curate, Consequences, Context, Decision, Rejected options, 0036: Ollama as an optional external tool for note embeddings, Alternatives considered (+3 more)

### Community 122 - "0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand"
Cohesion: 0.17
Nodes (10): 0034: Backlog of plain files in the bank replaces state.md and branch states, Consequences, Context, Decision, Rejected options, 0039: Work layer: links mean ownership, item state is derived, Consequences, Context (+2 more)

### Community 123 - "0035: Stub signals carry tool error text; session log uses a fixed template"
Cohesion: 0.24
Nodes (12): Backlog and Orchestration (map section), ADR 0034: backlog replaces state, Agent isolation copy (.claude/worktrees/agent-<id>), Backlog item system (lanes, claims, comments, idle tiers), bin/feature/backlog-sync.mjs, bank setup (pstackSheetsStep, pstackAgyStep), docs/map.md (router), Item worktree (.worktrees/<slug>-<MMDD>) (+4 more)

### Community 124 - "0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand"
Cohesion: 0.20
Nodes (12): ADR 0033: Curate Trace and Signals, ADR 0034: Backlog Replaces State, ADR 0035: Session Error Signals, ADR 0036: Ollama Embeddings, ADR 0037: Layer Membership Definitions, ADR 0039: Work Layer Derived States, ADR 0040: Rule/Skill Boundary, Curator Spec (+4 more)

### Community 125 - "0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand"
Cohesion: 0.23
Nodes (12): pstack/bank.md, Dispatcher, Handoff step, Item worktree, Orca Claude lead, Pull request step, Ready backlog item, Session log (+4 more)

### Community 126 - "bank-memory"
Cohesion: 0.20
Nodes (10): opencode Adapter (bank.js), bank.mjs CLI Entry, 0038: pi coding agent support via a user-level bank extension, Alternatives considered, Consequences, Context, Decision, pi Event Mapping (+2 more)

### Community 127 - "Memory: eval"
Cohesion: 0.27
Nodes (11): agent-skills/audit/audit-knowledge/SKILL.md, Audit spec, docs/goals.md, docs/proposals/2026-11-16-audit-snapshot-topic-measures.md, Audit instruments, Bar, Step 1: Collect a snapshot, Step 3: Judge and record an audit (+3 more)

### Community 128 - "cmd/agent-isolation.mjs"
Cohesion: 0.42
Nodes (8): DEPENDENCY_SKILLS, fetchSkill(), validateSkillContent(), download(), entry(), inspectExisting(), installDependencySkills(), writeSkill()

### Community 129 - "fakeGroup"
Cohesion: 0.33
Nodes (9): AGENT_ROLE_GROUP, compute(), hasNamedRole(), isRootRow(), mapAgentToGroup(), normalizeRole(), resolveItem(), roleGroupOf() (+1 more)

### Community 130 - "color.mjs"
Cohesion: 0.44
Nodes (11): computeRefs(), migrateTrash(), move(), perBankTrash(), purgeKind(), purgeTrash(), restore(), server (+3 more)

### Community 131 - "work layer (task and session state)"
Cohesion: 0.25
Nodes (11): 0045: Orchestrator picks per-unit effort, DEFAULT: bank backlog comment recording each effort choice, Proposal 2026-11-23-orchestrator-picks-model-tier.md, bin/entity/pstack-models.mjs lint, Opencode default variant (bare provider/model), Proposal 2026-11-22-orca-dispatch-design-proposal.md (line 32 effort clause, reversed), Per-unit effort selection starting from default effort medium, poteto-mode SKILL.md ('Match the model to the job') (+3 more)

### Community 132 - ".exec"
Cohesion: 0.20
Nodes (11): docs/overview/11-backlog-orchestrate.html, Orca dispatch design proposal (2026-11-22), Orchestrator picks model tier proposal (2026-11-23), Specs as behaviour contracts proposal (2026-11-23), ADR 0042 orchestrate one-item loop, ADR 0045 orchestrator picks per-unit effort, docs/goals.md, pstack/models.md (+3 more)

### Community 133 - "report.mjs"
Cohesion: 0.27
Nodes (9): graphify rules, docs/spec/code-index/README.md, graphify-out/graph.json, CODE_DIRS, codeChangedSince(), git(), gitRepoState(), isGraphFresh() (+1 more)

### Community 134 - "sessions-per-week.mjs"
Cohesion: 0.24
Nodes (10): agents/dumbee.md, agents/researcher.md, agents/reviewer.md, agents/thinker.md, agents/implementer.md, Implement step, Independent review, Invariants (+2 more)

### Community 135 - "Audit Measures System"
Cohesion: 0.20
Nodes (8): NOW, NOW_ISO, OLDER_DATE, OLDER_ISO, OLDER_WEEK, PAST_DATE, PAST_ISO, PAST_WEEK

### Community 136 - "post-checkout"
Cohesion: 0.20
Nodes (4): NOW, NOW, perPlatform(), NOW

### Community 137 - "cmd/guard.mjs"
Cohesion: 0.20
Nodes (5): cliEnv(), NOW, NOW2, SEEN_MAX, T

### Community 138 - "search-index.test.mjs"
Cohesion: 0.24
Nodes (7): claudeMatches(), LSOF_ENV, put, rmBg(), runNode(), sessionStartCmds(), settle()

### Community 139 - "One Item Per Run"
Cohesion: 0.20
Nodes (10): docs/spec/memory/README.md, agent-isolation hook, Backlog lane, bank backlog, Dispatch, git-guard hook, Orca, orchestration skill (+2 more)

### Community 140 - "0032: One memory bank, shared by all projects and CLIs, curated manually"
Cohesion: 0.33
Nodes (8): compareRatchet(), DEFAULT_RATCHET, formatTable(), main(), parseStrictErrors(), REPO_ROOT, runTsc(), LAYERS

### Community 141 - "0036: Ollama as an optional external tool for note embeddings"
Cohesion: 0.20
Nodes (9): compilerOptions, allowJs, checkJs, module, moduleResolution, noEmit, strict, target (+1 more)

### Community 142 - "0040: Rule/skill boundary as retrieval reachability"
Cohesion: 0.39
Nodes (8): file(), groupNames(), isOff(), offSet(), setOff(), SUBAGENT_SWITCHABLE, SWITCHABLE, contextState()

### Community 143 - "0041: Guards: definition, two effects, one declaration for every CLI, authored by hand"
Cohesion: 0.42
Nodes (6): claim(), DISPATCH_TIMEOUT_MS(), marker(), safe(), unclaimed(), withDeadline()

### Community 144 - "Prompt-change testing ladder"
Cohesion: 0.42
Nodes (8): estimateCost(), parseDirectory(), priceFor(), priceTable(), readSummaries(), readTranscript(), sessionUsage(), topModel()

### Community 145 - "post-merge"
Cohesion: 0.22
Nodes (9): map/hooks-and-sessions.md, PostToolUse (Claude Code hook), PreCompact (Claude Code hook), PreToolUse (Claude Code hook), SessionEnd (Claude Code hook), SessionStart (Claude Code hook), Stop (Claude Code hook), SubagentStart (Claude Code hook) (+1 more)

### Community 146 - "pstackSheetsStep"
Cohesion: 0.22
Nodes (9): bank-memory / Faster, bank-memory / Lean context, bank-memory / Worth its context, Cost, curate / Cost per kept item, curate / Valuable, orchestrate / Lean process, orchestrate / Lower cost at kept quality (+1 more)

### Community 147 - "walkFiles"
Cohesion: 0.22
Nodes (6): GRAPHIFY_FRESH, initGitRepo(), POST_CHECKOUT, POST_MERGE, ROOT, ZEROS

### Community 148 - "Bank UI Documentation"
Cohesion: 0.29
Nodes (8): audit snapshot command, backlog sync command, bank context command, curate-bg command, log-sweep command, Orca launch (ORCA_AGENT_LAUNCH), SessionStart (agy event), skills-sync command

### Community 149 - "0033: Curate keeps a trace of every candidate and reads mechanical session signals"
Cohesion: 0.25
Nodes (8): context-check command, git-guard command, guard run command, PostToolUse (agy event), PreInvocation (agy event), PreToolUse (agy event), Stop (agy event), sync command

### Community 150 - "0035: Stub signals carry tool error text; session log uses a fixed template"
Cohesion: 0.39
Nodes (6): run(), runReport(), line(), newest(), report(), reportMain()

### Community 151 - "0037: Layer membership defined by intrinsic properties, priced by load cost"
Cohesion: 0.25
Nodes (6): cacheHit(), GAPS, NOW, POST, ROWS, tok

### Community 152 - "cmd/agent-isolation.mjs"
Cohesion: 0.36
Nodes (5): fakeGh(), put, setPrefix(), SHARED_BANK, syncSetup()

### Community 153 - "walkFiles"
Cohesion: 0.25
Nodes (5): CODE, KEPT, NEAR, OUT, S

### Community 154 - "Layer Architecture (cmd → feature → entity → infra → source)"
Cohesion: 0.25
Nodes (8): ADR 0032: One memory bank, shared by all projects and CLIs, curated manually, ADR 0033: Curate keeps a trace of every candidate and reads mechanical session signals, ADR 0034: Backlog of plain files in the bank replaces state.md and branch states, ADR 0035: Stub signals carry tool error text; session log uses a fixed template, ADR 0037: Layer membership defined by intrinsic properties, priced by load cost, ADR 0039: Work layer: links mean ownership, item state is derived, ADR 0040: Rule/skill boundary as retrieval reachability, ADR 0041: Guards: definition, two effects, one declaration for every CLI, authored by hand

### Community 155 - "0042: Orchestrate: one item per run, tiered planning, auto as a mode"
Cohesion: 0.25
Nodes (8): Project Index, ADR 0045: Orchestrator Picks Per-Unit Effort, Orchestrate Spec, How to read it, Not indexed yet, orchestrate, Parts, Project index

### Community 156 - "Subagent"
Cohesion: 0.33
Nodes (3): BANK_MJS, spawnBankBg(), BANK_MJS

### Community 157 - "layerOf"
Cohesion: 0.29
Nodes (7): Automation, bank-memory / Knowledge measures (snapshot history), curate / Captured, curate / Good drafts, orchestrate / Autonomy, orchestrate / Flexibility, orchestrate / High confidence

### Community 159 - "0040: Rule/skill boundary as retrieval reachability"
Cohesion: 0.53
Nodes (5): guardRun(), parseRun(), readHookJson(), run(), SUBS

### Community 160 - "post-merge"
Cohesion: 0.33
Nodes (6): Brief Design (Verbatim Decisions + Line Ranges), One Item Per Run, Verify After Every Call, Worktree Isolation, Proposal: Orchestrate Briefs, Proposal: Orchestrate One Item

### Community 161 - "claude.test.mjs"
Cohesion: 0.33
Nodes (5): 0040: Rule/skill boundary as retrieval reachability, Consequences, Context, Decision, Rejected options

### Community 163 - "0033: Curate keeps a trace of every candidate and reads mechanical session signals"
Cohesion: 0.33
Nodes (5): CASES, caught, EXPECTED_PROPS, missed, root

### Community 164 - "0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs"
Cohesion: 0.40
Nodes (5): CLAUDE.md, pstack/orca.md, agy worker, DEFAULT: comment, Merge approval step

### Community 165 - "color.mjs"
Cohesion: 0.40
Nodes (5): Dashboard Cards (Bank Check + Session Context), Guards View, Kanban Board, Trash System, Bank UI Documentation

### Community 166 - "0033: Curate keeps a trace of every candidate and reads mechanical session signals"
Cohesion: 0.40
Nodes (5): 0033: Curate keeps a trace of every candidate and reads mechanical session signals, Consequences, Context, Decision, Rejected options

### Community 167 - "session-cost.mjs"
Cohesion: 0.40
Nodes (5): 0037: Layer membership defined by intrinsic properties, priced by load cost, Consequences, Context, Decision, Rejected options

### Community 168 - "Layer Architecture (cmd → feature → entity → infra → source)"
Cohesion: 0.83
Nodes (3): collect(), freshRows(), id()

### Community 169 - "0042: Orchestrate: one item per run, tiered planning, auto as a mode"
Cohesion: 0.50
Nodes (4): Layer Architecture (cmd → feature → entity → infra → source), Code Architecture Documentation, docs/policies/coding-standards.md, Code Architecture Proposal (2026-10-31)

### Community 170 - "0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs"
Cohesion: 0.50
Nodes (4): 0042: Orchestrate: one item per run, tiered planning, auto as a mode, Context, Decisions, Superseded

### Community 171 - "Subagent"
Cohesion: 0.67
Nodes (3): Background Curate Run State, Curate Pipeline (prep → extract → validate → grep → inputs → write/draft → verify → apply → commit), Writer Manifest Schema

### Community 172 - "post-commit"
Cohesion: 0.67
Nodes (3): Bank guard no-nested-subagent, Bank guard tool-cap-block, Subagent

## Ambiguous Edges - Review These
- `Orca dispatch design proposal (2026-11-22)` → `pstack/models.md`  [AMBIGUOUS]
  docs/spec/orchestrate/README.md · relation: conceptually_related_to
- `post-checkout Hook (hooks/git/post-checkout)` → `ADR 0044: Code Index Layering`  [AMBIGUOUS]
  docs/spec/code-index/README.md · relation: references

## Knowledge Gaps
- **231 isolated node(s):** `../../bin/y.mjs`, `../registry.mjs`, `ADR-0034`, `Curate Rows (curate-end, curate-run v3)`, `Shared Populations (PRs, Transcripts, Logs, Stubs)` (+226 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1162 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **10 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `cfg()` connect `guard-check.mjs` to `cmd/agent-isolation.mjs`, `session-analysis.mjs`, `session-audit.mjs`, `color.mjs`, `feature/setup.mjs`, `ref_node_path`, `feature/search.mjs`, `audit-history.mjs`, `Findings Data Schema`, `commit.mjs`, `feature/check.mjs`, `0041: Guards: definition, two effects, one declaration for every CLI, authored by hand`, `feature/context.mjs`, `Prompt-change testing ladder`, `verify.mjs`, `prep.mjs`, `Ledger Lock Testing`, `driver.mjs`, `feature/backlog.mjs`, `curate/bg.mjs`, `Subagent`, `map.test.mjs`, `feature/log-sweep.mjs`, `commit.mjs`, `ledger.mjs`, `Skill Usage Tracking`, `feature/context-check.mjs`, `Memory Bank ADRs`, `feature/log-stub.mjs`, `sections.mjs`, `Item Sync State`, `curate/bg.mjs`, `Bank (memory data repo)`, `guard-dispatch.test.mjs`, `curate-accept-share.mjs`, `audit-history.mjs`, `cache.mjs`, `feature/skill-use.mjs`, `Audit framework spec`, `Ollama Embeddings Decision`, `Audit framework spec`, `inputs.mjs`, `measures.mjs`, `Dispatch Timeout Guards`, `report.mjs`, `Adapter Command Parity`, `pstackSheetsStep`, `0033: Curate keeps a trace of every candidate and reads mechanical session signals`?**
  _High betweenness centrality (0.057) - this node is a cross-community bridge._
- **Are the 4 inferred relationships involving `tmp()` (e.g. with `bank-guards.test.mjs` and `bank-lifecycle.test.mjs`) actually correct?**
  _`tmp()` has 4 INFERRED edges - model-reasoned connections that need verification._
- **What connects `../../bin/y.mjs`, `../registry.mjs`, `ADR-0034` to the rest of the system?**
  _231 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `feature/setup.mjs` be split into smaller, more focused modules?**
  _Cohesion score 0.079890560875513 - nodes in this community are weakly interconnected._
- **Why does `Orchestrate` connect `bank-use.test.mjs` to `session-analysis.mjs`, `.exec`, `0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs`, `sessions-per-week.mjs`, `session-audit.mjs`, `GitHub PR Utilities`, `One Item Per Run`, `cmd/agent-isolation.mjs`, `Guard Dispatch`, `0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand`?**
  _High betweenness centrality (0.050) - this node is a cross-community bridge._

### Low-confidence Hints
_AMBIGUOUS edges — the extractor was unsure. Verify before acting on these._

- **What is the exact relationship between `Orca dispatch design proposal (2026-11-22)` and `pstack/models.md`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._
- **What is the exact relationship between `post-checkout Hook (hooks/git/post-checkout)` and `ADR 0044: Code Index Layering`?**
  _Edge tagged AMBIGUOUS (relation: references) - confidence is low._