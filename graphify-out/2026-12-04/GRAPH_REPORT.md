# Graph Report - luna-bank-framework  (2026-12-04)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 4106 nodes · 13074 edges · 192 communities (181 shown, 11 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 378 edges (avg confidence: 0.89)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `806920c2`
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
- SessionStart (agy event)
- Subagent
- guard-list.mjs
- ADR 0032: One memory bank, shared by all projects and CLIs, curated manually
- instruments.md
- Audit Measures System
- Automation
- 0033: Curate keeps a trace of every candidate and reads mechanical session signals
- 0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs
- color.mjs
- Bank Storage Layout
- One Item Per Run
- 0040: Rule/skill boundary as retrieval reachability
- Audit Working Directory (A/ and /tmp/)
- ADR 0036: Ollama as an optional external tool for note embeddings
- Bank UI Documentation
- 0033: Curate keeps a trace of every candidate and reads mechanical session signals
- 0042: Orchestrate: one item per run, tiered planning, auto as a mode
- 0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs
- 0042: Orchestrate: one item per run, tiered planning, auto as a mode
- 0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs
- color.mjs
- .exec
- post-commit
- ADR 0036: Ollama as an optional external tool for note embeddings
- checkSwallow
- Subagent
- Driver Final Test Suite
- Audit Working Directory (A/ and /tmp/)
- ADR 0036: Ollama as an optional external tool for note embeddings
- Component Map

## God Nodes (most connected - your core abstractions)
1. `cfg()` - 196 edges
2. `tmp()` - 187 edges
3. `runFiles()` - 115 edges
4. `today()` - 82 edges
5. `BANK` - 66 edges
6. `readJson()` - 64 edges
7. `isoWeek()` - 61 edges
8. `checkData()` - 54 edges
9. `g()` - 50 edges
10. `parse()` - 49 edges

## Surprising Connections (you probably didn't know these)
- `curate / Good drafts` --references--> `runFiles()`  [INFERRED]
  docs/spec/audit/instruments.md → bin/entity/run.mjs
- `Consequences` --references--> `logStub()`  [INFERRED]
  docs/adr/0035-session-error-signals.md → bin/feature/log-stub.mjs
- `Setup for a new repo` --references--> `graphifyStep()`  [INFERRED]
  docs/spec/code-index/README.md → bin/feature/setup.mjs
- `5. Session log and close` --references--> `closeLogFile()`  [INFERRED]
  docs/spec/memory/README.md → bin/entity/log.mjs
- `bank-memory / Every platform` --references--> `logPlatform()`  [INFERRED]
  docs/spec/audit/instruments.md → bin/entity/log.mjs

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

## Communities (192 total, 11 thin omitted)

### Community 0 - "feature/setup.mjs"
Cohesion: 0.05
Nodes (68): countFindings(), readFindings(), stepFolders(), ROLE_STEP, runFiles(), movePre(), rj(), staged() (+60 more)

### Community 1 - "session-analysis.mjs"
Cohesion: 0.04
Nodes (18): AGENTS_DIR, EXPECTED, NOW, NOW, NOW, collect(), curateUnitsRows(), NOW (+10 more)

### Community 2 - "session-audit.mjs"
Cohesion: 0.04
Nodes (54): fakeGh(), ORCA_STUB, put, setPrefix(), SHARED_BANK, syncSetup(), curateFx(), put (+46 more)

### Community 3 - "tmp"
Cohesion: 0.05
Nodes (67): run(), CLI_SET, CLIS, DISPATCH_REL, escRe(), isSepRow(), modelNames(), parseModels() (+59 more)

### Community 4 - "feature/check.mjs"
Cohesion: 0.10
Nodes (55): clock(), baseIdOf(), buildMeasureViews(), classifyFinding(), defaultOutputPath(), fetchAuditReport(), fmtUnitVal(), formatVal() (+47 more)

### Community 5 - "g"
Cohesion: 0.06
Nodes (49): blockBank(), brokenCtx(), brokenFw(), EXPECTED_SEARCH_HELP, guardRun(), PRE, REPO_ROOT, staleBank() (+41 more)

### Community 6 - "session-audit.mjs"
Cohesion: 0.09
Nodes (51): RELOAD, run(), sliceFor(), ARCHIVE_SKILLS_DIR, CLAUDE_SKILLS_REL, descLines(), firstDescLine(), FRAMEWORK_COMMANDS_DIR (+43 more)

### Community 7 - "feature/search.mjs"
Cohesion: 0.07
Nodes (55): backlogOf(), bdirRel(), byTaken(), causeWarning(), clipBytes(), commentMs(), commentsOf(), DISPATCHER_LANES (+47 more)

### Community 8 - "audit-history.mjs"
Cohesion: 0.07
Nodes (53): asst(), fixture(), add(), attributeGrowth(), auditSubagents(), bashKey(), collect(), collectForks() (+45 more)

### Community 9 - "serve.mjs"
Cohesion: 0.09
Nodes (49): run(), guardProblems(), DOCS_DIR, layerDirs(), LAYERS, searchSources(), WORK_DIR, extractFactSource() (+41 more)

### Community 10 - "run.mjs"
Cohesion: 0.11
Nodes (50): { t, repo, withMode, withSharedMode, withReal, withCustom, spawnReal }, fakeGhBin(), getChildCtxRun(), getFakeGhBin(), getLookupFailRun(), getMainCtxRun(), getMarkedWorkerRun(), getSyncRepo() (+42 more)

### Community 11 - "feature/search.mjs"
Cohesion: 0.10
Nodes (47): askGemini(), assertOk(), collectQuotaScanNodes(), CONTROL_MATCHERS, defaultOrcaRunner(), detectFailureState(), ensureGeminiWindow(), EXIT (+39 more)

### Community 12 - "Findings Data Schema"
Cohesion: 0.10
Nodes (46): run(), backlogItemOf(), doneItems(), STATUSES, bankFile(), KINDS, SKILLS_DIR, args (+38 more)

### Community 13 - "commit.mjs"
Cohesion: 0.06
Nodes (36): baseEnv, fakeBin, fresh(), fxCache, here, home, p1Records, writeTranscript() (+28 more)

### Community 14 - "feature/check.mjs"
Cohesion: 0.11
Nodes (47): run(), appendComment(), claimKey(), claimPath(), closeItem(), formatComment(), itemLine(), linkText() (+39 more)

### Community 15 - "measure-kit.mjs"
Cohesion: 0.11
Nodes (43): archivedLog(), dropItems(), firstBy(), cleanJson(), dedupeManifestClaims(), F(), mergeDraftTargets(), notesMissingCreated() (+35 more)

### Community 16 - "feature/context.mjs"
Cohesion: 0.12
Nodes (45): apFile(), appliedRow(), apply(), applyChosen(), applyVetoes(), bankSha(), buildPlan(), changedSince() (+37 more)

### Community 17 - "serve.mjs"
Cohesion: 0.12
Nodes (33): environment(), names, setup(), checkDataIn(), checkIn(), agyBin(), claudeBin(), claudeEnv() (+25 more)

### Community 18 - "verify.mjs"
Cohesion: 0.13
Nodes (35): run(), run(), run(), botRoleFromCwd(), HANDLE_RE, isOrcaLaunch(), isSessionWorkerRole(), isValidHandle() (+27 more)

### Community 19 - "Work: `work/<project>/`"
Cohesion: 0.12
Nodes (38): run(), check(), agyHooksStep(), agySkillsStep(), bankSkeleton(), claudeLinks(), colorStatus(), configAndCliLinks() (+30 more)

### Community 20 - "log-list.mjs"
Cohesion: 0.07
Nodes (42): Bank Memory Spec (README), adapters.md, ADR 0032: Memory Bank, ADR 0034: Backlog Replaces State, ADR 0036: Ollama Embeddings, ADR 0037: Layer Membership Definitions, ADR 0039: Work Layer Derived States, ADR 0040: Rule-Skill Boundary (+34 more)

### Community 21 - "prep.mjs"
Cohesion: 0.14
Nodes (34): run(), closedMs(), closeLogFile(), cwdOf(), isPiStub(), logLines(), logs(), logState() (+26 more)

### Community 22 - "ref_node_url"
Cohesion: 0.07
Nodes (24): fileStub(), gb(), linked(), mkbank(), pstub(), put, addWt(), excludeFile() (+16 more)

### Community 23 - "tmp"
Cohesion: 0.12
Nodes (37): run(), stripInvalidFacts(), blobVec(), budgeted(), budgetError(), checked(), chunkNote(), cosine() (+29 more)

### Community 24 - "entity/guard.mjs"
Cohesion: 0.16
Nodes (36): weekBounds(), runProject(), stubSection(), collect(), readSizes(), clip(), contentText(), dayAt() (+28 more)

### Community 25 - "driver.mjs"
Cohesion: 0.14
Nodes (31): withLedgerLock(), rmLock(), isPidDead(), LOCK_NAME, lockPath(), lockPid(), lockToken(), refreshLock() (+23 more)

### Community 26 - "feature/backlog.mjs"
Cohesion: 0.12
Nodes (31): run(), projectOf(), AGENT_TOOLS, CLI_MAP, dispatchItem(), extractStartEntry(), handleOrcaWorkerDone(), handleOrcaWorkerStart() (+23 more)

### Community 27 - "session-analysis.mjs"
Cohesion: 0.11
Nodes (27): curateDir(), applyLists(), entryKind(), RUN_RE, runDate(), runFilesOrFlat(), readRunEnds(), collect() (+19 more)

### Community 28 - "curate/bg.mjs"
Cohesion: 0.07
Nodes (22): { t, repo, bank, put, withReal, withCustom, spawnReal }, child(), FILE_LINES_MAX, MOD, why(), whyBank(), mk(), note() (+14 more)

### Community 29 - "serve.mjs"
Cohesion: 0.12
Nodes (28): stuckError(), AGENT_DIR, agentsJson(), AGY_MODEL_KEYS, agyArgv(), agyStuckWatch(), BARE_NOTE, claudeArgv() (+20 more)

### Community 30 - "role-map.mjs"
Cohesion: 0.06
Nodes (21): ADAPTER_CLIS, ADAPTERS, ALLOWED, ENTRY, FAIL_MODE, hooksPath, hookTokens(), HOT_LAYERS (+13 more)

### Community 31 - "judge-populations.mjs"
Cohesion: 0.12
Nodes (30): finish(), cachedOf(), join9(), JOIN_MS, loadRows(), analyseSession(), k(), M() (+22 more)

### Community 32 - "driver.mjs"
Cohesion: 0.12
Nodes (24): appendRows(), endsWithNewline(), historyPath(), ISO_WEEK_RE, judgeDir(), lastEndedWeek(), LEGACY_AUDIT_REL, migrateAudit() (+16 more)

### Community 33 - "map.test.mjs"
Cohesion: 0.10
Nodes (29): appendFinding(), CLASSES, readUnits(), runDir(), runExists(), statusUnreadable(), unitsPath(), curateCmd() (+21 more)

### Community 34 - "feature/log-sweep.mjs"
Cohesion: 0.15
Nodes (29): run(), file(), groupNames(), isOff(), offSet(), setOff(), SUBAGENT_SWITCHABLE, SWITCHABLE (+21 more)

### Community 35 - "contract.test.mjs"
Cohesion: 0.14
Nodes (21): run(), actionLedgerDir(), actionLedgerFile(), appendAction(), cleanLine(), cleanToken(), clipUtf8(), detectCli() (+13 more)

### Community 36 - "ledger.mjs"
Cohesion: 0.14
Nodes (30): BANK_JS, check(), CLI_TIMEOUT_MS, extractStep(), failNoRun(), firstBad(), lines(), markReady() (+22 more)

### Community 37 - "cache.mjs"
Cohesion: 0.11
Nodes (21): ITEM_ID, decisionKey(), DRAFT_SKIPS, LEDGER_REL, MERGE_FIELDS, mergeDecisions(), norm(), parseLedgerLines() (+13 more)

### Community 38 - "feature/context-check.mjs"
Cohesion: 0.13
Nodes (21): hasMatch(), input(), matchError(), matchGuard(), test, pathOf(), texts(), vals() (+13 more)

### Community 39 - "Memory Bank ADRs"
Cohesion: 0.08
Nodes (18): compute(), LAYERS, ROWS, compute(), DRAFT_LAYERS, reasonKey(), compute(), compute() (+10 more)

### Community 40 - "ask-gemini.mjs"
Cohesion: 0.11
Nodes (23): checkRoleSections(), CHECK_DECL(), checkGuard(), daysAgo(), DECL(), guard(), guardRaw(), inHome() (+15 more)

### Community 41 - "feature/log-stub.mjs"
Cohesion: 0.19
Nodes (28): adapterCfg(), adapterMs(), bank(), bankRoot(), canonInput(), canonTool(), CONFIG_PATH, detach() (+20 more)

### Community 42 - "sections.mjs"
Cohesion: 0.08
Nodes (27): Agent: Implementer, Skill: Delegate to Subagent, Reference: Orchestrate Auto, Reference: Orchestrate Planning, Skill: Orchestrate SKILL.md, Judgment-Based Agent Roles, Auto Mode as Argument, Agent Isolation Hook (+19 more)

### Community 43 - "measure-kit.mjs"
Cohesion: 0.14
Nodes (26): whyOf(), backlogLine(), extractSignals(), fitSection(), ITEM_USES, lineBytes(), renderFiles(), renderItems() (+18 more)

### Community 44 - "cfg"
Cohesion: 0.12
Nodes (19): COMMON, HERE, ROOT, compute(), rowTokens(), GROUPING, loadKinds(), missingFields() (+11 more)

### Community 45 - "setup-helpers.mjs"
Cohesion: 0.12
Nodes (23): CELLS, CLIS, EFFECTS, EVENTS, FIXTURE_NAME_RE, GUARD_BODY_MAX, GUARD_FILE, GUARD_ID_MAX (+15 more)

### Community 46 - "parse"
Cohesion: 0.10
Nodes (16): stubToolErrors(), compute(), ROWS, compute(), compute(), share(), cacheHit(), GAPS (+8 more)

### Community 47 - "Cost"
Cohesion: 0.08
Nodes (9): CLASSES, NOW, NOW, KINDS, perPlatform(), NOW, compute(), emitScope() (+1 more)

### Community 48 - "curate/bg.mjs"
Cohesion: 0.08
Nodes (7): clearDir(), SERVE_HTML, SERVE_SCRIPT, stateOf(), unpackState(), useBank(), useGitBank()

### Community 49 - "feature/sync.mjs"
Cohesion: 0.12
Nodes (26): agents/dumbee.md, agents/researcher.md, agents/reviewer.md, agents/thinker.md, agents/implementer.md, check-playbooks.mjs, figure-it-out playbook, Implement step (+18 more)

### Community 50 - "fs.mjs"
Cohesion: 0.13
Nodes (19): isoWeek(), collect(), rowOf(), ctx(), iso(), line(), NOW, ocCtx() (+11 more)

### Community 51 - "share"
Cohesion: 0.18
Nodes (25): bankItemOf(), itemOfRel(), ruleItems(), catPaths(), END_EVENTS, esc(), gitAddPaths(), matchHeadLogs() (+17 more)

### Community 52 - "latestPer"
Cohesion: 0.19
Nodes (24): sourceFiles(), appendRunEnd(), costText(), ERROR_MAX, FAIL_CLASSES, failClass(), infraBreaker(), noticeRun() (+16 more)

### Community 53 - "Memory: adapters"
Cohesion: 0.10
Nodes (14): HISTORY_REL, fakeBin, fixtureBank(), GOLDEN, put(), fakeBin, iso(), measure() (+6 more)

### Community 54 - "Repo Grep Overview"
Cohesion: 0.16
Nodes (22): newRunId(), runStamp(), writeUnits(), classifyUnits(), intFlag(), packBatches(), parseOptions(), prep() (+14 more)

### Community 55 - "Bank Guard Checks"
Cohesion: 0.16
Nodes (21): commandText(), runsCommand(), bashSearch(), claudeScan(), claudeSession(), isZeroHit(), opencodeScan(), projects (+13 more)

### Community 56 - "Module Catalog Spec"
Cohesion: 0.10
Nodes (24): Config Defaults (Timeouts and Windows), ADR 0033: Curate Trace and Signals, ADR 0043: Curate Pipeline Shape, Curate Pipeline Documentation, ADR 0033: Curate Trace and Signals, Curate Role Split Proposal (2026-10-24), Curate Failure Modes Audit, adapters.md (curate refs) (+16 more)

### Community 57 - "feature/uninstall.mjs"
Cohesion: 0.19
Nodes (22): opencodeDbPath(), claudeCalls(), collectAgy(), collectClaude(), collectOpencode(), compareMeasure(), computeMeasures(), isoWeek() (+14 more)

### Community 58 - "Curate Run Findings"
Cohesion: 0.12
Nodes (18): listed, rawArgs, run(), agentIsolation(), formatCmdHelp(), formatTopHelp(), GROUPS, ALIASES (+10 more)

### Community 59 - "Guard Dispatch"
Cohesion: 0.19
Nodes (19): CHECK_FILE, byVersion(), eventsOf(), mine(), tally(), clip80(), cmp(), HEADER (+11 more)

### Community 60 - "Coding Standards"
Cohesion: 0.20
Nodes (22): logOf(), archiveOne(), archiveProof(), arr(), combineByTarget(), exists(), fsyncDir(), hold() (+14 more)

### Community 61 - "pure.test.mjs"
Cohesion: 0.17
Nodes (17): BY_LAYER, CURATE_RUN_V1, CURATE_RUN_V2, GUARD_V1, KIND_TABLE, missingPaths(), sampleRow(), bare() (+9 more)

### Community 62 - "Memory: role session context Specification"
Cohesion: 0.23
Nodes (21): backfillKeys(), bdir(), doneNames(), itemIntent(), itemPath(), nextKeyNum(), overviewKeyPrefix(), readProjectItems() (+13 more)

### Community 63 - "feature/log-sweep.mjs"
Cohesion: 0.22
Nodes (19): worktreeBranch(), agySessionsDir(), auditDir(), BG_LOG_FILE, BG_OFF_FILE, BG_SKIP_FILE, cacheRoot(), dbPath() (+11 more)

### Community 64 - "testkit.mjs"
Cohesion: 0.19
Nodes (19): collect(), freshRows(), id(), agyRows(), claudeRows(), claudeSessionRows(), opencodeRows(), projectOf() (+11 more)

### Community 65 - "audit-history.mjs"
Cohesion: 0.15
Nodes (14): CLEAN_TYPE_SET, compute(), CLEAN_TYPE_SET, compute(), CLEAN_TYPES, hasPreRemovalPiMonth(), month(), parseCleanTokens() (+6 more)

### Community 66 - "guard-reply.mjs"
Cohesion: 0.13
Nodes (17): adapterCfg(), agyDir(), canonicalEvent(), configPath, denyOf(), findTranscript(), HANDLERS, hasUserInput() (+9 more)

### Community 67 - "parse"
Cohesion: 0.20
Nodes (17): run(), AGY_HOOK_KEY, agyHooksFile(), agyHookSpec(), DRY, pointsTo(), removeAgyHooks(), removeAgyLinks() (+9 more)

### Community 68 - "archive.mjs"
Cohesion: 0.18
Nodes (20): roleSaveFiles(), drive(), driveRun(), goneWithin(), line(), needWork(), prepFailure(), printWhy() (+12 more)

### Community 69 - "gate.test.mjs"
Cohesion: 0.15
Nodes (15): BG_FORMS, run(), run(), STATES, mkrun(), args2(), curateBg(), GATE_SKIP_NOTICE (+7 more)

### Community 70 - "backlog-sync.test.mjs"
Cohesion: 0.17
Nodes (16): run(), claimedBy(), claimedItem(), KINDS, ARG, GIT, gitGuard(), verb() (+8 more)

### Community 71 - "Steps"
Cohesion: 0.25
Nodes (14): run(), addSessionProject(), defaultProject(), defaultProjectTarget(), readSessionProjects(), sessionKey(), sessionProjects(), sessionProjectsDir() (+6 more)

### Community 72 - "pstack-models.mjs"
Cohesion: 0.13
Nodes (16): MOMENT_OF, composeReply(), DEFAULT, eventOf(), keep(), line(), NONE, plain() (+8 more)

### Community 73 - "audit-history.mjs"
Cohesion: 0.22
Nodes (19): isDraftLayer(), archiveSourceFiles(), applyLines(), archiveResolved(), commit(), commitMessage(), CURATE_COMMIT_PREFIX, decisionsOf() (+11 more)

### Community 74 - "commit.mjs"
Cohesion: 0.11
Nodes (20): Run State Entity Test Suite, Apply Test Suite, Archive Module, Archive Test Suite, Background Curate Module, Commit Stamp Test Suite, Commit Test Suite, Prep Module (+12 more)

### Community 75 - "runAskGemini"
Cohesion: 0.12
Nodes (13): envOf(), fakeGh(), MERGED, RUNNER, setup(), SHARED_BANK, SHARED_BIN, SHARED_CD (+5 more)

### Community 76 - "cache.mjs"
Cohesion: 0.22
Nodes (17): genFmArray(), genFmKey(), genFmKv(), genFmScalar(), genPlainBody(), genShellArgv(), genShellFlags(), genShellHeredoc() (+9 more)

### Community 77 - "feature/skill-use.mjs"
Cohesion: 0.12
Nodes (20): Map Skill (commands/map/SKILL.md), ADR 0044: Code Index Layering, docs/goals.md, Repository Map (docs/map.md), Graphify Policy (docs/policies/graphify.md), Asking, Code index: how this code space is indexed and asked, Code Index Spec (+12 more)

### Community 78 - "test-select.mjs"
Cohesion: 0.12
Nodes (20): ADR 0032: Memory Bank, ADR 0034: Backlog Replaces State, ADR 0036: Ollama Embeddings, ADR 0039: Work Layer Derived States, ADR 0041: Guards Definition and Engine, Goals Document, Audit Spec, Guards Spec (+12 more)

### Community 79 - "Audit framework spec"
Cohesion: 0.15
Nodes (16): BAND, buildSpec(), catalog(), cut(), drift(), LAYERS, REPO, role() (+8 more)

### Community 80 - "Ollama Embeddings Decision"
Cohesion: 0.12
Nodes (19): Ledger Entity Test Suite, Driver Test Suite, Inputs Test Suite, Repair Test Suite, Repo Grep Test Suite, Runner Test Suite, Validate Test Suite, Verify Test Suite (+11 more)

### Community 81 - "skill-use.test.mjs"
Cohesion: 0.21
Nodes (17): overviewPath(), countKeywords(), expandHome(), extractKeywords(), gitLogHits(), gitRoot(), grepMs(), makeTop() (+9 more)

### Community 82 - "Code index: how this code space is indexed and asked"
Cohesion: 0.25
Nodes (17): answer(), CHECK(), dispatch(), dlog(), fail(), fireOf(), flow(), isObj() (+9 more)

### Community 83 - "capture-measure.mjs"
Cohesion: 0.11
Nodes (19): 10. Check, 11. UI, 2. Context switch, 5. Session log and close, 6. Stub and sweep, 7. Recent, 8. Search, 9. Sync (+11 more)

### Community 84 - "bank-use.test.mjs"
Cohesion: 0.24
Nodes (15): run(), fileLines(), fileScore(), fileSessions(), realish(), repoRel(), repoRelAny(), stubBranch() (+7 more)

### Community 85 - "inputs.mjs"
Cohesion: 0.13
Nodes (13): addGuard(), AFTER, BLOCK, ev(), go(), kinds(), NOW, PROMPT (+5 more)

### Community 86 - "Curate Pipeline Design"
Cohesion: 0.20
Nodes (17): agyDir(), applies(), decodeArg(), decodeArgs(), extractUserText(), idOf(), lastCreatedAt(), logsTranscript() (+9 more)

### Community 87 - "bank-use.test.mjs"
Cohesion: 0.15
Nodes (18): 0044: Code-index layering, 0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand, ADR 0032: Memory Bank layers, ADR 0039: work layer derived states, docs/spec/code-index/README.md (code-index spec), Context, Decisions, docs/map.md (orientation layer) (+10 more)

### Community 88 - "protocol.md"
Cohesion: 0.22
Nodes (17): Guard engine overview (10-guard-engine.html), Proposal 2026-11-06: guard engine v2, CLI effect parity matrix, bank check (guard lint and fixtures), Bank guard, Cell (supported moment and effect pair), check.mjs (guard check script), Guard dispatcher (bank guard run) (+9 more)

### Community 89 - "audit-session-cost.mjs"
Cohesion: 0.11
Nodes (18): Appendix: judge prompts, Audit instruments, bank-memory / Every platform, bank-memory / Used, J10 Captured: repeat after curation, J11 Used: which items applied, J12 Valuable: answer meets the item, J1 Verified: PR body facts (+10 more)

### Community 90 - "repo-grep.mjs"
Cohesion: 0.21
Nodes (14): run(), runReport(), line(), newest(), report(), reportMain(), classify(), hasInScopeSession() (+6 more)

### Community 91 - "Bank (memory data repo)"
Cohesion: 0.19
Nodes (12): run(), parseBlock(), extractAssistantText(), lastAssistantFromTranscript(), questionsHook(), resolveLastReply(), applies(), opencodeRecords() (+4 more)

### Community 92 - "0044: Code-index layering"
Cohesion: 0.35
Nodes (16): closedTargets(), deriveLane(), doneChecker(), intentOf(), isOpen(), items(), linkOf(), mutateItem() (+8 more)

### Community 93 - "dependency-install.mjs"
Cohesion: 0.12
Nodes (9): NOW, POST, ROWS, V1, NOW, POST, ROWS, V1 (+1 more)

### Community 94 - "audit-bank-scan.mjs"
Cohesion: 0.12
Nodes (12): perPlatformSessions(), AGY_UNK, GAPS, NOW, POST, ROWS, tok, GAPS (+4 more)

### Community 95 - "Code index: how this code space is indexed and asked"
Cohesion: 0.24
Nodes (16): claudeSessions(), applies(), claudeRecords(), cmdText(), idOf(), isNoiseContent(), isNoiseText(), jsonl() (+8 more)

### Community 96 - "Dispatch Timeout Guards"
Cohesion: 0.15
Nodes (17): CLAUDE.md, pstack/bank.md, pstack/orca.md, agy worker, DEFAULT: comment, Dispatcher, Handoff step, Item worktree (+9 more)

### Community 97 - "isoWeek"
Cohesion: 0.12
Nodes (16): map/backlog-and-orchestrate.md, map/bank-ui.md, Code architecture, map/conventions.md, map/data-layout.md, Annotated directory tree, map/curate.md, config/defaults.json (+8 more)

### Community 98 - "adapters.md"
Cohesion: 0.14
Nodes (15): Adapter (host-to-bank event mapper), Close Agy Adapter Gaps Backlog, Context Injection, Bank Goals, Bank Map, Hook Standards Policy, Agent Isolation Hook Proposal, CLI Effect Parity Matrix (+7 more)

### Community 99 - "cfg"
Cohesion: 0.26
Nodes (14): run(), addVerb(), entryPath(), handoffMain(), HEADER, listVerb(), lockOpts(), oneLine() (+6 more)

### Community 100 - "GitHub PR Utilities"
Cohesion: 0.27
Nodes (14): run(), readPidDir(), readSessionPids(), sessionEnded(), eligible(), indexStubs(), lockDir(), markSeen() (+6 more)

### Community 101 - "guard-block-fires-per-session.mjs"
Cohesion: 0.20
Nodes (11): invalidDate(), CLEARED, compute(), NOW, OVERLAP_CUTOFF_EDGE, OVERLAP_POST_REMOVAL, TREE, DAY_MS (+3 more)

### Community 102 - "feature/skill-use.mjs"
Cohesion: 0.26
Nodes (13): rulesDir(), rulesOf(), rulesRoot(), collect(), collectScope(), toTokens(), lines(), load() (+5 more)

### Community 103 - "parse"
Cohesion: 0.21
Nodes (15): ISO_WEEK_RE, MONTH_RE, buildMeasureComparison(), classifyChangeType(), CODE_PREFIXES, computeSessionCosts(), findCitingFixItems(), findSamePeriodPrs() (+7 more)

### Community 104 - "0032-memory-bank.md"
Cohesion: 0.24
Nodes (12): AGENT_ROLE_GROUP, compute(), hasNamedRole(), isRootRow(), mapAgentToGroup(), normalizeRole(), resolveItem(), roleGroupOf() (+4 more)

### Community 105 - "Quality"
Cohesion: 0.17
Nodes (12): any(), bank, env, FAILED_COOLDOWN_MS, logs(), logsOn(), mkrun(), readyRun() (+4 more)

### Community 106 - "Config Loading"
Cohesion: 0.22
Nodes (13): grepOut(), grepRepo(), makeRepo(), makeRun(), nextRun(), realTool(), repoBank(), runGrepInProc() (+5 more)

### Community 107 - "checkParity"
Cohesion: 0.13
Nodes (15): adapters.md, agents/lead.md, onboard-agy-onto-the-bank-2026-11-24.md, role-session-context-spec.md, worker-sessions-get-subagent-context-2026-11-25.md, sessionstart-context-not-in-subagents.md, commands/brainstormer/SKILL.md, commands/dispatcher/SKILL.md (+7 more)

### Community 108 - "report.mjs"
Cohesion: 0.22
Nodes (11): shiftWeek(), judgeMain(), mapPool(), parseArgs(), parseJudgeOutput(), loadJudgePrompts(), SPEC_PATH, runAgy() (+3 more)

### Community 109 - "Adapter Command Parity"
Cohesion: 0.27
Nodes (13): dirs(), projectList(), buildTranscriptLookup(), collect(), endedRunsForProject(), isPrMerge(), isRunEnd(), messageText() (+5 more)

### Community 110 - "Component Architecture Map"
Cohesion: 0.14
Nodes (11): agyDir, claudeDir, NOW, NOW_ISO, opencodeDbPath, PAST, PAST_WEEK, put (+3 more)

### Community 111 - "cmd/guard.mjs"
Cohesion: 0.23
Nodes (10): bResetsAt(), mapRouterQuotas(), parseRouterSlot(), pickAgyBucket(), readActiveRouterConnections(), readAgyQuota(), readAllQuota(), readRouterQuota() (+2 more)

### Community 112 - "walkFiles"
Cohesion: 0.19
Nodes (14): Claude CLI, docs/reference/eval-pilot-design.md, Budget tuning, eval/curate-roles/, Memory: eval, eval/questions.mjs, eval/README.md, Reference (+6 more)

### Community 113 - "graphFrom"
Cohesion: 0.13
Nodes (15): 0. Invoke, mode and Entry gate, 1. Decide, 2. Split, 2a. Item and worktree, 2b. Find plan and 2c. Tier, 2d. Plan (complex), 2e. Plan check and split, 2f. Resume and 2g. Fresh split (+7 more)

### Community 114 - "0032: One memory bank, shared by all projects and CLIs, curated manually"
Cohesion: 0.20
Nodes (12): canStartRegex(), checkAddedComments(), HASH_EXTS, hasShebang(), isAllowedComment(), JS_EXTS, parseDiff(), REGEX_PREV_KEYWORDS (+4 more)

### Community 115 - "Quality"
Cohesion: 0.15
Nodes (13): Orchestrate SKILL.md, Audit Measures System, Curate Rows (curate-end, curate-run v3), Judge Instruments (J1-J12), Platform Classification, Orchestrate vs Pstack Rater Brief, Recount Scripts (D/ directory), Session Cost Rows (+5 more)

### Community 116 - "walkFiles"
Cohesion: 0.24
Nodes (13): agent-skills/utility/project-standard/SKILL.md, docs/goals.md, docs/policies/design-standards.md, docs/spec/audit/README.md, Design review, Diagnosis, Eval, How the activities connect (+5 more)

### Community 117 - "0033: Curate keeps a trace of every candidate and reads mechanical session signals"
Cohesion: 0.20
Nodes (6): compute(), compute(), hasPreRemovalPiWeek(), compute(), compute(), isSubagent()

### Community 118 - "0035: Stub signals carry tool error text; session log uses a fixed template"
Cohesion: 0.18
Nodes (5): compute(), median(), compute(), tok, compute()

### Community 119 - "0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand"
Cohesion: 0.14
Nodes (14): /log SKILL.md, /overview SKILL.md, Bank Storage Layout, log-sweep, SessionStart Hook Event, skills-sync, Worker Roles (reviewer, implementer, researcher, thinker, dumbee), Data and Storage Layout (+6 more)

### Community 120 - "bank-memory"
Cohesion: 0.14
Nodes (14): Project Index, ADR 0033: Curate Trace and Signals, ADR 0035: Session Error Signals, ADR 0037: Layer Membership Definitions, ADR 0040: Rule/Skill Boundary, ADR 0045: Orchestrator Picks Per-Unit Effort, Curator Spec, Orchestrate Spec (+6 more)

### Community 121 - "Memory: eval"
Cohesion: 0.14
Nodes (14): Audit framework spec, Automation, Charter proposals: ground truth and out of scope, Cost, Owner decisions, Piece 1: the standard, Piece 2: the audit set, Piece 3: the recorders (+6 more)

### Community 122 - "0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand"
Cohesion: 0.30
Nodes (12): burn(), dbBurn(), decodeGeneration(), DEFAULT_DIR, genBlob(), main(), render(), tagged() (+4 more)

### Community 123 - "0035: Stub signals carry tool error text; session log uses a fixed template"
Cohesion: 0.19
Nodes (13): agy adapter, docs/reports/2026-11-25-agy-adapter-audit-report.md, BANK_DUMP_EVENTS, BANK_FRAMEWORK, bank setup (writes luna-bank hook entry), bank uninstall (removes luna-bank hook entry), bank:work/luna-bank-framework/backlog/close-agy-adapter-gaps.md, ~/.gemini/config/hooks.json (+5 more)

### Community 124 - "0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand"
Cohesion: 0.15
Nodes (5): CLEAN, ROWS, CLEAN, ROWS, perRunFindings()

### Community 125 - "0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand"
Cohesion: 0.18
Nodes (8): bank, cache, chainFx(), env, lockDir, mkready(), reset(), skipFile

### Community 126 - "bank-memory"
Cohesion: 0.17
Nodes (13): CLAUDE.md, context-check, Exit Code Conventions, git-guard, Guard Dispatcher, Hook Commands (log-stub, context-check, git-guard, log-sweep), log-stub, PostToolUse Hook Event (+5 more)

### Community 127 - "Memory: eval"
Cohesion: 0.18
Nodes (10): BANK_CLI, EVENTS, fail(), file, o, once(), parseArgs(), ROOT (+2 more)

### Community 128 - "judge.test.mjs"
Cohesion: 0.18
Nodes (12): stubLogWrites(), bank-memory / Followed, bank-memory / No repeated mistakes, bank-memory / Not misled, bank-memory / Right requirement, curate / Reliable, curate / Survives, orchestrate / Consistency (+4 more)

### Community 129 - "fakeGroup"
Cohesion: 0.24
Nodes (7): compute(), KINDS, ROWS, percentile(), compute(), compute(), pairDispatches()

### Community 130 - "color.mjs"
Cohesion: 0.24
Nodes (7): Curate Commit Module, Curate Background Runs, Curate Decision Ledger, Curate Funnel, Curate Role Split, Curate Source Lifecycle, Curate User Gate

### Community 131 - "work layer (task and session state)"
Cohesion: 0.26
Nodes (10): gitMs(), graphify rules, docs/spec/code-index/README.md, graphify-out/graph.json, CODE_DIRS, codeChangedSince(), git(), gitRepoState() (+2 more)

### Community 132 - ".exec"
Cohesion: 0.17
Nodes (10): 0034: Backlog of plain files in the bank replaces state.md and branch states, Consequences, Context, Decision, Rejected options, 0039: Work layer: links mean ownership, item state is derived, Consequences, Context (+2 more)

### Community 133 - "report.mjs"
Cohesion: 0.24
Nodes (12): Backlog and Orchestration (map section), ADR 0034: backlog replaces state, Agent isolation copy (.claude/worktrees/agent-<id>), Backlog item system (lanes, claims, comments, idle tiers), bin/feature/backlog-sync.mjs, bank setup (pstackSheetsStep, pstackAgyStep), docs/map.md (router), Item worktree (.worktrees/<slug>-<MMDD>) (+4 more)

### Community 134 - "0038-pi-coding-agent-adapter.md"
Cohesion: 0.20
Nodes (10): opencode Adapter (bank.js), bank.mjs CLI Entry, 0038: pi coding agent support via a user-level bank extension, Alternatives considered, Consequences, Context, Decision, pi Event Mapping (+2 more)

### Community 135 - "Audit Measures System"
Cohesion: 0.27
Nodes (11): agent-skills/audit/audit-knowledge/SKILL.md, Audit spec, docs/goals.md, docs/proposals/2026-11-16-audit-snapshot-topic-measures.md, Audit instruments, Bar, Step 1: Collect a snapshot, Step 3: Judge and record an audit (+3 more)

### Community 136 - "audit-bank-scan.mjs"
Cohesion: 0.35
Nodes (9): lastSnapshotAt(), auditMain(), isDue(), maybeSpawnJudge(), removeMeasureRows(), snapshot(), spawnJudgeBg(), BG_ENV (+1 more)

### Community 137 - "cmd/guard.mjs"
Cohesion: 0.42
Nodes (8): DEPENDENCY_SKILLS, fetchSkill(), validateSkillContent(), download(), entry(), inspectExisting(), installDependencySkills(), writeSkill()

### Community 138 - "search-index.test.mjs"
Cohesion: 0.18
Nodes (7): claudeDir, NOW, NOW_ISO, opencodeDbPath, PAST, PAST_WEEK, put

### Community 139 - "sync-commit.test.mjs"
Cohesion: 0.25
Nodes (7): startWindowMs(), ALIAS, ALIASES, preflight(), preflightWorstMs(), routed(), env

### Community 140 - "0045: Orchestrator picks per-unit effort"
Cohesion: 0.25
Nodes (11): 0045: Orchestrator picks per-unit effort, DEFAULT: bank backlog comment recording each effort choice, Proposal 2026-11-23-orchestrator-picks-model-tier.md, bin/entity/pstack-models.mjs lint, Opencode default variant (bare provider/model), Proposal 2026-11-22-orca-dispatch-design-proposal.md (line 32 effort clause, reversed), Per-unit effort selection starting from default effort medium, poteto-mode SKILL.md ('Match the model to the job') (+3 more)

### Community 141 - "0036: Ollama as an optional external tool for note embeddings"
Cohesion: 0.20
Nodes (11): docs/overview/11-backlog-orchestrate.html, Orca dispatch design proposal (2026-11-22), Orchestrator picks model tier proposal (2026-11-23), Specs as behaviour contracts proposal (2026-11-23), ADR 0042 orchestrate one-item loop, ADR 0045 orchestrator picks per-unit effort, docs/goals.md, pstack/models.md (+3 more)

### Community 142 - "0040: Rule/skill boundary as retrieval reachability"
Cohesion: 0.18
Nodes (11): 10. Session end, 1. Install, 2. Session start: main inject, 3. Session start: background jobs, 4. Subagent start, 5. Prompt submit, 6. Before tool, 7. After tool (+3 more)

### Community 143 - "0041: Guards: definition, two effects, one declaration for every CLI, authored by hand"
Cohesion: 0.18
Nodes (11): Code versus intent, Interfaces, Invariants, Memory: adapters, Open, Parity, Purpose, Reference (+3 more)

### Community 144 - "schema.mjs"
Cohesion: 0.18
Nodes (11): Code versus intent, Interfaces, Invariants, Memory: guards, Moments, Open, Purpose, Recorded CLI limits (+3 more)

### Community 145 - "guard-sessions.test.mjs"
Cohesion: 0.20
Nodes (8): NOW, NOW_ISO, OLDER_DATE, OLDER_ISO, OLDER_WEEK, PAST_DATE, PAST_ISO, PAST_WEEK

### Community 146 - "pstackSheetsStep"
Cohesion: 0.27
Nodes (9): BIN_DIR, CMD_SOURCE_CACHE, escapeRegExp(), findInvalid(), INVOCATION_RES, isValidSub(), readCmdSource(), SUBCOMMAND_COMMANDS (+1 more)

### Community 147 - "walkFiles"
Cohesion: 0.20
Nodes (10): docs/spec/memory/README.md, agent-isolation hook, Backlog lane, bank backlog, Dispatch, git-guard hook, Orca, orchestration skill (+2 more)

### Community 148 - "Bank UI Documentation"
Cohesion: 0.33
Nodes (8): compareRatchet(), DEFAULT_RATCHET, formatTable(), main(), parseStrictErrors(), REPO_ROOT, runTsc(), LAYERS

### Community 149 - "feature/backlog.test.mjs"
Cohesion: 0.20
Nodes (9): compilerOptions, allowJs, checkJs, module, moduleResolution, noEmit, strict, target (+1 more)

### Community 150 - "guard-limits.mjs"
Cohesion: 0.42
Nodes (6): claim(), DISPATCH_TIMEOUT_MS(), marker(), safe(), unclaimed(), withDeadline()

### Community 151 - "0037: Layer membership defined by intrinsic properties, priced by load cost"
Cohesion: 0.42
Nodes (8): estimateCost(), parseDirectory(), priceFor(), priceTable(), readSummaries(), readTranscript(), sessionUsage(), topModel()

### Community 152 - "cmd/agent-isolation.mjs"
Cohesion: 0.22
Nodes (9): map/hooks-and-sessions.md, PostToolUse (Claude Code hook), PreCompact (Claude Code hook), PreToolUse (Claude Code hook), SessionEnd (Claude Code hook), SessionStart (Claude Code hook), Stop (Claude Code hook), SubagentStart (Claude Code hook) (+1 more)

### Community 153 - "Cost"
Cohesion: 0.22
Nodes (9): bank-memory / Faster, bank-memory / Lean context, bank-memory / Worth its context, Cost, curate / Cost per kept item, curate / Valuable, orchestrate / Lean process, orchestrate / Lower cost at kept quality (+1 more)

### Community 154 - "Steps"
Cohesion: 0.29
Nodes (8): audit snapshot command, backlog sync command, bank context command, curate-bg command, log-sweep command, Orca launch (ORCA_AGENT_LAUNCH), SessionStart (agy event), skills-sync command

### Community 155 - "SessionStart (agy event)"
Cohesion: 0.25
Nodes (8): context-check command, git-guard command, guard run command, PostToolUse (agy event), PreInvocation (agy event), PreToolUse (agy event), Stop (agy event), sync command

### Community 156 - "Subagent"
Cohesion: 0.25
Nodes (8): ADR 0032: One memory bank, shared by all projects and CLIs, curated manually, ADR 0033: Curate keeps a trace of every candidate and reads mechanical session signals, ADR 0034: Backlog of plain files in the bank replaces state.md and branch states, ADR 0035: Stub signals carry tool error text; session log uses a fixed template, ADR 0037: Layer membership defined by intrinsic properties, priced by load cost, ADR 0039: Work layer: links mean ownership, item state is derived, ADR 0040: Rule/skill boundary as retrieval reachability, ADR 0041: Guards: definition, two effects, one declaration for every CLI, authored by hand

### Community 158 - "ADR 0032: One memory bank, shared by all projects and CLIs, curated manually"
Cohesion: 0.33
Nodes (6): LAYER, ANY_SKILL_RE, skillName(), skillRe(), skillTargetRe(), FM_RE

### Community 159 - "instruments.md"
Cohesion: 0.29
Nodes (7): adapterCallsCommand(), adapterCommands(), checkParity(), escRe(), hookCommands(), parseParityTable(), registeredCommands()

### Community 160 - "Audit Measures System"
Cohesion: 0.33
Nodes (7): boundaryFiles(), isScopeSource(), scopeFiles(), src(), toolFiles(), walkFiles(), Boundaries and conventions

### Community 161 - "Automation"
Cohesion: 0.29
Nodes (7): Automation, bank-memory / Knowledge measures (snapshot history), curate / Captured, curate / Good drafts, orchestrate / Autonomy, orchestrate / Flexibility, orchestrate / High confidence

### Community 163 - "0033: Curate keeps a trace of every candidate and reads mechanical session signals"
Cohesion: 0.53
Nodes (5): guardRun(), parseRun(), readHookJson(), run(), SUBS

### Community 164 - "0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs"
Cohesion: 0.47
Nodes (6): checkBoundary(), checkTools(), graphFrom(), graphOf(), importSpecs(), resolveSpec()

### Community 165 - "color.mjs"
Cohesion: 0.33
Nodes (6): checkHot(), checkRoot(), designFiles(), isDesignSource(), layerOf(), walkHot()

### Community 166 - "Bank Storage Layout"
Cohesion: 0.33
Nodes (6): Brief Design (Verbatim Decisions + Line Ranges), One Item Per Run, Verify After Every Call, Worktree Isolation, Proposal: Orchestrate Briefs, Proposal: Orchestrate One Item

### Community 167 - "One Item Per Run"
Cohesion: 0.33
Nodes (6): 0032: One memory bank, shared by all projects and CLIs, curated manually, Amendment (2026-11-08): background curate, Consequences, Context, Decision, Rejected options

### Community 168 - "0040: Rule/skill boundary as retrieval reachability"
Cohesion: 0.33
Nodes (5): 0036: Ollama as an optional external tool for note embeddings, Alternatives considered, Consequences, Context, Decision

### Community 169 - "Audit Working Directory (A/ and /tmp/)"
Cohesion: 0.33
Nodes (5): 0040: Rule/skill boundary as retrieval reachability, Consequences, Context, Decision, Rejected options

### Community 170 - "ADR 0036: Ollama as an optional external tool for note embeddings"
Cohesion: 0.33
Nodes (5): 0041: Guards: definition, two effects, one declaration for every CLI, authored by hand, Consequences, Context, Decisions, Superseded

### Community 172 - "Bank UI Documentation"
Cohesion: 0.50
Nodes (5): checkCmdThin(), checkImports(), findCycle(), importViolations(), isCmdInfra()

### Community 173 - "0033: Curate keeps a trace of every candidate and reads mechanical session signals"
Cohesion: 0.40
Nodes (5): Dashboard Cards (Bank Check + Session Context), Guards View, Kanban Board, Trash System, Bank UI Documentation

### Community 174 - "0042: Orchestrate: one item per run, tiered planning, auto as a mode"
Cohesion: 0.40
Nodes (5): 0033: Curate keeps a trace of every candidate and reads mechanical session signals, Consequences, Context, Decision, Rejected options

### Community 175 - "0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs"
Cohesion: 0.40
Nodes (5): 0035: Stub signals carry tool error text; session log uses a fixed template, Consequences, Context, Decision, Rejected options

### Community 176 - "0042: Orchestrate: one item per run, tiered planning, auto as a mode"
Cohesion: 0.40
Nodes (5): 0037: Layer membership defined by intrinsic properties, priced by load cost, Consequences, Context, Decision, Rejected options

### Community 177 - "0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs"
Cohesion: 0.40
Nodes (5): History rows, Judge instrument, Prior audit, Shared conventions, Shared populations

### Community 178 - "color.mjs"
Cohesion: 0.50
Nodes (4): Layer Architecture (cmd → feature → entity → infra → source), Code Architecture Documentation, docs/policies/coding-standards.md, Code Architecture Proposal (2026-10-31)

### Community 179 - ".exec"
Cohesion: 0.50
Nodes (4): 0042: Orchestrate: one item per run, tiered planning, auto as a mode, Context, Decisions, Superseded

### Community 180 - "post-commit"
Cohesion: 0.50
Nodes (4): 0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs, Context, Decisions, Superseded

### Community 181 - "ADR 0036: Ollama as an optional external tool for note embeddings"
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
- **231 isolated node(s):** `../../bin/y.mjs`, `../registry.mjs`, `ADR-0034`, `agents/lead.md`, `commands/brainstormer/SKILL.md` (+226 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1189 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **11 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `cfg()` connect `entity/guard.mjs` to `feature/setup.mjs`, `tmp`, `work layer (task and session state)`, `g`, `session-audit.mjs`, `feature/search.mjs`, `audit-bank-scan.mjs`, `cmd/guard.mjs`, `serve.mjs`, `sync-commit.test.mjs`, `Findings Data Schema`, `commit.mjs`, `feature/check.mjs`, `feature/search.mjs`, `verify.mjs`, `Work: `work/<project>/``, `prep.mjs`, `guard-limits.mjs`, `tmp`, `0037: Layer membership defined by intrinsic properties, priced by load cost`, `driver.mjs`, `feature/backlog.mjs`, `feature/check.mjs`, `curate/bg.mjs`, `serve.mjs`, `judge-populations.mjs`, `driver.mjs`, `feature/log-sweep.mjs`, `contract.test.mjs`, `ledger.mjs`, `cache.mjs`, `feature/context-check.mjs`, `measure-kit.mjs`, `share`, `latestPer`, `ADR 0036: Ollama as an optional external tool for note embeddings`, `Repo Grep Overview`, `Bank Guard Checks`, `feature/uninstall.mjs`, `archive.mjs`, `gate.test.mjs`, `backlog-sync.test.mjs`, `Steps`, `skill-use.test.mjs`, `Code index: how this code space is indexed and asked`, `bank-use.test.mjs`, `Curate Pipeline Design`, `repo-grep.mjs`, `Bank (memory data repo)`, `Code index: how this code space is indexed and asked`, `isoWeek`, `cfg`, `GitHub PR Utilities`, `guard-block-fires-per-session.mjs`, `feature/skill-use.mjs`, `report.mjs`, `Adapter Command Parity`, `cmd/guard.mjs`?**
  _High betweenness centrality (0.050) - this node is a cross-community bridge._
- **Are the 4 inferred relationships involving `tmp()` (e.g. with `bank-guards.test.mjs` and `bank-lifecycle.test.mjs`) actually correct?**
  _`tmp()` has 4 INFERRED edges - model-reasoned connections that need verification._
- **What connects `../../bin/y.mjs`, `../registry.mjs`, `ADR-0034` to the rest of the system?**
  _231 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `feature/setup.mjs` be split into smaller, more focused modules?**
  _Cohesion score 0.0518018018018018 - nodes in this community are weakly interconnected._
- **Why does `Pstack: Models` connect `checkParity` to `sections.mjs`, `guard-reply.mjs`?**
  _High betweenness centrality (0.039) - this node is a cross-community bridge._

### Low-confidence Hints
_AMBIGUOUS edges — the extractor was unsure. Verify before acting on these._

- **What is the exact relationship between `Orca dispatch design proposal (2026-11-22)` and `pstack/models.md`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._
- **What is the exact relationship between `post-checkout Hook (hooks/git/post-checkout)` and `ADR 0044: Code Index Layering`?**
  _Edge tagged AMBIGUOUS (relation: references) - confidence is low._