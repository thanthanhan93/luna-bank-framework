# Graph Report - luna-bank-framework  (2026-12-03)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 4135 nodes · 13165 edges · 185 communities (172 shown, 13 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 378 edges (avg confidence: 0.89)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `371c7820`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- feature/setup.mjs
- session-analysis.mjs
- session-audit.mjs
- tmp
- feature/check.mjs
- g
- session-audit.mjs
- feature/search.mjs
- audit-history.mjs
- serve.mjs
- run.mjs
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
- entity/guard.mjs
- driver.mjs
- feature/backlog.mjs
- session-analysis.mjs
- curate/bg.mjs
- serve.mjs
- role-map.mjs
- judge-populations.mjs
- driver.mjs
- map.test.mjs
- feature/log-sweep.mjs
- contract.test.mjs
- ledger.mjs
- cache.mjs
- feature/context-check.mjs
- Memory Bank ADRs
- ask-gemini.mjs
- feature/log-stub.mjs
- sections.mjs
- measure-kit.mjs
- cfg
- setup-helpers.mjs
- parse
- Cost
- curate/bg.mjs
- feature/sync.mjs
- fs.mjs
- share
- latestPer
- Memory: adapters
- Repo Grep Overview
- Bank Guard Checks
- Module Catalog Spec
- feature/uninstall.mjs
- Curate Run Findings
- Guard Dispatch
- Coding Standards
- pure.test.mjs
- Memory: role session context Specification
- feature/log-sweep.mjs
- testkit.mjs
- audit-history.mjs
- guard-reply.mjs
- parse
- archive.mjs
- gate.test.mjs
- backlog-sync.test.mjs
- Steps
- pstack-models.mjs
- audit-history.mjs
- commit.mjs
- runAskGemini
- cache.mjs
- feature/skill-use.mjs
- test-select.mjs
- Audit framework spec
- Ollama Embeddings Decision
- skill-use.test.mjs
- Code index: how this code space is indexed and asked
- capture-measure.mjs
- bank-use.test.mjs
- inputs.mjs
- Curate Pipeline Design
- bank-use.test.mjs
- protocol.md
- audit-session-cost.mjs
- repo-grep.mjs
- Bank (memory data repo)
- 0044: Code-index layering
- dependency-install.mjs
- audit-bank-scan.mjs
- Code index: how this code space is indexed and asked
- Dispatch Timeout Guards
- isoWeek
- adapters.md
- cfg
- GitHub PR Utilities
- guard-block-fires-per-session.mjs
- feature/skill-use.mjs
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
- Quality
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
- judge.test.mjs
- fakeGroup
- color.mjs
- work layer (task and session state)
- .exec
- report.mjs
- 0038-pi-coding-agent-adapter.md
- Audit Measures System
- audit-bank-scan.mjs
- cmd/guard.mjs
- search-index.test.mjs
- sync-commit.test.mjs
- 0045: Orchestrator picks per-unit effort
- 0036: Ollama as an optional external tool for note embeddings
- 0040: Rule/skill boundary as retrieval reachability
- 0041: Guards: definition, two effects, one declaration for every CLI, authored by hand
- schema.mjs
- guard-sessions.test.mjs
- pstackSheetsStep
- walkFiles
- Bank UI Documentation
- feature/backlog.test.mjs
- guard-limits.mjs
- 0037: Layer membership defined by intrinsic properties, priced by load cost
- cmd/agent-isolation.mjs
- Cost
- Steps
- Subagent
- guard-list.mjs
- ADR 0032: One memory bank, shared by all projects and CLIs, curated manually
- instruments.md
- Audit Measures System
- Automation
- Bank UI Documentation
- 0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs
- color.mjs
- Bank Storage Layout
- One Item Per Run
- 0040: Rule/skill boundary as retrieval reachability
- Audit Working Directory (A/ and /tmp/)
- ADR 0036: Ollama as an optional external tool for note embeddings
- mermaid-theme.js
- Bank UI Documentation
- 0033: Curate keeps a trace of every candidate and reads mechanical session signals
- 0042: Orchestrate: one item per run, tiered planning, auto as a mode
- 0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs
- 0042: Orchestrate: one item per run, tiered planning, auto as a mode
- color.mjs
- post-commit
- ADR 0036: Ollama as an optional external tool for note embeddings
- Component Map

## God Nodes (most connected - your core abstractions)
1. `cfg()` - 198 edges
2. `tmp()` - 187 edges
3. `runFiles()` - 115 edges
4. `today()` - 82 edges
5. `BANK` - 67 edges
6. `readJson()` - 64 edges
7. `isoWeek()` - 61 edges
8. `checkData()` - 54 edges
9. `g()` - 50 edges
10. `parse()` - 49 edges

## Surprising Connections (you probably didn't know these)
- `5. Session log and close` --references--> `closeLogFile()`  [INFERRED]
  docs/spec/memory/README.md → bin/entity/log.mjs
- `Decisions` --references--> `pairUnits()`  [INFERRED]
  docs/adr/0043-curate-pipeline-shape.md → bin/feature/curate/sections.mjs
- `Start here by task` --references--> `recent()`  [INFERRED]
  docs/map.md → bin/feature/recent.mjs
- `Judge instrument` --references--> `join9()`  [INFERRED]
  docs/spec/audit/instruments.md → tools/session-analysis/router.mjs
- `orchestrate / Lower cost at kept quality` --references--> `join9()`  [INFERRED]
  docs/spec/audit/instruments.md → tools/session-analysis/router.mjs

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

## Communities (185 total, 13 thin omitted)

### Community 0 - "feature/setup.mjs"
Cohesion: 0.04
Nodes (35): child(), FILE_LINES_MAX, MOD, why(), inBank(), inBank(), NOW, collect() (+27 more)

### Community 1 - "session-analysis.mjs"
Cohesion: 0.06
Nodes (81): adapterCfg(), adapterMs(), bank(), bankRoot(), canonInput(), canonTool(), CONFIG_PATH, detach() (+73 more)

### Community 2 - "session-audit.mjs"
Cohesion: 0.08
Nodes (63): noMatch(), ok(), P(), daysAgo(), R(), ageText(), today(), z() (+55 more)

### Community 3 - "tmp"
Cohesion: 0.07
Nodes (56): runFiles(), mkrun(), movePre(), rj(), staged(), units(), apNoSha(), applyJson() (+48 more)

### Community 4 - "feature/check.mjs"
Cohesion: 0.04
Nodes (52): baseEnv, fakeBin, fresh(), fxCache, here, home, p1Records, writeTranscript() (+44 more)

### Community 5 - "g"
Cohesion: 0.08
Nodes (60): RELOAD, run(), ruleItems(), rulesDir(), rulesOf(), rulesRoot(), ARCHIVE_SKILLS_DIR, CLAUDE_SKILLS_REL (+52 more)

### Community 6 - "session-audit.mjs"
Cohesion: 0.05
Nodes (67): CLI_SET, CLIS, DISPATCH_REL, escRe(), isSepRow(), modelNames(), parseModels(), parseTable() (+59 more)

### Community 7 - "feature/search.mjs"
Cohesion: 0.08
Nodes (58): run(), run(), file(), groupNames(), isOff(), offSet(), setOff(), SUBAGENT_SWITCHABLE (+50 more)

### Community 8 - "audit-history.mjs"
Cohesion: 0.09
Nodes (57): run(), appendComment(), claimKey(), closedTargets(), deriveLane(), doneChecker(), formatComment(), isOpen() (+49 more)

### Community 9 - "serve.mjs"
Cohesion: 0.09
Nodes (55): backlogOf(), byTaken(), causeWarning(), claimPath(), clipBytes(), closeItem(), commentMs(), commentsOf() (+47 more)

### Community 10 - "run.mjs"
Cohesion: 0.07
Nodes (53): asst(), fixture(), add(), attributeGrowth(), auditSubagents(), bashKey(), collect(), collectForks() (+45 more)

### Community 11 - "feature/search.mjs"
Cohesion: 0.05
Nodes (40): ADAPTER_CLIS, adapterCallsCommand(), adapterCommands(), ADAPTERS, ALLOWED, checkCmdThin(), checkHot(), checkImports() (+32 more)

### Community 12 - "Findings Data Schema"
Cohesion: 0.08
Nodes (43): BG_FORMS, run(), CLASSES, newRunId(), readUnits(), ROLE_STEP, roleSaveFiles(), runDir() (+35 more)

### Community 13 - "commit.mjs"
Cohesion: 0.09
Nodes (48): run(), DOCS_DIR, stripInvalidFacts(), blobVec(), budgeted(), budgetError(), checked(), chunkNote() (+40 more)

### Community 14 - "feature/check.mjs"
Cohesion: 0.12
Nodes (47): fileLines(), fileScore(), fileSessions(), realish(), repoRel(), repoRelAny(), whyOf(), archivedLog() (+39 more)

### Community 15 - "measure-kit.mjs"
Cohesion: 0.07
Nodes (34): mkSkill(), NOW, put, deadRun(), filesModifiedFor(), put, itemMd, genFmArray() (+26 more)

### Community 16 - "feature/context.mjs"
Cohesion: 0.10
Nodes (47): askGemini(), assertOk(), collectQuotaScanNodes(), CONTROL_MATCHERS, defaultOrcaRunner(), detectFailureState(), ensureGeminiWindow(), EXIT (+39 more)

### Community 17 - "serve.mjs"
Cohesion: 0.10
Nodes (45): run(), backlogItemOf(), itemRel(), STATUSES, bankFile(), KINDS, SKILLS_DIR, args (+37 more)

### Community 18 - "verify.mjs"
Cohesion: 0.09
Nodes (46): bankItemOf(), itemOfRel(), backlogLine(), extractSignals(), fitSection(), ITEM_USES, lineBytes(), renderFiles() (+38 more)

### Community 19 - "Work: `work/<project>/`"
Cohesion: 0.12
Nodes (46): appendFinding(), apFile(), appliedRow(), apply(), applyChosen(), applyVetoes(), bankSha(), buildPlan() (+38 more)

### Community 20 - "log-list.mjs"
Cohesion: 0.10
Nodes (36): run(), run(), actionLedgerDir(), actionLedgerFile(), appendAction(), cleanLine(), cleanToken(), clipUtf8() (+28 more)

### Community 21 - "prep.mjs"
Cohesion: 0.12
Nodes (33): environment(), names, setup(), checkDataIn(), checkIn(), agyBin(), claudeBin(), claudeEnv() (+25 more)

### Community 22 - "ref_node_url"
Cohesion: 0.11
Nodes (42): factSources(), dedupeManifestClaims(), F(), mergeDraftTargets(), notesMissingCreated(), repair(), staleStagedNotes(), NO_REPO_PATH (+34 more)

### Community 23 - "tmp"
Cohesion: 0.11
Nodes (34): withLedgerLock(), rmLock(), isPidDead(), LOCK_NAME, lockPath(), lockPid(), lockToken(), refreshLock() (+26 more)

### Community 24 - "entity/guard.mjs"
Cohesion: 0.07
Nodes (24): fileStub(), gb(), linked(), mkbank(), pstub(), put, addWt(), excludeFile() (+16 more)

### Community 25 - "driver.mjs"
Cohesion: 0.07
Nodes (42): Bank Memory Spec (README), adapters.md, ADR 0032: Memory Bank, ADR 0034: Backlog Replaces State, ADR 0036: Ollama Embeddings, ADR 0037: Layer Membership Definitions, ADR 0039: Work Layer Derived States, ADR 0040: Rule-Skill Boundary (+34 more)

### Community 26 - "feature/backlog.mjs"
Cohesion: 0.11
Nodes (34): run(), appendRunEnd(), costText(), ERROR_MAX, FAIL_CLASSES, infraBreaker(), noticeRun(), pruneRuns() (+26 more)

### Community 27 - "session-analysis.mjs"
Cohesion: 0.11
Nodes (26): run(), run(), run(), contextCheck(), TURN_EVENTS, turnNudge(), closeLogFile(), cwdSpelling() (+18 more)

### Community 28 - "curate/bg.mjs"
Cohesion: 0.12
Nodes (28): appendRows(), endsWithNewline(), HISTORY_REL, historyPath(), ISO_WEEK_RE, lastEndedWeek(), lastSnapshotAt(), LEGACY_AUDIT_REL (+20 more)

### Community 29 - "serve.mjs"
Cohesion: 0.12
Nodes (32): finish(), cachedOf(), join9(), JOIN_MS, loadRows(), agentFiles(), analyseSession(), k() (+24 more)

### Community 30 - "role-map.mjs"
Cohesion: 0.14
Nodes (35): run(), LAYERS, agySkillsStep(), bankSkeleton(), claudeLinks(), colorStatus(), configAndCliLinks(), dependencyStep() (+27 more)

### Community 31 - "judge-populations.mjs"
Cohesion: 0.12
Nodes (29): stuckError(), cleanJson(), valueEnd(), AGENT_DIR, agentsJson(), AGY_MODEL_KEYS, agyArgv(), agyStuckWatch() (+21 more)

### Community 32 - "driver.mjs"
Cohesion: 0.12
Nodes (24): readGuards(), byVersion(), eventsOf(), findGuard(), mine(), tally(), bank(), NOW (+16 more)

### Community 33 - "map.test.mjs"
Cohesion: 0.13
Nodes (33): dirs(), projectList(), failClass(), writeStatus(), actionLedger(), BANK_JS, check(), extractStep() (+25 more)

### Community 34 - "feature/log-sweep.mjs"
Cohesion: 0.18
Nodes (32): weekBounds(), section(), stubFiles(), stubItem(), stubSection(), stubTranscript(), clip(), contentText() (+24 more)

### Community 35 - "contract.test.mjs"
Cohesion: 0.10
Nodes (23): ITEM_ID, clip80(), decisionKey(), DRAFT_SKIPS, LEDGER_REL, MERGE_FIELDS, mergeDecisions(), norm() (+15 more)

### Community 36 - "ledger.mjs"
Cohesion: 0.10
Nodes (20): COMMON, HERE, ROOT, FOREVER, compute(), rowTokens(), GROUPING, loadKinds() (+12 more)

### Community 37 - "cache.mjs"
Cohesion: 0.10
Nodes (22): run(), firstLine(), GIT_ENV, pushBank(), runGit(), secretIn(), secretOf(), snapshotBank() (+14 more)

### Community 38 - "feature/context-check.mjs"
Cohesion: 0.13
Nodes (25): bdirRel(), withBacklogLock(), withKeyLock(), worktreeBranch(), agySessionsDir(), auditDir(), BG_LOG_FILE, BG_OFF_FILE (+17 more)

### Community 39 - "Memory Bank ADRs"
Cohesion: 0.08
Nodes (20): fakeGh(), ORCA_STUB, put, setPrefix(), SHARED_BANK, syncSetup(), cliEnv(), NOW (+12 more)

### Community 40 - "ask-gemini.mjs"
Cohesion: 0.13
Nodes (27): run(), AGENT_TOOLS, CLI_MAP, extractStartEntry(), handleOrcaWorkerDone(), handleOrcaWorkerStart(), handlePrOpen(), handleSubagentDispatch() (+19 more)

### Community 41 - "feature/log-stub.mjs"
Cohesion: 0.13
Nodes (27): searchSources(), WORK_DIR, isPiStub(), logPlatform(), extractFactSource(), fieldProblems(), indexItems(), isInvalid() (+19 more)

### Community 42 - "sections.mjs"
Cohesion: 0.18
Nodes (27): run(), BOT_NAMES, botRoleFromCwd(), HANDLE_RE, isOrcaLaunch(), isSessionWorkerRole(), isWorkerRole(), isWorkerSession() (+19 more)

### Community 43 - "measure-kit.mjs"
Cohesion: 0.15
Nodes (24): input(), matchError(), matchGuard(), test, pathOf(), texts(), vals(), answer() (+16 more)

### Community 44 - "cfg"
Cohesion: 0.15
Nodes (24): appendSignal(), clip(), DETAIL_MAX, pruneSignals(), readSignals(), shape(), sidSafe(), SIGNAL_EFFECTS (+16 more)

### Community 45 - "setup-helpers.mjs"
Cohesion: 0.08
Nodes (18): compute(), LAYERS, ROWS, compute(), DRAFT_LAYERS, reasonKey(), compute(), compute() (+10 more)

### Community 46 - "parse"
Cohesion: 0.08
Nodes (27): Agent: Implementer, Skill: Delegate to Subagent, Reference: Orchestrate Auto, Reference: Orchestrate Planning, Skill: Orchestrate SKILL.md, Judgment-Based Agent Roles, Auto Mode as Argument, Agent Isolation Hook (+19 more)

### Community 47 - "Cost"
Cohesion: 0.16
Nodes (27): logOf(), archiveOne(), archiveProof(), arr(), combineByTarget(), exists(), fsyncDir(), hold() (+19 more)

### Community 48 - "curate/bg.mjs"
Cohesion: 0.16
Nodes (24): commandText(), runsCommand(), bashSearch(), claudeScan(), claudeSession(), isZeroHit(), opencodeScan(), projectOf() (+16 more)

### Community 49 - "feature/sync.mjs"
Cohesion: 0.08
Nodes (9): CLASSES, NOW, NOW, KINDS, perPlatform(), NOW, compute(), emitScope() (+1 more)

### Community 50 - "fs.mjs"
Cohesion: 0.12
Nodes (21): CHECK_DECL(), checkGuard(), DECL(), guard(), guardRaw(), inHome(), pluginFix(), put (+13 more)

### Community 51 - "share"
Cohesion: 0.11
Nodes (27): agents/dumbee.md, agents/researcher.md, agents/reviewer.md, agents/thinker.md, CLAUDE.md, agents/implementer.md, pstack/bank.md, pstack/orca.md (+19 more)

### Community 52 - "latestPer"
Cohesion: 0.08
Nodes (7): clearDir(), SERVE_HTML, SERVE_SCRIPT, stateOf(), unpackState(), useBank(), useGitBank()

### Community 53 - "Memory: adapters"
Cohesion: 0.11
Nodes (19): curateDir(), readFindings(), readRunEnds(), collect(), endRows(), FIELDS, put(), put() (+11 more)

### Community 54 - "Repo Grep Overview"
Cohesion: 0.16
Nodes (24): isDraftLayer(), LAYER, archiveSourceFiles(), applyLines(), archiveResolved(), commit(), commitMessage(), CURATE_COMMIT_PREFIX (+16 more)

### Community 55 - "Bank Guard Checks"
Cohesion: 0.11
Nodes (26): docs/spec/memory/README.md, agent-isolation hook, Backlog lane, bank backlog, check-playbooks.mjs, Dispatch, figure-it-out playbook, git-guard hook (+18 more)

### Community 56 - "Module Catalog Spec"
Cohesion: 0.08
Nodes (18): perPlatformSessions(), cacheHit(), GAPS, NOW, POST, ROWS, tok, AGY_UNK (+10 more)

### Community 57 - "feature/uninstall.mjs"
Cohesion: 0.10
Nodes (24): Config Defaults (Timeouts and Windows), ADR 0033: Curate Trace and Signals, ADR 0043: Curate Pipeline Shape, Curate Pipeline Documentation, ADR 0033: Curate Trace and Signals, Curate Role Split Proposal (2026-10-24), Curate Failure Modes Audit, adapters.md (curate refs) (+16 more)

### Community 58 - "Curate Run Findings"
Cohesion: 0.16
Nodes (15): isoWeek(), RUN_RE, runDate(), collect(), rowOf(), collect(), curateFindingRows(), collect() (+7 more)

### Community 59 - "Guard Dispatch"
Cohesion: 0.20
Nodes (23): backfillKeys(), bdir(), doneItems(), doneNames(), doneParents(), itemIntent(), itemPath(), nextKeyNum() (+15 more)

### Community 60 - "Coding Standards"
Cohesion: 0.20
Nodes (23): openRuns(), readStatus(), readyRuns(), runState(), drive(), driveRun(), goneWithin(), line() (+15 more)

### Community 61 - "pure.test.mjs"
Cohesion: 0.14
Nodes (19): run(), claimedBy(), claimedItem(), KINDS, ARG, GIT, gitGuard(), verb() (+11 more)

### Community 62 - "Memory: role session context Specification"
Cohesion: 0.21
Nodes (21): claudeCalls(), collectAgy(), collectClaude(), collectOpencode(), compareMeasure(), computeMeasures(), isoWeek(), JOIN_MS (+13 more)

### Community 63 - "feature/log-sweep.mjs"
Cohesion: 0.12
Nodes (18): listed, rawArgs, formatCmdHelp(), formatTopHelp(), GROUPS, ALIASES, COMMANDS, Opencode Adapter Integration (+10 more)

### Community 64 - "testkit.mjs"
Cohesion: 0.17
Nodes (17): BY_LAYER, CURATE_RUN_V1, CURATE_RUN_V2, GUARD_V1, KIND_TABLE, missingPaths(), sampleRow(), bare() (+9 more)

### Community 65 - "audit-history.mjs"
Cohesion: 0.12
Nodes (13): invalidDate(), compute(), compute(), hasPreRemovalPiWeek(), CLEARED, compute(), NOW, OVERLAP_CUTOFF_EDGE (+5 more)

### Community 66 - "guard-reply.mjs"
Cohesion: 0.19
Nodes (19): buildTranscriptLookup(), collect(), endedRunsForProject(), isPrMerge(), isRunEnd(), messageText(), parsePr(), opencodeDbPath() (+11 more)

### Community 67 - "parse"
Cohesion: 0.15
Nodes (14): CLEAN_TYPE_SET, compute(), CLEAN_TYPE_SET, compute(), CLEAN_TYPES, hasPreRemovalPiMonth(), month(), parseCleanTokens() (+6 more)

### Community 68 - "archive.mjs"
Cohesion: 0.13
Nodes (17): adapterCfg(), agyDir(), canonicalEvent(), configPath, denyOf(), findTranscript(), HANDLERS, hasUserInput() (+9 more)

### Community 69 - "gate.test.mjs"
Cohesion: 0.16
Nodes (16): CHECK_FILE, FIXTURE_NAME_RE, hasMatch(), checkTimeoutMs(), clean(), decide(), dlog(), isObj() (+8 more)

### Community 70 - "backlog-sync.test.mjs"
Cohesion: 0.10
Nodes (21): CLAUDE.md, context-check, Exit Code Conventions, git-guard, Guard Dispatcher, Hook Commands (log-stub, context-check, git-guard, log-sweep), log-stub, PostToolUse Hook Event (+13 more)

### Community 71 - "Steps"
Cohesion: 0.11
Nodes (20): Run State Entity Test Suite, Apply Test Suite, Archive Module, Archive Test Suite, Background Curate Module, Commit Stamp Test Suite, Commit Test Suite, Prep Module (+12 more)

### Community 72 - "pstack-models.mjs"
Cohesion: 0.14
Nodes (10): stubToolErrors(), compute(), ROWS, compute(), compute(), share(), compute(), CATEGORIES (+2 more)

### Community 73 - "audit-history.mjs"
Cohesion: 0.21
Nodes (17): collect(), freshRows(), id(), agyRows(), claudeRows(), claudeSessionRows(), opencodeRows(), projectOf() (+9 more)

### Community 74 - "commit.mjs"
Cohesion: 0.12
Nodes (13): envOf(), fakeGh(), MERGED, RUNNER, setup(), SHARED_BANK, SHARED_BIN, SHARED_CD (+5 more)

### Community 75 - "runAskGemini"
Cohesion: 0.12
Nodes (20): ADR 0032: Memory Bank, ADR 0034: Backlog Replaces State, ADR 0036: Ollama Embeddings, ADR 0039: Work Layer Derived States, ADR 0041: Guards Definition and Engine, Goals Document, Audit Spec, Guards Spec (+12 more)

### Community 76 - "cache.mjs"
Cohesion: 0.15
Nodes (16): BAND, buildSpec(), catalog(), cut(), drift(), LAYERS, REPO, role() (+8 more)

### Community 77 - "feature/skill-use.mjs"
Cohesion: 0.18
Nodes (16): CELLS, CLIS, EFFECTS, EVENTS, GUARD_BODY_MAX, GUARD_FILE, GUARD_ID_MAX, GUARD_ID_RE (+8 more)

### Community 78 - "test-select.mjs"
Cohesion: 0.12
Nodes (19): Ledger Entity Test Suite, Driver Test Suite, Inputs Test Suite, Repair Test Suite, Repo Grep Test Suite, Runner Test Suite, Validate Test Suite, Verify Test Suite (+11 more)

### Community 79 - "Audit framework spec"
Cohesion: 0.11
Nodes (18): declVersion(), 2. Dispatcher entry, 3. Target and decide, 4. Reply, 5. Record signals, 6. Read: list, show, absence, Code versus intent, Interfaces (+10 more)

### Community 80 - "Ollama Embeddings Decision"
Cohesion: 0.20
Nodes (17): agyDir(), applies(), decodeArg(), decodeArgs(), extractUserText(), idOf(), lastCreatedAt(), logsTranscript() (+9 more)

### Community 81 - "skill-use.test.mjs"
Cohesion: 0.15
Nodes (18): 0044: Code-index layering, 0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand, ADR 0032: Memory Bank layers, ADR 0039: work layer derived states, docs/spec/code-index/README.md (code-index spec), Context, Decisions, docs/map.md (orientation layer) (+10 more)

### Community 82 - "Code index: how this code space is indexed and asked"
Cohesion: 0.22
Nodes (17): Guard engine overview (10-guard-engine.html), Proposal 2026-11-06: guard engine v2, CLI effect parity matrix, bank check (guard lint and fixtures), Bank guard, Cell (supported moment and effect pair), check.mjs (guard check script), Guard dispatcher (bank guard run) (+9 more)

### Community 83 - "capture-measure.mjs"
Cohesion: 0.11
Nodes (18): 10. Check, 2. Context switch, 5. Session log and close, 6. Stub and sweep, 7. Recent, 8. Search, 9. Sync, Bank layout (+10 more)

### Community 84 - "bank-use.test.mjs"
Cohesion: 0.21
Nodes (14): run(), runReport(), line(), newest(), report(), reportMain(), classify(), hasInScopeSession() (+6 more)

### Community 85 - "inputs.mjs"
Cohesion: 0.19
Nodes (12): run(), parseBlock(), extractAssistantText(), lastAssistantFromTranscript(), questionsHook(), resolveLastReply(), applies(), opencodeRecords() (+4 more)

### Community 86 - "Curate Pipeline Design"
Cohesion: 0.19
Nodes (13): judgeDir(), shiftWeek(), judges(), judgeMain(), mapPool(), parseArgs(), parseJudgeOutput(), loadJudgePrompts() (+5 more)

### Community 87 - "bank-use.test.mjs"
Cohesion: 0.22
Nodes (13): applyLists(), entryKind(), countFindings(), stepFolders(), runFilesOrFlat(), applyCounts(), collect(), curateRunRows() (+5 more)

### Community 88 - "protocol.md"
Cohesion: 0.12
Nodes (9): NOW, POST, ROWS, V1, NOW, POST, ROWS, V1 (+1 more)

### Community 89 - "audit-session-cost.mjs"
Cohesion: 0.24
Nodes (15): countKeywords(), expandHome(), extractKeywords(), gitLogHits(), gitRoot(), grepMs(), makeTop(), repoGrep() (+7 more)

### Community 90 - "repo-grep.mjs"
Cohesion: 0.14
Nodes (12): addGuard(), AFTER, BLOCK, ev(), go(), NOW, PROMPT, scoped() (+4 more)

### Community 91 - "Bank (memory data repo)"
Cohesion: 0.14
Nodes (15): Adapter (host-to-bank event mapper), Close Agy Adapter Gaps Backlog, Context Injection, Bank Goals, Bank Map, Hook Standards Policy, Agent Isolation Hook Proposal, CLI Effect Parity Matrix (+7 more)

### Community 92 - "0044: Code-index layering"
Cohesion: 0.33
Nodes (12): run(), addSessionProject(), defaultProject(), defaultProjectTarget(), readSessionProjects(), sessionKey(), sessionProjects(), sessionProjectsDir() (+4 more)

### Community 93 - "dependency-install.mjs"
Cohesion: 0.21
Nodes (15): ISO_WEEK_RE, MONTH_RE, buildMeasureComparison(), classifyChangeType(), CODE_PREFIXES, computeSessionCosts(), findCitingFixItems(), findSamePeriodPrs() (+7 more)

### Community 94 - "audit-bank-scan.mjs"
Cohesion: 0.24
Nodes (12): AGENT_ROLE_GROUP, compute(), hasNamedRole(), isRootRow(), mapAgentToGroup(), normalizeRole(), resolveItem(), roleGroupOf() (+4 more)

### Community 95 - "Code index: how this code space is indexed and asked"
Cohesion: 0.17
Nodes (12): any(), bank, env, FAILED_COOLDOWN_MS, logs(), logsOn(), mkrun(), readyRun() (+4 more)

### Community 96 - "Dispatch Timeout Guards"
Cohesion: 0.22
Nodes (13): grepOut(), grepRepo(), makeRepo(), makeRun(), nextRun(), realTool(), repoBank(), runGrepInProc() (+5 more)

### Community 97 - "isoWeek"
Cohesion: 0.24
Nodes (15): applies(), chunkLines(), claudeRecords(), cmdText(), idOf(), isNoiseContent(), isNoiseText(), jsonl() (+7 more)

### Community 98 - "adapters.md"
Cohesion: 0.13
Nodes (15): adapters.md, agents/lead.md, onboard-agy-onto-the-bank-2026-11-24.md, role-session-context-spec.md, worker-sessions-get-subagent-context-2026-11-25.md, sessionstart-context-not-in-subagents.md, commands/brainstormer/SKILL.md, commands/dispatcher/SKILL.md (+7 more)

### Community 99 - "cfg"
Cohesion: 0.29
Nodes (13): run(), readPidDir(), readSessionPids(), sessionEnded(), eligible(), lockDir(), markSeen(), readSeen() (+5 more)

### Community 100 - "GitHub PR Utilities"
Cohesion: 0.29
Nodes (13): run(), DRY, pointsTo(), removeAgyHooks(), removeAgyLinks(), removeClaudeLinks(), removeEmptyConfigDir(), removeLink() (+5 more)

### Community 101 - "guard-block-fires-per-session.mjs"
Cohesion: 0.14
Nodes (11): agyDir, claudeDir, NOW, NOW_ISO, opencodeDbPath, PAST, PAST_WEEK, put (+3 more)

### Community 102 - "feature/skill-use.mjs"
Cohesion: 0.19
Nodes (14): Claude CLI, docs/reference/eval-pilot-design.md, Budget tuning, eval/curate-roles/, Memory: eval, eval/questions.mjs, eval/README.md, Reference (+6 more)

### Community 103 - "parse"
Cohesion: 0.13
Nodes (15): 0. Invoke, mode and Entry gate, 1. Decide, 2. Split, 2a. Item and worktree, 2b. Find plan and 2c. Tier, 2d. Plan (complex), 2e. Plan check and split, 2f. Resume and 2g. Fresh split (+7 more)

### Community 104 - "0032-memory-bank.md"
Cohesion: 0.20
Nodes (12): canStartRegex(), checkAddedComments(), HASH_EXTS, hasShebang(), isAllowedComment(), JS_EXTS, parseDiff(), REGEX_PREV_KEYWORDS (+4 more)

### Community 105 - "Quality"
Cohesion: 0.15
Nodes (13): Orchestrate SKILL.md, Audit Measures System, Curate Rows (curate-end, curate-run v3), Judge Instruments (J1-J12), Platform Classification, Orchestrate vs Pstack Rater Brief, Recount Scripts (D/ directory), Session Cost Rows (+5 more)

### Community 106 - "Config Loading"
Cohesion: 0.24
Nodes (13): agent-skills/utility/project-standard/SKILL.md, docs/goals.md, docs/policies/design-standards.md, docs/spec/audit/README.md, Design review, Diagnosis, Eval, How the activities connect (+5 more)

### Community 107 - "checkParity"
Cohesion: 0.20
Nodes (10): MOMENT_OF, composeReply(), DEFAULT, eventOf(), keep(), line(), NONE, plain() (+2 more)

### Community 108 - "report.mjs"
Cohesion: 0.18
Nodes (5): compute(), median(), compute(), tok, compute()

### Community 109 - "Adapter Command Parity"
Cohesion: 0.16
Nodes (10): bash(), call(), fakeBin, OTHER, PAST, put, REPO, session() (+2 more)

### Community 110 - "Component Architecture Map"
Cohesion: 0.14
Nodes (14): /log SKILL.md, /overview SKILL.md, Bank Storage Layout, log-sweep, SessionStart Hook Event, skills-sync, Worker Roles (reviewer, implementer, researcher, thinker, dumbee), Data and Storage Layout (+6 more)

### Community 111 - "cmd/guard.mjs"
Cohesion: 0.14
Nodes (14): Project Index, ADR 0033: Curate Trace and Signals, ADR 0035: Session Error Signals, ADR 0037: Layer Membership Definitions, ADR 0040: Rule/Skill Boundary, ADR 0045: Orchestrator Picks Per-Unit Effort, Curator Spec, Orchestrate Spec (+6 more)

### Community 112 - "walkFiles"
Cohesion: 0.14
Nodes (14): Audit instruments, bank-memory / Every platform, bank-memory / Faster, bank-memory / Lean context, bank-memory / Used, bank-memory / Worth its context, Cost, curate / Cost per kept item (+6 more)

### Community 113 - "graphFrom"
Cohesion: 0.14
Nodes (14): Audit framework spec, Automation, Charter proposals: ground truth and out of scope, Cost, Owner decisions, Piece 1: the standard, Piece 2: the audit set, Piece 3: the recorders (+6 more)

### Community 114 - "0032: One memory bank, shared by all projects and CLIs, curated manually"
Cohesion: 0.30
Nodes (12): burn(), dbBurn(), decodeGeneration(), DEFAULT_DIR, genBlob(), main(), render(), tagged() (+4 more)

### Community 115 - "Quality"
Cohesion: 0.19
Nodes (13): agy adapter, docs/reports/2026-11-25-agy-adapter-audit-report.md, BANK_DUMP_EVENTS, BANK_FRAMEWORK, bank setup (writes luna-bank hook entry), bank uninstall (removes luna-bank hook entry), bank:work/luna-bank-framework/backlog/close-agy-adapter-gaps.md, ~/.gemini/config/hooks.json (+5 more)

### Community 116 - "walkFiles"
Cohesion: 0.24
Nodes (10): ctx(), iso(), line(), NOW, ocCtx(), ocDb(), put, result() (+2 more)

### Community 117 - "0033: Curate keeps a trace of every candidate and reads mechanical session signals"
Cohesion: 0.15
Nodes (5): CLEAN, ROWS, CLEAN, ROWS, perRunFindings()

### Community 118 - "0035: Stub signals carry tool error text; session log uses a fixed template"
Cohesion: 0.18
Nodes (8): bank, cache, chainFx(), env, lockDir, mkready(), reset(), skipFile

### Community 119 - "0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand"
Cohesion: 0.22
Nodes (11): BIN_DIR, CMD_SOURCE_CACHE, escapeRegExp(), findInvalid(), INVOCATION_RES, isValidSub(), readCmdSource(), SUBCOMMAND_COMMANDS (+3 more)

### Community 120 - "bank-memory"
Cohesion: 0.17
Nodes (13): boundaryFiles(), isScopeSource(), scopeFiles(), src(), toolFiles(), walkFiles(), Code architecture, Annotated directory tree (+5 more)

### Community 121 - "Memory: eval"
Cohesion: 0.15
Nodes (13): Appendix: judge prompts, J10 Captured: repeat after curation, J11 Used: which items applied, J12 Valuable: answer meets the item, J1 Verified: PR body facts, J2 No bugs from the process: catchable fix, J3 Consistency: run kind, J4 No repeated mistakes: recurrence (+5 more)

### Community 122 - "0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand"
Cohesion: 0.18
Nodes (10): BANK_CLI, EVENTS, fail(), file, o, once(), parseArgs(), ROOT (+2 more)

### Community 123 - "0035: Stub signals carry tool error text; session log uses a fixed template"
Cohesion: 0.24
Nodes (7): compute(), KINDS, ROWS, percentile(), compute(), compute(), pairDispatches()

### Community 124 - "0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand"
Cohesion: 0.23
Nodes (9): fakeBin, iso(), measure(), measureBank(), mkBank(), put(), rows(), runDir() (+1 more)

### Community 125 - "0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand"
Cohesion: 0.24
Nodes (7): Curate Commit Module, Curate Background Runs, Curate Decision Ledger, Curate Funnel, Curate Role Split, Curate Source Lifecycle, Curate User Gate

### Community 126 - "bank-memory"
Cohesion: 0.26
Nodes (10): gitMs(), graphify rules, docs/spec/code-index/README.md, graphify-out/graph.json, CODE_DIRS, codeChangedSince(), git(), gitRepoState() (+2 more)

### Community 127 - "Memory: eval"
Cohesion: 0.32
Nodes (10): bResetsAt(), mapRouterQuotas(), parseRouterSlot(), pickAgyBucket(), readActiveRouterConnections(), readAgyQuota(), readAllQuota(), readRouterQuota() (+2 more)

### Community 128 - "judge.test.mjs"
Cohesion: 0.17
Nodes (10): 0034: Backlog of plain files in the bank replaces state.md and branch states, Consequences, Context, Decision, Rejected options, 0039: Work layer: links mean ownership, item state is derived, Consequences, Context (+2 more)

### Community 129 - "fakeGroup"
Cohesion: 0.24
Nodes (12): Backlog and Orchestration (map section), ADR 0034: backlog replaces state, Agent isolation copy (.claude/worktrees/agent-<id>), Backlog item system (lanes, claims, comments, idle tiers), bin/feature/backlog-sync.mjs, bank setup (pstackSheetsStep, pstackAgyStep), docs/map.md (router), Item worktree (.worktrees/<slug>-<MMDD>) (+4 more)

### Community 130 - "color.mjs"
Cohesion: 0.20
Nodes (10): opencode Adapter (bank.js), bank.mjs CLI Entry, 0038: pi coding agent support via a user-level bank extension, Alternatives considered, Consequences, Context, Decision, pi Event Mapping (+2 more)

### Community 131 - "work layer (task and session state)"
Cohesion: 0.36
Nodes (5): run(), AGENT_VERBS, agentArgv(), AGENT_USAGE, agentMain()

### Community 132 - ".exec"
Cohesion: 0.38
Nodes (9): botBankPaths(), BOTS, DEFAULT_BOT_MEMORY, orcaBotsDir(), renderSoul(), botsStep(), syncMemoryDir(), syncMemoryFile() (+1 more)

### Community 133 - "report.mjs"
Cohesion: 0.42
Nodes (8): DEPENDENCY_SKILLS, fetchSkill(), validateSkillContent(), download(), entry(), inspectExisting(), installDependencySkills(), writeSkill()

### Community 134 - "0038-pi-coding-agent-adapter.md"
Cohesion: 0.18
Nodes (7): claudeDir, NOW, NOW_ISO, opencodeDbPath, PAST, PAST_WEEK, put

### Community 135 - "Audit Measures System"
Cohesion: 0.25
Nodes (7): startWindowMs(), ALIAS, ALIASES, preflight(), preflightWorstMs(), routed(), env

### Community 136 - "audit-bank-scan.mjs"
Cohesion: 0.25
Nodes (11): 0045: Orchestrator picks per-unit effort, DEFAULT: bank backlog comment recording each effort choice, Proposal 2026-11-23-orchestrator-picks-model-tier.md, bin/entity/pstack-models.mjs lint, Opencode default variant (bare provider/model), Proposal 2026-11-22-orca-dispatch-design-proposal.md (line 32 effort clause, reversed), Per-unit effort selection starting from default effort medium, poteto-mode SKILL.md ('Match the model to the job') (+3 more)

### Community 137 - "cmd/guard.mjs"
Cohesion: 0.20
Nodes (11): docs/overview/11-backlog-orchestrate.html, Orca dispatch design proposal (2026-11-22), Orchestrator picks model tier proposal (2026-11-23), Specs as behaviour contracts proposal (2026-11-23), ADR 0042 orchestrate one-item loop, ADR 0045 orchestrator picks per-unit effort, docs/goals.md, pstack/models.md (+3 more)

### Community 138 - "search-index.test.mjs"
Cohesion: 0.29
Nodes (10): agent-skills/audit/audit-knowledge/SKILL.md, Audit spec, docs/goals.md, docs/proposals/2026-11-16-audit-snapshot-topic-measures.md, Audit instruments, Bar, Step 1: Collect a snapshot, Step 3: Judge and record an audit (+2 more)

### Community 139 - "sync-commit.test.mjs"
Cohesion: 0.20
Nodes (8): NOW, NOW_ISO, OLDER_DATE, OLDER_ISO, OLDER_WEEK, PAST_DATE, PAST_ISO, PAST_WEEK

### Community 140 - "0045: Orchestrator picks per-unit effort"
Cohesion: 0.27
Nodes (10): Map Skill (commands/map/SKILL.md), ADR 0044: Code Index Layering, docs/goals.md, Repository Map (docs/map.md), Graphify Policy (docs/policies/graphify.md), Code Index Spec, Fresh graph, Semantic pass (+2 more)

### Community 141 - "0036: Ollama as an optional external tool for note embeddings"
Cohesion: 0.20
Nodes (10): Asking, Code index: how this code space is indexed and asked, Invariants, Layers, Maintenance, Open, Purpose, Reference (+2 more)

### Community 142 - "0040: Rule/skill boundary as retrieval reachability"
Cohesion: 0.33
Nodes (8): compareRatchet(), DEFAULT_RATCHET, formatTable(), main(), parseStrictErrors(), REPO_ROOT, runTsc(), LAYERS

### Community 143 - "0041: Guards: definition, two effects, one declaration for every CLI, authored by hand"
Cohesion: 0.20
Nodes (9): compilerOptions, allowJs, checkJs, module, moduleResolution, noEmit, strict, target (+1 more)

### Community 144 - "schema.mjs"
Cohesion: 0.42
Nodes (6): claim(), DISPATCH_TIMEOUT_MS(), marker(), safe(), unclaimed(), withDeadline()

### Community 145 - "guard-sessions.test.mjs"
Cohesion: 0.22
Nodes (9): map/hooks-and-sessions.md, PostToolUse (Claude Code hook), PreCompact (Claude Code hook), PreToolUse (Claude Code hook), SessionEnd (Claude Code hook), SessionStart (Claude Code hook), Stop (Claude Code hook), SubagentStart (Claude Code hook) (+1 more)

### Community 146 - "pstackSheetsStep"
Cohesion: 0.22
Nodes (9): bank-memory / Followed, bank-memory / Right requirement, curate / Reliable, curate / Survives, orchestrate / Consistency, orchestrate / High quality, orchestrate / No bugs from the process, orchestrate / Verified (+1 more)

### Community 147 - "walkFiles"
Cohesion: 0.29
Nodes (8): audit snapshot command, backlog sync command, bank context command, curate-bg command, log-sweep command, Orca launch (ORCA_AGENT_LAUNCH), SessionStart (agy event), skills-sync command

### Community 148 - "Bank UI Documentation"
Cohesion: 0.25
Nodes (8): context-check command, git-guard command, guard run command, PostToolUse (agy event), PreInvocation (agy event), PreToolUse (agy event), Stop (agy event), sync command

### Community 149 - "feature/backlog.test.mjs"
Cohesion: 0.46
Nodes (6): run(), isValidHandle(), writeRoleEntry(), parseArgs(), ROLE_REGISTER_USAGE, roleRegisterMain()

### Community 151 - "0037: Layer membership defined by intrinsic properties, priced by load cost"
Cohesion: 0.43
Nodes (4): orcaCapture(), orcaExec(), orcaJson(), orcaRun()

### Community 152 - "cmd/agent-isolation.mjs"
Cohesion: 0.32
Nodes (8): checkBoundary(), checkTools(), designFiles(), graphFrom(), graphOf(), importSpecs(), isDesignSource(), resolveSpec()

### Community 153 - "Cost"
Cohesion: 0.25
Nodes (8): ADR 0032: One memory bank, shared by all projects and CLIs, curated manually, ADR 0033: Curate keeps a trace of every candidate and reads mechanical session signals, ADR 0034: Backlog of plain files in the bank replaces state.md and branch states, ADR 0035: Stub signals carry tool error text; session log uses a fixed template, ADR 0037: Layer membership defined by intrinsic properties, priced by load cost, ADR 0039: Work layer: links mean ownership, item state is derived, ADR 0040: Rule/skill boundary as retrieval reachability, ADR 0041: Guards: definition, two effects, one declaration for every CLI, authored by hand

### Community 154 - "Steps"
Cohesion: 0.29
Nodes (7): Automation, bank-memory / Knowledge measures (snapshot history), curate / Captured, curate / Good drafts, orchestrate / Autonomy, orchestrate / Flexibility, orchestrate / High confidence

### Community 156 - "Subagent"
Cohesion: 0.53
Nodes (5): guardRun(), parseRun(), readHookJson(), run(), SUBS

### Community 157 - "guard-list.mjs"
Cohesion: 0.60
Nodes (4): AGY_HOOK_KEY, agyHooksFile(), agyHookSpec(), agyHooksStep()

### Community 158 - "ADR 0032: One memory bank, shared by all projects and CLIs, curated manually"
Cohesion: 0.33
Nodes (6): Brief Design (Verbatim Decisions + Line Ranges), One Item Per Run, Verify After Every Call, Worktree Isolation, Proposal: Orchestrate Briefs, Proposal: Orchestrate One Item

### Community 159 - "instruments.md"
Cohesion: 0.33
Nodes (6): 0032: One memory bank, shared by all projects and CLIs, curated manually, Amendment (2026-11-08): background curate, Consequences, Context, Decision, Rejected options

### Community 160 - "Audit Measures System"
Cohesion: 0.33
Nodes (5): 0036: Ollama as an optional external tool for note embeddings, Alternatives considered, Consequences, Context, Decision

### Community 161 - "Automation"
Cohesion: 0.33
Nodes (5): 0040: Rule/skill boundary as retrieval reachability, Consequences, Context, Decision, Rejected options

### Community 162 - "Bank UI Documentation"
Cohesion: 0.33
Nodes (5): 0041: Guards: definition, two effects, one declaration for every CLI, authored by hand, Consequences, Context, Decisions, Superseded

### Community 164 - "0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs"
Cohesion: 0.40
Nodes (5): curate-drafter Agent, curate-extractor Agent, curate-writer Agent, commands/curate/SKILL.md (Curate Skill), Writer Manifest Schema

### Community 165 - "color.mjs"
Cohesion: 0.40
Nodes (5): Dashboard Cards (Bank Check + Session Context), Guards View, Kanban Board, Trash System, Bank UI Documentation

### Community 166 - "Bank Storage Layout"
Cohesion: 0.40
Nodes (5): 0033: Curate keeps a trace of every candidate and reads mechanical session signals, Consequences, Context, Decision, Rejected options

### Community 167 - "One Item Per Run"
Cohesion: 0.40
Nodes (5): 0035: Stub signals carry tool error text; session log uses a fixed template, Consequences, Context, Decision, Rejected options

### Community 168 - "0040: Rule/skill boundary as retrieval reachability"
Cohesion: 0.40
Nodes (5): 0037: Layer membership defined by intrinsic properties, priced by load cost, Consequences, Context, Decision, Rejected options

### Community 169 - "Audit Working Directory (A/ and /tmp/)"
Cohesion: 0.40
Nodes (5): History rows, Judge instrument, Prior audit, Shared conventions, Shared populations

### Community 172 - "Bank UI Documentation"
Cohesion: 0.50
Nodes (4): Layer Architecture (cmd → feature → entity → infra → source), Code Architecture Documentation, docs/policies/coding-standards.md, Code Architecture Proposal (2026-10-31)

### Community 173 - "0033: Curate keeps a trace of every candidate and reads mechanical session signals"
Cohesion: 0.50
Nodes (4): 0042: Orchestrate: one item per run, tiered planning, auto as a mode, Context, Decisions, Superseded

### Community 174 - "0042: Orchestrate: one item per run, tiered planning, auto as a mode"
Cohesion: 0.50
Nodes (4): 0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs, Context, Decisions, Superseded

### Community 175 - "0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs"
Cohesion: 0.83
Nodes (3): formatError(), formatFileLabel(), testReporter()

### Community 176 - "0042: Orchestrate: one item per run, tiered planning, auto as a mode"
Cohesion: 0.67
Nodes (3): Bank guard no-nested-subagent, Bank guard tool-cap-block, Subagent

## Ambiguous Edges - Review These
- `Orca dispatch design proposal (2026-11-22)` → `pstack/models.md`  [AMBIGUOUS]
  docs/spec/orchestrate/README.md · relation: conceptually_related_to
- `post-checkout Hook (hooks/git/post-checkout)` → `ADR 0044: Code Index Layering`  [AMBIGUOUS]
  docs/spec/code-index/README.md · relation: references

## Knowledge Gaps
- **231 isolated node(s):** `../../bin/y.mjs`, `../registry.mjs`, `ADR-0034`, `eval/curate-roles/`, `eval/search.mjs (Search Eval)` (+226 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1192 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **13 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `cfg()` connect `feature/backlog.mjs` to `feature/setup.mjs`, `session-audit.mjs`, `.exec`, `report.mjs`, `g`, `feature/search.mjs`, `feature/check.mjs`, `serve.mjs`, `audit-history.mjs`, `Audit Measures System`, `session-audit.mjs`, `commit.mjs`, `feature/check.mjs`, `schema.mjs`, `serve.mjs`, `verify.mjs`, `feature/context.mjs`, `log-list.mjs`, `tmp`, `0037: Layer membership defined by intrinsic properties, priced by load cost`, `session-analysis.mjs`, `curate/bg.mjs`, `serve.mjs`, `role-map.mjs`, `judge-populations.mjs`, `map.test.mjs`, `feature/log-sweep.mjs`, `contract.test.mjs`, `cache.mjs`, `feature/context-check.mjs`, `feature/log-stub.mjs`, `sections.mjs`, `measure-kit.mjs`, `cfg`, `0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs`, `curate/bg.mjs`, `Memory: adapters`, `Guard Dispatch`, `Coding Standards`, `pure.test.mjs`, `Memory: role session context Specification`, `guard-reply.mjs`, `gate.test.mjs`, `Ollama Embeddings Decision`, `bank-use.test.mjs`, `inputs.mjs`, `Curate Pipeline Design`, `audit-session-cost.mjs`, `isoWeek`, `cfg`, `bank-memory`, `bank-memory`, `Memory: eval`?**
  _High betweenness centrality (0.060) - this node is a cross-community bridge._
- **Are the 4 inferred relationships involving `tmp()` (e.g. with `bank-guards.test.mjs` and `bank-lifecycle.test.mjs`) actually correct?**
  _`tmp()` has 4 INFERRED edges - model-reasoned connections that need verification._
- **What connects `../../bin/y.mjs`, `../registry.mjs`, `ADR-0034` to the rest of the system?**
  _231 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `feature/setup.mjs` be split into smaller, more focused modules?**
  _Cohesion score 0.03865120618419299 - nodes in this community are weakly interconnected._
- **Why does `Pstack: Models` connect `adapters.md` to `archive.mjs`, `parse`?**
  _High betweenness centrality (0.032) - this node is a cross-community bridge._

### Low-confidence Hints
_AMBIGUOUS edges — the extractor was unsure. Verify before acting on these._

- **What is the exact relationship between `Orca dispatch design proposal (2026-11-22)` and `pstack/models.md`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._
- **What is the exact relationship between `post-checkout Hook (hooks/git/post-checkout)` and `ADR 0044: Code Index Layering`?**
  _Edge tagged AMBIGUOUS (relation: references) - confidence is low._