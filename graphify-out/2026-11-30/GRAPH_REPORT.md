# Graph Report - luna-bank-framework  (2026-11-30)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 3934 nodes · 12404 edges · 192 communities (182 shown, 10 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 371 edges (avg confidence: 0.89)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `97557f65`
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
- One Item Per Run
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
- Subagent
- post-commit
- Driver Final Test Suite
- .exec
- Audit Working Directory (A/ and /tmp/)
- ADR 0036: Ollama as an optional external tool for note embeddings
- mermaid-theme.js
- .attachShadow
- 0042: Orchestrate: one item per run, tiered planning, auto as a mode
- 0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs
- test-reporter.mjs
- checkSwallow
- Subagent
- Driver Final Test Suite
- Audit Working Directory (A/ and /tmp/)
- ADR 0036: Ollama as an optional external tool for note embeddings
- Component Map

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
- `curate / Good drafts` --references--> `runFiles()`  [INFERRED]
  docs/spec/audit/instruments.md → bin/entity/run.mjs
- `bank-memory / Every platform` --references--> `logPlatform()`  [INFERRED]
  docs/spec/audit/instruments.md → bin/entity/log.mjs
- `Start here by task` --references--> `recent()`  [INFERRED]
  docs/map.md → bin/feature/recent.mjs
- `Setup for a new repo` --references--> `graphifyStep()`  [INFERRED]
  docs/spec/code-index/README.md → bin/feature/setup.mjs
- `Decisions` --references--> `pairUnits()`  [INFERRED]
  docs/adr/0043-curate-pipeline-shape.md → bin/feature/curate/sections.mjs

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

## Communities (192 total, 10 thin omitted)

### Community 0 - "feature/setup.mjs"
Cohesion: 0.06
Nodes (24): datesIn(), heldIn(), settledIn(), inBank(), NOW, NOW, NOW, NOW (+16 more)

### Community 1 - "session-analysis.mjs"
Cohesion: 0.06
Nodes (62): countFindings(), readFindings(), stepFolders(), runFiles(), movePre(), rj(), staged(), units() (+54 more)

### Community 2 - "session-audit.mjs"
Cohesion: 0.08
Nodes (67): noMatch(), ok(), P(), logLines(), normalized(), daysAgo(), ageText(), clock() (+59 more)

### Community 3 - "bank.test.mjs"
Cohesion: 0.04
Nodes (46): fakeGh(), put, setPrefix(), SHARED_BANK, syncSetup(), checkIn(), curateFx(), put (+38 more)

### Community 4 - "feature/check.mjs"
Cohesion: 0.06
Nodes (65): backfillKeys(), backlogOf(), bdir(), bdirRel(), byTaken(), clipBytes(), commentMs(), commentsOf() (+57 more)

### Community 5 - "ref_node_path"
Cohesion: 0.07
Nodes (62): run(), run(), file(), groupNames(), isOff(), offSet(), setOff(), SUBAGENT_SWITCHABLE (+54 more)

### Community 6 - "session-audit.mjs"
Cohesion: 0.04
Nodes (26): { t, repo, bank, put, withReal, withCustom, spawnReal }, child(), FILE_LINES_MAX, MOD, why(), whyBank(), clearDir(), put() (+18 more)

### Community 7 - "feature/search.mjs"
Cohesion: 0.07
Nodes (36): startWindowMs(), CLI_TIMEOUT_MS, RUN_FAILED_AFTER_MS, ALIAS, ALIASES, preflight(), preflightWorstMs(), routed() (+28 more)

### Community 8 - "audit-history.mjs"
Cohesion: 0.11
Nodes (50): { t, repo, withMode, withSharedMode, withReal, withCustom, spawnReal }, fakeGhBin(), getChildCtxRun(), getFakeGhBin(), getLookupFailRun(), getMainCtxRun(), getMarkedWorkerRun(), getSyncRepo() (+42 more)

### Community 9 - "today"
Cohesion: 0.08
Nodes (42): ITEM_ID, agySessionsDir(), auditDir(), BG_LOG_FILE, BG_OFF_FILE, BG_SKIP_FILE, cacheRoot(), dbPath() (+34 more)

### Community 10 - "check.test.mjs"
Cohesion: 0.07
Nodes (50): add(), attributeGrowth(), auditSubagents(), bashKey(), collect(), collectForks(), countTurns(), ctxOf() (+42 more)

### Community 11 - "feature/search.mjs"
Cohesion: 0.10
Nodes (45): CLI_SET, CLIS, DISPATCH_REL, escRe(), isSepRow(), modelNames(), parseModels(), parseTable() (+37 more)

### Community 12 - "Findings Data Schema"
Cohesion: 0.11
Nodes (46): roleSaveFiles(), appendRunEnd(), costText(), ERROR_MAX, FAIL_CLASSES, failClass(), infraBreaker(), noticeRun() (+38 more)

### Community 13 - "commit.mjs"
Cohesion: 0.10
Nodes (44): run(), stripInvalidFacts(), blobVec(), budgeted(), budgetError(), checked(), chunkNote(), cosine() (+36 more)

### Community 14 - "feature/check.mjs"
Cohesion: 0.06
Nodes (31): fileStub(), gb(), linked(), mkbank(), pstub(), put, addWt(), excludeFile() (+23 more)

### Community 15 - "measure-kit.mjs"
Cohesion: 0.11
Nodes (31): environment(), names, setup(), agyBin(), claudeBin(), claudeEnv(), cleanPath(), gitRepoWithHook() (+23 more)

### Community 16 - "feature/context.mjs"
Cohesion: 0.13
Nodes (36): run(), fileLines(), fileScore(), fileSessions(), realish(), repoRel(), repoRelAny(), whyOf() (+28 more)

### Community 17 - "serve.mjs"
Cohesion: 0.11
Nodes (33): rmLock(), isPidDead(), LOCK_NAME, lockPath(), lockPid(), lockToken(), refreshLock(), releaseLock() (+25 more)

### Community 18 - "verify.mjs"
Cohesion: 0.09
Nodes (31): AUDIT_DIR, bankItemOf(), DOCS_DIR, itemOfRel(), LAYERS, WORK_DIR, skillsHome(), AGENTS_DIR (+23 more)

### Community 19 - "Work: `work/<project>/`"
Cohesion: 0.14
Nodes (41): apFile(), appliedRow(), apply(), applyChosen(), applyVetoes(), bankSha(), buildPlan(), changedSince() (+33 more)

### Community 20 - "log-list.mjs"
Cohesion: 0.07
Nodes (42): Bank Memory Spec (README), adapters.md, ADR 0032: Memory Bank, ADR 0034: Backlog Replaces State, ADR 0036: Ollama Embeddings, ADR 0037: Layer Membership Definitions, ADR 0039: Work Layer Derived States, ADR 0040: Rule-Skill Boundary (+34 more)

### Community 21 - "prep.mjs"
Cohesion: 0.13
Nodes (34): ARCHIVE_SKILLS_DIR, CLAUDE_SKILLS_REL, descLines(), firstDescLine(), FRAMEWORK_COMMANDS_DIR, FRAMEWORK_SKILLS_DIR, frameworkSkills(), fullDesc() (+26 more)

### Community 22 - "ref_node_url"
Cohesion: 0.13
Nodes (36): run(), agyHooksStep(), agySkillsStep(), bankSkeleton(), claudeLinks(), colorStatus(), configAndCliLinks(), dependencyStep() (+28 more)

### Community 23 - "tmp"
Cohesion: 0.12
Nodes (30): isoWeek(), curateDir(), applyLists(), entryKind(), RUN_RE, runDate(), collect(), rowOf() (+22 more)

### Community 24 - "Ledger Lock Testing"
Cohesion: 0.12
Nodes (33): run(), appendComment(), claimedItem(), DISPATCHER_LANES, formatComment(), ID_MAX, itemPath(), resolveItemId() (+25 more)

### Community 25 - "driver.mjs"
Cohesion: 0.14
Nodes (29): run(), HANDLE_RE, isOrcaLaunch(), isSessionWorkerRole(), isValidHandle(), isWorkerRole(), isWorkerSession(), markWorkerSession() (+21 more)

### Community 26 - "feature/backlog.mjs"
Cohesion: 0.06
Nodes (21): ADAPTER_CLIS, ADAPTERS, ALLOWED, ENTRY, FAIL_MODE, hooksPath, hookTokens(), HOT_LAYERS (+13 more)

### Community 27 - "entity/guard.mjs"
Cohesion: 0.13
Nodes (24): readGuards(), byVersion(), eventsOf(), findGuard(), mine(), tally(), bank(), NOW (+16 more)

### Community 28 - "curate/bg.mjs"
Cohesion: 0.14
Nodes (28): BG_FORMS, run(), newRunId(), readUnits(), ROLE_STEP, runDir(), runExists(), runFilesOrFlat() (+20 more)

### Community 29 - "serve.mjs"
Cohesion: 0.12
Nodes (27): appendSignal(), clip(), DETAIL_MAX, pruneSignals(), readSignals(), shape(), SIGNAL_EFFECTS, SIGNAL_KINDS (+19 more)

### Community 30 - "guard-check.mjs"
Cohesion: 0.16
Nodes (27): extractFactSource(), factSources(), fieldProblems(), indexItems(), isInvalid(), isInvalidFactLine(), knowledgeFiles(), noteDir() (+19 more)

### Community 31 - "guard-check.mjs"
Cohesion: 0.15
Nodes (24): run(), actionLedgerDir(), actionLedgerFile(), appendAction(), cleanLine(), cleanToken(), clipUtf8(), detectCli() (+16 more)

### Community 32 - "driver.mjs"
Cohesion: 0.15
Nodes (22): appendRows(), endsWithNewline(), historyPath(), ISO_WEEK_RE, lastEndedWeek(), lastSnapshotAt(), LEGACY_AUDIT_REL, migrateAudit() (+14 more)

### Community 33 - "map.test.mjs"
Cohesion: 0.14
Nodes (27): finish(), agentFiles(), analyseSession(), k(), M(), main(), readMeta(), render() (+19 more)

### Community 34 - "feature/log-sweep.mjs"
Cohesion: 0.12
Nodes (29): LAYER, validateReport(), ANY_SKILL_RE, setDraftFm(), skillName(), skillRe(), skillTargetRe(), check() (+21 more)

### Community 35 - "commit.mjs"
Cohesion: 0.14
Nodes (29): logOf(), archiveOne(), archiveProof(), arr(), combineByTarget(), exists(), fsyncDir(), hold() (+21 more)

### Community 36 - "ledger.mjs"
Cohesion: 0.14
Nodes (26): run(), AGENT_TOOLS, CLI_MAP, extractStartEntry(), handleOrcaWorkerDone(), handleOrcaWorkerStart(), handlePrOpen(), handleSubagentDispatch() (+18 more)

### Community 37 - "Skill Usage Tracking"
Cohesion: 0.13
Nodes (21): hasMatch(), input(), matchError(), matchGuard(), test, pathOf(), texts(), vals() (+13 more)

### Community 38 - "feature/context-check.mjs"
Cohesion: 0.08
Nodes (27): Agent: Implementer, Skill: Delegate to Subagent, Reference: Orchestrate Auto, Reference: Orchestrate Planning, Skill: Orchestrate SKILL.md, Judgment-Based Agent Roles, Auto Mode as Argument, Agent Isolation Hook (+19 more)

### Community 39 - "Memory Bank ADRs"
Cohesion: 0.22
Nodes (28): weekBounds(), clip(), contentText(), dayAt(), JUDGE_IDS, JUDGE_REGISTRY, noPop(), okPop() (+20 more)

### Community 40 - "role-map.mjs"
Cohesion: 0.15
Nodes (27): backlogLine(), extractSignals(), fitSection(), ITEM_USES, lineBytes(), renderFiles(), renderItems(), STUB_MARK (+19 more)

### Community 41 - "feature/log-stub.mjs"
Cohesion: 0.15
Nodes (28): BANK_JS, check(), extractStep(), failNoRun(), firstBad(), lines(), markReady(), noiseOnlySteps() (+20 more)

### Community 42 - "sections.mjs"
Cohesion: 0.11
Nodes (23): CELLS, CHECK_FILE, CLIS, declVersion(), EFFECTS, EVENTS, FIXTURE_NAME_RE, GUARD_BODY_MAX (+15 more)

### Community 43 - "Item Sync State"
Cohesion: 0.08
Nodes (9): CLASSES, NOW, NOW, KINDS, perPlatform(), NOW, compute(), emitScope() (+1 more)

### Community 44 - "cfg"
Cohesion: 0.11
Nodes (27): agents/dumbee.md, agents/researcher.md, agents/reviewer.md, agents/thinker.md, CLAUDE.md, agents/implementer.md, pstack/bank.md, pstack/orca.md (+19 more)

### Community 45 - "setup-helpers.mjs"
Cohesion: 0.09
Nodes (17): compute(), LAYERS, ROWS, compute(), DRAFT_LAYERS, reasonKey(), compute(), OK (+9 more)

### Community 46 - "parse"
Cohesion: 0.15
Nodes (21): NOW, genFmArray(), genFmKey(), genFmKv(), genFmScalar(), genPlainBody(), genShellArgv(), genShellFlags() (+13 more)

### Community 47 - "Cost"
Cohesion: 0.21
Nodes (25): adapterCfg(), adapterMs(), bank(), canonInput(), canonTool(), CONFIG_PATH, detach(), dump() (+17 more)

### Community 48 - "curate/bg.mjs"
Cohesion: 0.14
Nodes (15): HISTORY_REL, FOREVER, GROUPING, loadKinds(), missingFields(), pick(), project(), runMeasure() (+7 more)

### Community 49 - "feature/sync.mjs"
Cohesion: 0.11
Nodes (26): docs/spec/memory/README.md, agent-isolation hook, Backlog lane, bank backlog, check-playbooks.mjs, Dispatch, figure-it-out playbook, git-guard hook (+18 more)

### Community 50 - "fs.mjs"
Cohesion: 0.18
Nodes (22): guardRun(), parseRun(), readHookJson(), run(), SUBS, answer(), CHECK(), dispatch() (+14 more)

### Community 51 - "Bank (memory data repo)"
Cohesion: 0.10
Nodes (11): compute(), compute(), KINDS, ROWS, compute(), compute(), median(), percentile() (+3 more)

### Community 52 - "entity/guard.mjs"
Cohesion: 0.10
Nodes (24): Config Defaults (Timeouts and Windows), ADR 0033: Curate Trace and Signals, ADR 0043: Curate Pipeline Shape, Curate Pipeline Documentation, ADR 0033: Curate Trace and Signals, Curate Role Split Proposal (2026-10-24), Curate Failure Modes Audit, adapters.md (curate refs) (+16 more)

### Community 53 - "Memory: adapters"
Cohesion: 0.15
Nodes (19): CLASSES, buildRolePrompt(), ROLE_SECTIONS, LABELS, STATUSES, validateBatch(), curatableLines(), EXTRACT_SECTIONS (+11 more)

### Community 54 - "Repo Grep Overview"
Cohesion: 0.17
Nodes (20): commandText(), runsCommand(), bashSearch(), claudeScan(), claudeSession(), isZeroHit(), opencodeScan(), projectOf() (+12 more)

### Community 55 - "Bank Guard Checks"
Cohesion: 0.14
Nodes (19): CHECK_DECL(), checkDataIn(), checkGuard(), DECL(), guard(), guardRaw(), inHome(), pluginFix() (+11 more)

### Community 56 - "Module Catalog Spec"
Cohesion: 0.19
Nodes (22): opencodeDbPath(), claudeCalls(), collectAgy(), collectClaude(), collectOpencode(), compareMeasure(), computeMeasures(), isoWeek() (+14 more)

### Community 57 - "feature/uninstall.mjs"
Cohesion: 0.09
Nodes (13): blockBank(), brokenCtx(), brokenFw(), guardRun(), PRE, REPO_ROOT, staleBank(), STOP (+5 more)

### Community 58 - "Curate Run Findings"
Cohesion: 0.20
Nodes (20): appendFinding(), dropItems(), firstBy(), cleanJson(), dedupeManifestClaims(), F(), mergeDraftTargets(), notesMissingCreated() (+12 more)

### Community 59 - "Guard Dispatch"
Cohesion: 0.20
Nodes (22): isDraftLayer(), archiveSourceFiles(), applyLines(), archiveResolved(), commit(), commitMessage(), CURATE_COMMIT_PREFIX, decisionsOf() (+14 more)

### Community 60 - "Coding Standards"
Cohesion: 0.11
Nodes (13): invalidDate(), compute(), compute(), hasPreRemovalPiWeek(), CLEARED, compute(), NOW, OVERLAP_CUTOFF_EDGE (+5 more)

### Community 61 - "pure.test.mjs"
Cohesion: 0.17
Nodes (17): BY_LAYER, CURATE_RUN_V1, CURATE_RUN_V2, GUARD_V1, KIND_TABLE, missingPaths(), sampleRow(), bare() (+9 more)

### Community 62 - "knowledge-notes-unread-90d.mjs"
Cohesion: 0.13
Nodes (12): COLLECTORS, COMMON, HERE, ROOT, compute(), rowTokens(), MEASURES, cut() (+4 more)

### Community 63 - "guard-dispatch.test.mjs"
Cohesion: 0.12
Nodes (20): collect(), freshRows(), id(), agyStage(), args(), call(), claudeRoot(), full() (+12 more)

### Community 64 - "testkit.mjs"
Cohesion: 0.19
Nodes (19): agyRows(), claudeRows(), claudeSessionRows(), opencodeRows(), projectOf(), projects, readMeta(), rootOf() (+11 more)

### Community 65 - "curate-accept-share.mjs"
Cohesion: 0.13
Nodes (17): adapterCfg(), agyDir(), canonicalEvent(), configPath, denyOf(), findTranscript(), HANDLERS, hasUserInput() (+9 more)

### Community 66 - "guard-reply.mjs"
Cohesion: 0.12
Nodes (16): listed, rawArgs, run(), agentIsolation(), ALIASES, COMMANDS, Opencode Adapter Integration, hooks/hooks.json (+8 more)

### Community 67 - "guard-dispatch.mjs"
Cohesion: 0.11
Nodes (13): envOf(), fakeGh(), MERGED, RUNNER, setup(), SHARED_BANK, SHARED_BIN, SHARED_CD (+5 more)

### Community 68 - "Luna Bank Framework Map"
Cohesion: 0.21
Nodes (20): catPaths(), END_EVENTS, esc(), gitAddPaths(), matchHeadLogs(), newScan(), noteBash(), noteTime() (+12 more)

### Community 69 - "gate.test.mjs"
Cohesion: 0.19
Nodes (16): claudeSessions(), applies(), claudeRecords(), cmdText(), idOf(), isNoiseContent(), isNoiseText(), jsonl() (+8 more)

### Community 70 - "backlog-sync.test.mjs"
Cohesion: 0.14
Nodes (17): run(), run(), orcaTerminalHandle(), collect(), contextCheck(), TURN_EVENTS, turnNudge(), logStub() (+9 more)

### Community 71 - "Steps"
Cohesion: 0.22
Nodes (16): run(), AGY_HOOK_KEY, agyHooksFile(), agyHookSpec(), DRY, pointsTo(), removeAgyHooks(), removeAgyLinks() (+8 more)

### Community 72 - "run-state.mjs"
Cohesion: 0.11
Nodes (20): Run State Entity Test Suite, Apply Test Suite, Archive Module, Archive Test Suite, Background Curate Module, Commit Stamp Test Suite, Commit Test Suite, Prep Module (+12 more)

### Community 73 - "audit-history.mjs"
Cohesion: 0.14
Nodes (10): stubToolErrors(), compute(), ROWS, compute(), compute(), share(), compute(), CATEGORIES (+2 more)

### Community 74 - "commit.mjs"
Cohesion: 0.12
Nodes (20): Map Skill (commands/map/SKILL.md), ADR 0044: Code Index Layering, docs/goals.md, Repository Map (docs/map.md), Graphify Policy (docs/policies/graphify.md), Asking, Code index: how this code space is indexed and asked, Code Index Spec (+12 more)

### Community 75 - "measure-run.mjs"
Cohesion: 0.12
Nodes (20): ADR 0032: Memory Bank, ADR 0034: Backlog Replaces State, ADR 0036: Ollama Embeddings, ADR 0039: Work Layer Derived States, ADR 0041: Guards Definition and Engine, Goals Document, Audit Spec, Guards Spec (+12 more)

### Community 76 - "cache.mjs"
Cohesion: 0.15
Nodes (16): BAND, buildSpec(), catalog(), cut(), drift(), LAYERS, REPO, role() (+8 more)

### Community 77 - "feature/skill-use.mjs"
Cohesion: 0.22
Nodes (16): RELOAD, run(), isOurs(), lst(), projectSkillsHome(), rp(), excludeLinks(), linkScope() (+8 more)

### Community 78 - "test-select.mjs"
Cohesion: 0.16
Nodes (15): run(), args, BANK, bodyCache, computeRefs(), guide(), GUIDE_BUILD_ARGS, GUIDE_TYPES (+7 more)

### Community 79 - "Audit framework spec"
Cohesion: 0.12
Nodes (19): Ledger Entity Test Suite, Driver Test Suite, Inputs Test Suite, Repair Test Suite, Repo Grep Test Suite, Runner Test Suite, Validate Test Suite, Verify Test Suite (+11 more)

### Community 80 - "Ollama Embeddings Decision"
Cohesion: 0.18
Nodes (13): CLEAN_TYPE_SET, compute(), CLEAN_TYPE_SET, compute(), CLEAN_TYPES, hasPreRemovalPiMonth(), month(), parseCleanTokens() (+5 more)

### Community 81 - "skill-use.test.mjs"
Cohesion: 0.31
Nodes (17): closedTargets(), deriveLane(), doneChecker(), doneNames(), intentOf(), isOpen(), itemIntent(), items() (+9 more)

### Community 82 - "Audit framework spec"
Cohesion: 0.16
Nodes (13): MOMENT_OF, composeReply(), DEFAULT, eventOf(), keep(), line(), NONE, plain() (+5 more)

### Community 83 - "capture-measure.mjs"
Cohesion: 0.22
Nodes (16): countKeywords(), expandHome(), extractKeywords(), gitLogHits(), gitRoot(), grepMs(), makeTop(), NO_REPO_PATH (+8 more)

### Community 84 - "bank-use.test.mjs"
Cohesion: 0.20
Nodes (17): agyDir(), applies(), decodeArg(), decodeArgs(), extractUserText(), idOf(), lastCreatedAt(), logsTranscript() (+9 more)

### Community 85 - "inputs.mjs"
Cohesion: 0.15
Nodes (18): 0044: Code-index layering, 0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand, ADR 0032: Memory Bank layers, ADR 0039: work layer derived states, docs/spec/code-index/README.md (code-index spec), Context, Decisions, docs/map.md (orientation layer) (+10 more)

### Community 86 - "Curate Pipeline Design"
Cohesion: 0.22
Nodes (17): Guard engine overview (10-guard-engine.html), Proposal 2026-11-06: guard engine v2, CLI effect parity matrix, bank check (guard lint and fixtures), Bank guard, Cell (supported moment and effect pair), check.mjs (guard check script), Guard dispatcher (bank guard run) (+9 more)

### Community 87 - "bank-use.test.mjs"
Cohesion: 0.21
Nodes (13): run(), mkrun(), args2(), curateBg(), GATE_SKIP_NOTICE, noteSkip(), runChain(), spawned() (+5 more)

### Community 88 - "protocol.md"
Cohesion: 0.24
Nodes (14): run(), firstLine(), GIT_ENV, pushBank(), runGit(), secretIn(), secretOf(), snapshotBank() (+6 more)

### Community 89 - "capture-measure.mjs"
Cohesion: 0.20
Nodes (16): readProjectItems(), ISO_WEEK_RE, MONTH_RE, buildMeasureComparison(), classifyChangeType(), CODE_PREFIXES, computeSessionCosts(), findCitingFixItems() (+8 more)

### Community 90 - "bank-use.test.mjs"
Cohesion: 0.12
Nodes (9): NOW, POST, ROWS, V1, NOW, POST, ROWS, V1 (+1 more)

### Community 91 - "Bank (memory data repo)"
Cohesion: 0.14
Nodes (12): addGuard(), AFTER, BLOCK, ev(), go(), NOW, PROMPT, scoped() (+4 more)

### Community 92 - "measures.mjs"
Cohesion: 0.14
Nodes (15): Adapter (host-to-bank event mapper), Close Agy Adapter Gaps Backlog, Context Injection, Bank Goals, Bank Map, Hook Standards Policy, Agent Isolation Hook Proposal, CLI Effect Parity Matrix (+7 more)

### Community 93 - "dependency-install.mjs"
Cohesion: 0.26
Nodes (14): run(), addVerb(), entryPath(), handoffMain(), HEADER, listVerb(), lockOpts(), oneLine() (+6 more)

### Community 94 - "audit-bank-scan.mjs"
Cohesion: 0.27
Nodes (16): causeWarning(), claimKey(), claimPath(), closeItem(), itemRel(), linkOf(), linkText(), ownerOf() (+8 more)

### Community 95 - "Code index: how this code space is indexed and asked"
Cohesion: 0.12
Nodes (12): perPlatformSessions(), cacheHit(), GAPS, NOW, POST, ROWS, tok, GAPS (+4 more)

### Community 96 - "Dispatch Timeout Guards"
Cohesion: 0.17
Nodes (12): any(), bank, env, FAILED_COOLDOWN_MS, logs(), logsOn(), mkrun(), readyRun() (+4 more)

### Community 97 - "isoWeek"
Cohesion: 0.22
Nodes (13): grepOut(), grepRepo(), makeRepo(), makeRun(), nextRun(), realTool(), repoBank(), runGrepInProc() (+5 more)

### Community 98 - "guard-limits.mjs"
Cohesion: 0.13
Nodes (15): map/backlog-and-orchestrate.md, map/bank-ui.md, Code architecture, map/conventions.md, map/data-layout.md, Annotated directory tree, map/curate.md, config/defaults.json (+7 more)

### Community 99 - "cfg"
Cohesion: 0.13
Nodes (15): adapters.md, agents/lead.md, onboard-agy-onto-the-bank-2026-11-24.md, role-session-context-spec.md, worker-sessions-get-subagent-context-2026-11-25.md, sessionstart-context-not-in-subagents.md, commands/brainstormer/SKILL.md, commands/dispatcher/SKILL.md (+7 more)

### Community 100 - "GitHub PR Utilities"
Cohesion: 0.23
Nodes (12): run(), judgeDir(), shiftWeek(), judges(), judgeMain(), mapPool(), parseArgs(), parseJudgeOutput() (+4 more)

### Community 101 - "guard-block-fires-per-session.mjs"
Cohesion: 0.22
Nodes (12): run(), KINDS, ARG, GIT, gitGuard(), verb(), defaultBranch(), ghJson() (+4 more)

### Community 102 - "guard-inject-fires-per-session.mjs"
Cohesion: 0.14
Nodes (11): agyDir, claudeDir, NOW, NOW_ISO, opencodeDbPath, PAST, PAST_WEEK, put (+3 more)

### Community 103 - "parse"
Cohesion: 0.19
Nodes (14): Claude CLI, docs/reference/eval-pilot-design.md, Budget tuning, eval/curate-roles/, Memory: eval, eval/questions.mjs, eval/README.md, Reference (+6 more)

### Community 104 - "0032-memory-bank.md"
Cohesion: 0.13
Nodes (15): 0. Invoke, mode and Entry gate, 1. Decide, 2. Split, 2a. Item and worktree, 2b. Find plan and 2c. Tier, 2d. Plan (complex), 2e. Plan check and split, 2f. Resume and 2g. Fresh split (+7 more)

### Community 105 - "Quality"
Cohesion: 0.20
Nodes (12): canStartRegex(), checkAddedComments(), HASH_EXTS, hasShebang(), isAllowedComment(), JS_EXTS, parseDiff(), REGEX_PREV_KEYWORDS (+4 more)

### Community 106 - "Config Loading"
Cohesion: 0.24
Nodes (13): agent-skills/utility/project-standard/SKILL.md, docs/goals.md, docs/policies/design-standards.md, docs/spec/audit/README.md, Design review, Diagnosis, Eval, How the activities connect (+5 more)

### Community 107 - "checkParity"
Cohesion: 0.32
Nodes (12): run(), sessionEnded(), eligible(), indexStubs(), lockDir(), markSeen(), readSeen(), runSweep() (+4 more)

### Community 108 - "report.mjs"
Cohesion: 0.14
Nodes (14): /log SKILL.md, /overview SKILL.md, Bank Storage Layout, log-sweep, SessionStart Hook Event, skills-sync, Worker Roles (reviewer, implementer, researcher, thinker, dumbee), Data and Storage Layout (+6 more)

### Community 109 - "Adapter Command Parity"
Cohesion: 0.14
Nodes (14): Project Index, ADR 0033: Curate Trace and Signals, ADR 0035: Session Error Signals, ADR 0037: Layer Membership Definitions, ADR 0040: Rule/Skill Boundary, ADR 0045: Orchestrator Picks Per-Unit Effort, Curator Spec, Orchestrate Spec (+6 more)

### Community 110 - "Component Architecture Map"
Cohesion: 0.30
Nodes (12): burn(), dbBurn(), decodeGeneration(), DEFAULT_DIR, genBlob(), main(), render(), tagged() (+4 more)

### Community 111 - "cmd/guard.mjs"
Cohesion: 0.19
Nodes (13): agy adapter, docs/reports/2026-11-25-agy-adapter-audit-report.md, BANK_DUMP_EVENTS, BANK_FRAMEWORK, bank setup (writes luna-bank hook entry), bank uninstall (removes luna-bank hook entry), bank:work/luna-bank-framework/backlog/close-agy-adapter-gaps.md, ~/.gemini/config/hooks.json (+5 more)

### Community 112 - "walkFiles"
Cohesion: 0.18
Nodes (13): isPiStub(), logPlatform(), stubLogWrites(), bank-memory / No repeated mistakes, bank-memory / Not misled, bank-memory / Right requirement, curate / Reliable, curate / Survives (+5 more)

### Community 113 - "graphFrom"
Cohesion: 0.24
Nodes (10): ctx(), iso(), line(), NOW, ocCtx(), ocDb(), put, result() (+2 more)

### Community 114 - "0032: One memory bank, shared by all projects and CLIs, curated manually"
Cohesion: 0.31
Nodes (12): buildTranscriptLookup(), collect(), endedRunsForProject(), isPrMerge(), isRunEnd(), messageText(), parsePr(), agyDir() (+4 more)

### Community 115 - "pstackSheetsStep"
Cohesion: 0.15
Nodes (5): CLEAN, ROWS, CLEAN, ROWS, perRunFindings()

### Community 116 - "walkFiles"
Cohesion: 0.18
Nodes (8): bank, cache, chainFx(), env, lockDir, mkready(), reset(), skipFile

### Community 117 - "0033: Curate keeps a trace of every candidate and reads mechanical session signals"
Cohesion: 0.17
Nodes (13): CLAUDE.md, context-check, Exit Code Conventions, git-guard, Guard Dispatcher, Hook Commands (log-stub, context-check, git-guard, log-sweep), log-stub, PostToolUse Hook Event (+5 more)

### Community 118 - "0035: Stub signals carry tool error text; session log uses a fixed template"
Cohesion: 0.15
Nodes (13): Appendix: judge prompts, J10 Captured: repeat after curation, J11 Used: which items applied, J12 Valuable: answer meets the item, J1 Verified: PR body facts, J2 No bugs from the process: catchable fix, J3 Consistency: run kind, J4 No repeated mistakes: recurrence (+5 more)

### Community 119 - "0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand"
Cohesion: 0.15
Nodes (13): Audit framework spec, Automation, Charter proposals: ground truth and out of scope, Cost, Owner decisions, Piece 1: the standard, Piece 2: the audit set, Piece 4: the policy and register (+5 more)

### Community 120 - "bank-memory"
Cohesion: 0.18
Nodes (10): BANK_CLI, EVENTS, fail(), file, o, once(), parseArgs(), ROOT (+2 more)

### Community 121 - "Memory: eval"
Cohesion: 0.17
Nodes (8): baseEnv, fakeBin, fresh(), fxCache, here, home, p1Records, writeTranscript()

### Community 122 - "0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand"
Cohesion: 0.18
Nodes (4): loadJudgePrompts(), SPEC_PATH, makeStubAgy(), makeStubGh()

### Community 123 - "0035: Stub signals carry tool error text; session log uses a fixed template"
Cohesion: 0.23
Nodes (9): fakeBin, iso(), measure(), measureBank(), mkBank(), put(), rows(), runDir() (+1 more)

### Community 124 - "0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand"
Cohesion: 0.24
Nodes (7): Curate Commit Module, Curate Background Runs, Curate Decision Ledger, Curate Funnel, Curate Role Split, Curate Source Lifecycle, Curate User Gate

### Community 125 - "0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand"
Cohesion: 0.39
Nodes (12): checkState(), contextState(), migrateTrash(), move(), perBankTrash(), purgeKind(), purgeTrash(), restore() (+4 more)

### Community 126 - "bank-memory"
Cohesion: 0.26
Nodes (10): gitMs(), graphify rules, docs/spec/code-index/README.md, graphify-out/graph.json, CODE_DIRS, codeChangedSince(), git(), gitRepoState() (+2 more)

### Community 127 - "Memory: eval"
Cohesion: 0.17
Nodes (10): 0034: Backlog of plain files in the bank replaces state.md and branch states, Consequences, Context, Decision, Rejected options, 0039: Work layer: links mean ownership, item state is derived, Consequences, Context (+2 more)

### Community 128 - "cmd/agent-isolation.mjs"
Cohesion: 0.24
Nodes (12): Backlog and Orchestration (map section), ADR 0034: backlog replaces state, Agent isolation copy (.claude/worktrees/agent-<id>), Backlog item system (lanes, claims, comments, idle tiers), bin/feature/backlog-sync.mjs, bank setup (pstackSheetsStep, pstackAgyStep), docs/map.md (router), Item worktree (.worktrees/<slug>-<MMDD>) (+4 more)

### Community 129 - "fakeGroup"
Cohesion: 0.17
Nodes (12): 2. Dispatcher entry, 3. Target and decide, 5. Record signals, 6. Read: list, show, absence, Code versus intent, Interfaces, Invariants, Memory: guards (+4 more)

### Community 130 - "color.mjs"
Cohesion: 0.20
Nodes (10): opencode Adapter (bank.js), bank.mjs CLI Entry, 0038: pi coding agent support via a user-level bank extension, Alternatives considered, Consequences, Context, Decision, pi Event Mapping (+2 more)

### Community 131 - "work layer (task and session state)"
Cohesion: 0.27
Nodes (11): agent-skills/audit/audit-knowledge/SKILL.md, Audit spec, docs/goals.md, docs/proposals/2026-11-16-audit-snapshot-topic-measures.md, Audit instruments, Bar, Step 1: Collect a snapshot, Step 3: Judge and record an audit (+3 more)

### Community 132 - ".exec"
Cohesion: 0.36
Nodes (9): run(), recentLines(), cwdSpelling(), recent(), recentFile(), recentMain(), cap(), repoRoot() (+1 more)

### Community 133 - "report.mjs"
Cohesion: 0.42
Nodes (8): DEPENDENCY_SKILLS, fetchSkill(), validateSkillContent(), download(), entry(), inspectExisting(), installDependencySkills(), writeSkill()

### Community 134 - "sessions-per-week.mjs"
Cohesion: 0.18
Nodes (7): claudeDir, NOW, NOW_ISO, opencodeDbPath, PAST, PAST_WEEK, put

### Community 135 - "Audit Measures System"
Cohesion: 0.33
Nodes (9): AGENT_ROLE_GROUP, compute(), hasNamedRole(), isRootRow(), mapAgentToGroup(), normalizeRole(), resolveItem(), roleGroupOf() (+1 more)

### Community 136 - "post-checkout"
Cohesion: 0.25
Nodes (11): 0045: Orchestrator picks per-unit effort, DEFAULT: bank backlog comment recording each effort choice, Proposal 2026-11-23-orchestrator-picks-model-tier.md, bin/entity/pstack-models.mjs lint, Opencode default variant (bare provider/model), Proposal 2026-11-22-orca-dispatch-design-proposal.md (line 32 effort clause, reversed), Per-unit effort selection starting from default effort medium, poteto-mode SKILL.md ('Match the model to the job') (+3 more)

### Community 137 - "cmd/guard.mjs"
Cohesion: 0.20
Nodes (11): docs/overview/11-backlog-orchestrate.html, Orca dispatch design proposal (2026-11-22), Orchestrator picks model tier proposal (2026-11-23), Specs as behaviour contracts proposal (2026-11-23), ADR 0042 orchestrate one-item loop, ADR 0045 orchestrator picks per-unit effort, docs/goals.md, pstack/models.md (+3 more)

### Community 138 - "search-index.test.mjs"
Cohesion: 0.18
Nodes (11): Code versus intent, Interfaces, Invariants, Memory: adapters, Open, Parity, Purpose, Reference (+3 more)

### Community 139 - "One Item Per Run"
Cohesion: 0.24
Nodes (5): bankRoot(), dispatched(), newWorld(), W, writeSessionPid()

### Community 140 - "0032: One memory bank, shared by all projects and CLIs, curated manually"
Cohesion: 0.29
Nodes (10): backlogItemOf(), bodyOf(), firstBlockedReason(), git(), indexFiles(), stampOf(), statusCounts(), uiStateSnapshot() (+2 more)

### Community 141 - "0036: Ollama as an optional external tool for note embeddings"
Cohesion: 0.20
Nodes (10): bankFile(), safe(), 10. Check, 11. UI, 2. Context switch, 6. Stub and sweep, 7. Recent, 8. Search (+2 more)

### Community 142 - "0040: Rule/skill boundary as retrieval reachability"
Cohesion: 0.20
Nodes (8): NOW, NOW_ISO, OLDER_DATE, OLDER_ISO, OLDER_WEEK, PAST_DATE, PAST_ISO, PAST_WEEK

### Community 143 - "0041: Guards: definition, two effects, one declaration for every CLI, authored by hand"
Cohesion: 0.20
Nodes (10): Audit instruments, bank-memory / Every platform, bank-memory / Used, History rows, Judge instrument, Precondition, Prior audit, Shared conventions (+2 more)

### Community 144 - "Prompt-change testing ladder"
Cohesion: 0.20
Nodes (10): 10. Session end, 1. Install, 2. Session start: main inject, 3. Session start: background jobs, 5. Prompt submit, 6. Before tool, 7. After tool, 8. Turn end: context check (+2 more)

### Community 145 - "post-merge"
Cohesion: 0.20
Nodes (10): Bank layout, Code versus intent, File formats, Interfaces, Memory: bank, Open, Purpose, Reference (+2 more)

### Community 146 - "pstackSheetsStep"
Cohesion: 0.33
Nodes (8): compareRatchet(), DEFAULT_RATCHET, formatTable(), main(), parseStrictErrors(), REPO_ROOT, runTsc(), LAYERS

### Community 147 - "walkFiles"
Cohesion: 0.20
Nodes (9): compilerOptions, allowJs, checkJs, module, moduleResolution, noEmit, strict, target (+1 more)

### Community 148 - "Bank UI Documentation"
Cohesion: 0.22
Nodes (6): AGY_UNK, GAPS, NOW, POST, ROWS, tok

### Community 149 - "0033: Curate keeps a trace of every candidate and reads mechanical session signals"
Cohesion: 0.42
Nodes (6): claim(), DISPATCH_TIMEOUT_MS(), marker(), safe(), unclaimed(), withDeadline()

### Community 150 - "0035: Stub signals carry tool error text; session log uses a fixed template"
Cohesion: 0.42
Nodes (8): estimateCost(), parseDirectory(), priceFor(), priceTable(), readSummaries(), readTranscript(), sessionUsage(), topModel()

### Community 151 - "0037: Layer membership defined by intrinsic properties, priced by load cost"
Cohesion: 0.25
Nodes (6): applies(), opencodeRecords(), read(), SESSION_TABLES, SWEEP_EVENT, V2_TOOLS

### Community 152 - "cmd/agent-isolation.mjs"
Cohesion: 0.22
Nodes (9): bank-memory / Faster, bank-memory / Lean context, bank-memory / Worth its context, Cost, curate / Cost per kept item, curate / Valuable, orchestrate / Lean process, orchestrate / Lower cost at kept quality (+1 more)

### Community 153 - "walkFiles"
Cohesion: 0.29
Nodes (8): audit snapshot command, backlog sync command, bank context command, curate-bg command, log-sweep command, Orca launch (ORCA_AGENT_LAUNCH), SessionStart (agy event), skills-sync command

### Community 154 - "Layer Architecture (cmd → feature → entity → infra → source)"
Cohesion: 0.25
Nodes (8): context-check command, git-guard command, guard run command, PostToolUse (agy event), PreInvocation (agy event), PreToolUse (agy event), Stop (agy event), sync command

### Community 155 - "0042: Orchestrate: one item per run, tiered planning, auto as a mode"
Cohesion: 0.25
Nodes (5): CODE, KEPT, NEAR, OUT, S

### Community 156 - "Subagent"
Cohesion: 0.25
Nodes (8): ADR 0032: One memory bank, shared by all projects and CLIs, curated manually, ADR 0033: Curate keeps a trace of every candidate and reads mechanical session signals, ADR 0034: Backlog of plain files in the bank replaces state.md and branch states, ADR 0035: Stub signals carry tool error text; session log uses a fixed template, ADR 0037: Layer membership defined by intrinsic properties, priced by load cost, ADR 0039: Work layer: links mean ownership, item state is derived, ADR 0040: Rule/skill boundary as retrieval reachability, ADR 0041: Guards: definition, two effects, one declaration for every CLI, authored by hand

### Community 157 - "layerOf"
Cohesion: 0.29
Nodes (6): Orchestrate SKILL.md, Recount Scripts (D/ directory), docs/goals.md, Audit Snapshot Topic Measures Proposal, references/auto.md, references/planning.md

### Community 158 - "One Item Per Run"
Cohesion: 0.29
Nodes (7): adapterCallsCommand(), adapterCommands(), checkParity(), escRe(), hookCommands(), parseParityTable(), registeredCommands()

### Community 159 - "0040: Rule/skill boundary as retrieval reachability"
Cohesion: 0.33
Nodes (7): boundaryFiles(), isScopeSource(), scopeFiles(), src(), toolFiles(), walkFiles(), Boundaries and conventions

### Community 160 - "post-merge"
Cohesion: 0.33
Nodes (7): Audit Measures System, Curate Rows (curate-end, curate-run v3), Judge Instruments (J1-J12), Platform Classification, Orchestrate vs Pstack Rater Brief, Session Cost Rows, Shared Populations (PRs, Transcripts, Logs, Stubs)

### Community 161 - "claude.test.mjs"
Cohesion: 0.29
Nodes (7): Automation, bank-memory / Knowledge measures (snapshot history), curate / Captured, curate / Good drafts, orchestrate / Autonomy, orchestrate / Flexibility, orchestrate / High confidence

### Community 163 - "0033: Curate keeps a trace of every candidate and reads mechanical session signals"
Cohesion: 0.47
Nodes (6): checkBoundary(), checkTools(), graphFrom(), graphOf(), importSpecs(), resolveSpec()

### Community 164 - "0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs"
Cohesion: 0.33
Nodes (6): checkHot(), checkRoot(), designFiles(), isDesignSource(), layerOf(), walkHot()

### Community 165 - "color.mjs"
Cohesion: 0.33
Nodes (6): Brief Design (Verbatim Decisions + Line Ranges), One Item Per Run, Verify After Every Call, Worktree Isolation, Proposal: Orchestrate Briefs, Proposal: Orchestrate One Item

### Community 166 - "0033: Curate keeps a trace of every candidate and reads mechanical session signals"
Cohesion: 0.33
Nodes (6): 0032: One memory bank, shared by all projects and CLIs, curated manually, Amendment (2026-11-08): background curate, Consequences, Context, Decision, Rejected options

### Community 167 - "session-cost.mjs"
Cohesion: 0.33
Nodes (5): 0036: Ollama as an optional external tool for note embeddings, Alternatives considered, Consequences, Context, Decision

### Community 168 - "Layer Architecture (cmd → feature → entity → infra → source)"
Cohesion: 0.33
Nodes (5): 0040: Rule/skill boundary as retrieval reachability, Consequences, Context, Decision, Rejected options

### Community 169 - "0042: Orchestrate: one item per run, tiered planning, auto as a mode"
Cohesion: 0.33
Nodes (5): 0041: Guards: definition, two effects, one declaration for every CLI, authored by hand, Consequences, Context, Decisions, Superseded

### Community 171 - "Subagent"
Cohesion: 0.50
Nodes (5): checkCmdThin(), checkImports(), findCycle(), importViolations(), isCmdInfra()

### Community 172 - "post-commit"
Cohesion: 0.40
Nodes (5): curate-drafter Agent, curate-extractor Agent, curate-writer Agent, commands/curate/SKILL.md (Curate Skill), Writer Manifest Schema

### Community 173 - "Driver Final Test Suite"
Cohesion: 0.40
Nodes (5): Dashboard Cards (Bank Check + Session Context), Guards View, Kanban Board, Trash System, Bank UI Documentation

### Community 174 - ".exec"
Cohesion: 0.40
Nodes (5): 0033: Curate keeps a trace of every candidate and reads mechanical session signals, Consequences, Context, Decision, Rejected options

### Community 175 - "Audit Working Directory (A/ and /tmp/)"
Cohesion: 0.40
Nodes (5): 0035: Stub signals carry tool error text; session log uses a fixed template, Consequences, Context, Decision, Rejected options

### Community 176 - "ADR 0036: Ollama as an optional external tool for note embeddings"
Cohesion: 0.40
Nodes (5): 0037: Layer membership defined by intrinsic properties, priced by load cost, Consequences, Context, Decision, Rejected options

### Community 177 - "mermaid-theme.js"
Cohesion: 0.83
Nodes (3): roleMissLogPath(), collect(), roleMapMissRows()

### Community 178 - ".attachShadow"
Cohesion: 0.50
Nodes (4): Layer Architecture (cmd → feature → entity → infra → source), Code Architecture Documentation, docs/policies/coding-standards.md, Code Architecture Proposal (2026-10-31)

### Community 179 - "0042: Orchestrate: one item per run, tiered planning, auto as a mode"
Cohesion: 0.50
Nodes (4): 0042: Orchestrate: one item per run, tiered planning, auto as a mode, Context, Decisions, Superseded

### Community 180 - "0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs"
Cohesion: 0.50
Nodes (4): 0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs, Context, Decisions, Superseded

### Community 181 - "test-reporter.mjs"
Cohesion: 0.83
Nodes (3): formatError(), formatFileLabel(), testReporter()

### Community 182 - "checkSwallow"
Cohesion: 0.67
Nodes (3): checkSwallow(), SWALLOW_SKIP_FILE(), swallowWindows()

### Community 183 - "Subagent"
Cohesion: 0.67
Nodes (3): Bank guard no-nested-subagent, Bank guard tool-cap-block, Subagent

## Ambiguous Edges - Review These
- `Orca dispatch design proposal (2026-11-22)` → `pstack/models.md`  [AMBIGUOUS]
  docs/spec/orchestrate/README.md · relation: conceptually_related_to
- `post-checkout Hook (hooks/git/post-checkout)` → `ADR 0044: Code Index Layering`  [AMBIGUOUS]
  docs/spec/code-index/README.md · relation: references

## Knowledge Gaps
- **231 isolated node(s):** `../../bin/y.mjs`, `ADR-0034`, `../registry.mjs`, `eval/curate-roles/`, `eval/search.mjs (Search Eval)` (+226 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1160 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **10 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `cfg()` connect `Memory Bank ADRs` to `session-audit.mjs`, `feature/check.mjs`, `report.mjs`, `ref_node_path`, `feature/search.mjs`, `session-audit.mjs`, `today`, `.exec`, `feature/search.mjs`, `Findings Data Schema`, `commit.mjs`, `0032: One memory bank, shared by all projects and CLIs, curated manually`, `feature/context.mjs`, `serve.mjs`, `verify.mjs`, `prep.mjs`, `0033: Curate keeps a trace of every candidate and reads mechanical session signals`, `ref_node_url`, `Ledger Lock Testing`, `driver.mjs`, `0035: Stub signals carry tool error text; session log uses a fixed template`, `0037: Layer membership defined by intrinsic properties, priced by load cost`, `curate/bg.mjs`, `serve.mjs`, `guard-check.mjs`, `driver.mjs`, `map.test.mjs`, `ledger.mjs`, `Skill Usage Tracking`, `role-map.mjs`, `feature/log-stub.mjs`, `Item Sync State`, `fs.mjs`, `test-reporter.mjs`, `Repo Grep Overview`, `Module Catalog Spec`, `Coding Standards`, `Luna Bank Framework Map`, `gate.test.mjs`, `backlog-sync.test.mjs`, `feature/skill-use.mjs`, `test-select.mjs`, `capture-measure.mjs`, `bank-use.test.mjs`, `bank-use.test.mjs`, `protocol.md`, `dependency-install.mjs`, `guard-limits.mjs`, `GitHub PR Utilities`, `guard-block-fires-per-session.mjs`, `checkParity`, `0032: One memory bank, shared by all projects and CLIs, curated manually`, `0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand`, `0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand`, `bank-memory`?**
  _High betweenness centrality (0.049) - this node is a cross-community bridge._
- **Are the 4 inferred relationships involving `tmp()` (e.g. with `bank-guards.test.mjs` and `bank-lifecycle.test.mjs`) actually correct?**
  _`tmp()` has 4 INFERRED edges - model-reasoned connections that need verification._
- **What connects `../../bin/y.mjs`, `ADR-0034`, `../registry.mjs` to the rest of the system?**
  _231 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `feature/setup.mjs` be split into smaller, more focused modules?**
  _Cohesion score 0.05659583420997265 - nodes in this community are weakly interconnected._
- **Why does `Pstack: Models` connect `cfg` to `curate-accept-share.mjs`, `feature/context-check.mjs`?**
  _High betweenness centrality (0.035) - this node is a cross-community bridge._

### Low-confidence Hints
_AMBIGUOUS edges — the extractor was unsure. Verify before acting on these._

- **What is the exact relationship between `Orca dispatch design proposal (2026-11-22)` and `pstack/models.md`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._
- **What is the exact relationship between `post-checkout Hook (hooks/git/post-checkout)` and `ADR 0044: Code Index Layering`?**
  _Edge tagged AMBIGUOUS (relation: references) - confidence is low._