# Graph Report - luna-bank-framework  (2026-12-08)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 5393 nodes · 17819 edges · 202 communities (191 shown, 11 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 423 edges (avg confidence: 0.87)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `84fb8afc`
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
- Bank UI Documentation
- 0033: Curate keeps a trace of every candidate and reads mechanical session signals
- 0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs
- color.mjs
- Bank Storage Layout
- One Item Per Run
- 0040: Rule/skill boundary as retrieval reachability
- .attachShadow
- Component Map
- Audit Working Directory (A/ and /tmp/)
- ADR 0036: Ollama as an optional external tool for note embeddings
- mermaid-theme.js
- .attachShadow
- Audit Working Directory (A/ and /tmp/)
- ADR 0036: Ollama as an optional external tool for note embeddings
- mermaid-theme.js
- mermaid-theme.js
- Audit Working Directory (A/ and /tmp/)
- ADR 0036: Ollama as an optional external tool for note embeddings
- mermaid-theme.js
- mermaid-theme.js
- .attachShadow
- Component Map
- 0033: Curate keeps a trace of every candidate and reads mechanical session signals
- post-commit
- .attachShadow
- Component Map
- Shared conventions
- post-commit
- Driver Final Test Suite
- One Item Per Run
- 0032: One memory bank, shared by all projects and CLIs, curated manually
- 0036: Ollama as an optional external tool for note embeddings
- test-results-reporter.mjs

## God Nodes (most connected - your core abstractions)
1. `cfg()` - 207 edges
2. `tmp()` - 202 edges
3. `runFiles()` - 114 edges
4. `today()` - 90 edges
5. `isoWeek()` - 84 edges
6. `BANK` - 84 edges
7. `esc()` - 71 edges
8. `readJson()` - 66 edges
9. `panel()` - 63 edges
10. `project()` - 61 edges

## Surprising Connections (you probably didn't know these)
- `Invariants and gotchas` --references--> `prsByHead()`  [INFERRED]
  docs/map.md → bin/infra/gh.mjs
- `5. Session log and close` --references--> `closeLogFile()`  [INFERRED]
  docs/spec/memory/README.md → bin/entity/log.mjs
- `bank-memory / Faster` --references--> `toolCalls()`  [INFERRED]
  docs/spec/audit/instruments.md → bin/source/claude.mjs
- `curate / Good drafts` --references--> `runFiles()`  [INFERRED]
  docs/spec/audit/instruments.md → bin/entity/run.mjs
- `Annotated directory tree` --references--> `cfg()`  [INFERRED]
  docs/map.md → bin/infra/config.mjs

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Code index maintenance flow** — docs_spec_code_index_readme_doc, docs_spec_code_index_readme_fresh_graph, docs_policies_graphify_doc, hooks_git_post_checkout_doc [EXTRACTED 0.85]
- **Per-unit effort dispatch configuration flow** — docs_adr_0045_orchestrator_picks_per_unit_effort_per_unit_effort, docs_adr_0045_orchestrator_picks_per_unit_effort_pstack_models, docs_adr_0045_orchestrator_picks_per_unit_effort_models_lint, docs_adr_0045_orchestrator_picks_per_unit_effort_opencode_variant, docs_adr_0045_orchestrator_picks_per_unit_effort_default_comment [EXTRACTED 0.85]
- **Role Context Delivery Channels** — adapters_opencode_bank, adapters_agy_bank, hooks_hooks_json [EXTRACTED 0.85]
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
- **Test suite proving guard behaviour** — bin_entity_guard_lint_test, bin_bank_cli_test, bin_entity_guard_signal_test [EXTRACTED 0.90]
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
- **Claim and status-write guards** — docs_spec_orchestrate_readme_dispatcher, docs_spec_orchestrate_readme_status_write [INFERRED 0.80]
- **Worktree kinds and pstack model routing** — docs_map_backlog_and_orchestrate_backlog, docs_map_backlog_and_orchestrate_item_worktree, docs_map_backlog_and_orchestrate_agent_isolation_copy, docs_map_backlog_and_orchestrate_pstack_models, docs_map_backlog_and_orchestrate_lead_role [INFERRED 0.80]
- **agy hook event handling by bin/entity/agy-hooks.mjs** — bin_entity_agy_hooks, adapters_agy_readme_sessionstart, adapters_agy_readme_pretooluse, adapters_agy_readme_preinvocation, adapters_agy_readme_posttooluse, adapters_agy_readme_stop [INFERRED 0.85]
- **Fail-open behaviour across dispatcher, checks and match keys** — docs_spec_memory_guards_fail_open, docs_spec_memory_guards_dispatcher, docs_spec_memory_guards_check_script, docs_spec_memory_guards_bank_guard [INFERRED 0.85]
- **Independent review gate** — docs_spec_orchestrate_readme_review_step, docs_spec_orchestrate_readme_independent_review, agents_reviewer, docs_spec_orchestrate_readme_worker_done, docs_spec_orchestrate_readme_orca_lead [INFERRED 0.85]
- **Orchestrate one-item flow: claim, implement, review, PR, merge, handoff** — docs_spec_orchestrate_readme_dispatcher, docs_spec_orchestrate_readme_ready_item, docs_spec_orchestrate_readme_worktree, docs_spec_orchestrate_readme_implement_step, docs_spec_orchestrate_readme_review_step, docs_spec_orchestrate_readme_pull_request_step, docs_spec_orchestrate_readme_merge_approval_step, docs_spec_orchestrate_readme_handoff_step [INFERRED 0.90]

## Communities (202 total, 11 thin omitted)

### Community 0 - "feature/setup.mjs"
Cohesion: 0.04
Nodes (133): run(), appendComment(), backlogOf(), bdirRel(), byTaken(), causeWarning(), claimKey(), claimPath() (+125 more)

### Community 1 - "session-analysis.mjs"
Cohesion: 0.04
Nodes (18): bankRoot(), setup(), writeSessionHandle(), AGENTS_DIR, EXPECTED, NOW, NOW, NOW_MS (+10 more)

### Community 2 - "session-audit.mjs"
Cohesion: 0.05
Nodes (67): countFindings(), readFindings(), stepFolders(), ROLE_STEP, runFiles(), rj(), staged(), units() (+59 more)

### Community 3 - "tmp"
Cohesion: 0.05
Nodes (50): cellLabel(), cellTooltip(), EVENT_SHORT, shortAge(), statusIcon(), TRACE_CODES, TRACE_LABELS, cliC() (+42 more)

### Community 4 - "feature/check.mjs"
Cohesion: 0.05
Nodes (53): stb(), formatQuotaReset(), buildIdleWorkers(), CI_DISPLAY, formatPushToGreen(), hm(), itemIdFromPath(), leadIdleMin() (+45 more)

### Community 5 - "g"
Cohesion: 0.05
Nodes (56): whyBank(), datesIn(), heldIn(), settledIn(), inBank(), agyStage(), args(), call() (+48 more)

### Community 6 - "session-audit.mjs"
Cohesion: 0.05
Nodes (69): agentRegistryProblems(), CLI_SET, CLIS, DISPATCH_REL, escRe(), isSepRow(), modelNames(), parseModels() (+61 more)

### Community 7 - "feature/search.mjs"
Cohesion: 0.04
Nodes (46): blockBank(), brokenCtx(), brokenFw(), EXPECTED_SEARCH_HELP, guardRun(), PRE, REPO_ROOT, staleBank() (+38 more)

### Community 8 - "audit-history.mjs"
Cohesion: 0.09
Nodes (63): run(), run(), run(), backfillKeys(), bdir(), claimedItem(), doneNames(), itemForName() (+55 more)

### Community 9 - "serve.mjs"
Cohesion: 0.07
Nodes (55): run(), run(), appendAction(), cleanLine(), cleanToken(), clipUtf8(), detectCli(), detectSession() (+47 more)

### Community 10 - "run.mjs"
Cohesion: 0.09
Nodes (58): run(), run(), fileLines(), fileScore(), fileSessions(), realish(), repoRel(), repoRelAny() (+50 more)

### Community 11 - "feature/search.mjs"
Cohesion: 0.05
Nodes (45): bareSync(), claudeMatches(), LSOF_ENV, put, rmBg(), runNode(), sessionStartCmds(), settle() (+37 more)

### Community 12 - "Findings Data Schema"
Cohesion: 0.07
Nodes (61): run(), backlogItemOf(), commentText(), doneDateOf(), doneFinishedAt(), donePr(), itemRel(), KINDS (+53 more)

### Community 13 - "commit.mjs"
Cohesion: 0.06
Nodes (47): appendRows(), endsWithNewline(), historyPath(), ISO_WEEK_RE, isoWeek(), judgeDir(), lastEndedWeek(), LEGACY_AUDIT_REL (+39 more)

### Community 14 - "feature/check.mjs"
Cohesion: 0.09
Nodes (52): { t, repo, withMode, withSharedMode, withReal, withCustom, spawnReal }, fakeGhBin(), getChildCtxRun(), getFakeGhBin(), getLookupFailRun(), getMainCtxRun(), getMarkedWorkerRun(), getSyncRepo() (+44 more)

### Community 15 - "measure-kit.mjs"
Cohesion: 0.08
Nodes (50): run(), bashSearch(), claudeScan(), claudeSession(), isZeroHit(), opencodeScan(), projectOf(), projects (+42 more)

### Community 16 - "feature/context.mjs"
Cohesion: 0.06
Nodes (43): DROPPED_MEASURES, KEPT_MEASURE_IDS, auditState, curateState, ensureAuditCurateLoaded(), onCurateReady(), onDataReady(), resetAuditCurateData() (+35 more)

### Community 17 - "serve.mjs"
Cohesion: 0.11
Nodes (50): run(), run(), initCacheDir(), BOT_NAMES, botRoleFromCwd(), dispatcherRolePath(), dispatcherSessionPath(), HANDLE_RE (+42 more)

### Community 18 - "verify.mjs"
Cohesion: 0.05
Nodes (33): compute(), LAYERS, ROWS, compute(), DRAFT_LAYERS, reasonKey(), compute(), compute() (+25 more)

### Community 19 - "Work: `work/<project>/`"
Cohesion: 0.08
Nodes (46): ACTC, badge(), BANK_LAYERS, barChart(), CURATE_ROLES, detailTable(), ekBadge(), EKINDS (+38 more)

### Community 20 - "log-list.mjs"
Cohesion: 0.07
Nodes (53): asst(), fixture(), add(), attributeGrowth(), auditSubagents(), bashKey(), collect(), collectForks() (+45 more)

### Community 21 - "prep.mjs"
Cohesion: 0.09
Nodes (53): bankItemOf(), itemOfRel(), backlogLine(), extractSignals(), fitSection(), ITEM_USES, lineBytes(), renderFiles() (+45 more)

### Community 22 - "ref_node_url"
Cohesion: 0.10
Nodes (32): environment(), names, setup(), agyBin(), claudeBin(), claudeEnv(), cleanPath(), gitRepoWithHook() (+24 more)

### Community 23 - "tmp"
Cohesion: 0.05
Nodes (22): CLASSES, KINDS, compute(), KINDS, ROWS, compute(), NOW, NOW (+14 more)

### Community 24 - "entity/guard.mjs"
Cohesion: 0.11
Nodes (51): KANBAN_STATES, buildQuestionItemGroups(), defaultKanbanState(), DONE_DAYS, finishSortMs(), formatDoneFinish(), formatLocalHHMM(), ghStaleAge() (+43 more)

### Community 25 - "driver.mjs"
Cohesion: 0.09
Nodes (43): run(), run(), readPidDir(), readSessionPids(), sessionEnded(), collect(), readSizes(), firstLine() (+35 more)

### Community 26 - "feature/backlog.mjs"
Cohesion: 0.07
Nodes (45): run(), guardFoldersWithoutDecl(), folderProblems(), guardProblems(), layerDirs(), buildRolePrompt(), ROLE_SECTIONS, readSkillOverrides() (+37 more)

### Community 27 - "session-analysis.mjs"
Cohesion: 0.10
Nodes (43): appendFinding(), archivedLog(), ruleProblems(), dropItems(), firstBy(), dedupeManifestClaims(), F(), mergeDraftTargets() (+35 more)

### Community 28 - "curate/bg.mjs"
Cohesion: 0.11
Nodes (45): askGemini(), assertOk(), collectQuotaScanNodes(), CONTROL_MATCHERS, defaultOrcaRunner(), detectFailureState(), ensureGeminiWindow(), EXIT (+37 more)

### Community 29 - "serve.mjs"
Cohesion: 0.05
Nodes (31): baseEnv, fakeBin, fresh(), fxCache, here, home, p1Records, writeTranscript() (+23 more)

### Community 30 - "role-map.mjs"
Cohesion: 0.06
Nodes (37): mkSkill(), bash(), call(), fakeBin, OTHER, PAST, put, REPO (+29 more)

### Community 31 - "judge-populations.mjs"
Cohesion: 0.08
Nodes (46): run(), blobVec(), budgeted(), budgetError(), checked(), chunkNote(), cosine(), embedModel() (+38 more)

### Community 32 - "driver.mjs"
Cohesion: 0.11
Nodes (41): applyLists(), entryKind(), runFilesOrFlat(), runProject(), appendRunEnd(), costText(), ERROR_MAX, FAIL_CLASSES (+33 more)

### Community 33 - "map.test.mjs"
Cohesion: 0.12
Nodes (38): ruleItems(), rulesDir(), rulesRoot(), ARCHIVE_SKILLS_DIR, CLAUDE_SKILLS_REL, commandText(), descLines(), firstDescLine() (+30 more)

### Community 34 - "feature/log-sweep.mjs"
Cohesion: 0.08
Nodes (35): stuckError(), startWindowMs(), ALIAS, ALIASES, preflight(), preflightWorstMs(), routed(), env (+27 more)

### Community 35 - "contract.test.mjs"
Cohesion: 0.07
Nodes (30): compute(), compute(), PLATFORMS, compute(), compute(), compute(), mergedPrNumber(), compute() (+22 more)

### Community 36 - "ledger.mjs"
Cohesion: 0.10
Nodes (46): addTicketPrLink(), BACKLOG_VALUE_FLAGS, buildPrExcludeRe(), checkB1(), checkB2(), checkB3(), checkB6(), checkB7() (+38 more)

### Community 37 - "cache.mjs"
Cohesion: 0.14
Nodes (39): extractMeasureSeries(), AUDIT_KPIS, REPORT_CARD_MEASURES, PROJ_COLORS, renderBandMinisPanel(), renderCatalogPanel(), renderGuardsStackedPanel(), computeKpi() (+31 more)

### Community 38 - "feature/context-check.mjs"
Cohesion: 0.14
Nodes (40): chip(), flagChips(), itemStateOf(), stateChips(), isBacklogItem(), isOpenWork(), itemIdOf(), refKindLabel() (+32 more)

### Community 39 - "Memory Bank ADRs"
Cohesion: 0.05
Nodes (30): ROLE_MODES, ADAPTER_CLIS, ADAPTERS, ALLOWED, checkAgentCaps(), ENTRY, FAIL_MODE, FEATURE_DOMAIN_DAG (+22 more)

### Community 40 - "ask-gemini.mjs"
Cohesion: 0.06
Nodes (23): NOW, NOW, CLEAN_TYPE_SET, compute(), CLEAN_TYPE_SET, compute(), CLEAN, ROWS (+15 more)

### Community 41 - "feature/log-stub.mjs"
Cohesion: 0.13
Nodes (44): hooksOf(), apFile(), appliedRow(), apply(), applyChosen(), applyVetoes(), bankSha(), buildPlan() (+36 more)

### Community 42 - "sections.mjs"
Cohesion: 0.09
Nodes (33): actionLedgerDir(), actionLedgerFile(), countClaudeCompactions(), opencodeCompactionCounts(), buildTranscriptLookup(), collect(), endedRunsForProject(), isRunEnd() (+25 more)

### Community 43 - "measure-kit.mjs"
Cohesion: 0.09
Nodes (34): createOldCheckout(), readOldFile(), gitMs(), affectedCurateRoles(), BIN_DIR, changedLineNumbers(), changedPromptFiles(), checkCurateSliceValues() (+26 more)

### Community 44 - "cfg"
Cohesion: 0.12
Nodes (34): isPrMerge(), parsePrMerge(), doneBranch(), doneItems(), doneParents(), idleTier(), items(), listDoneIn() (+26 more)

### Community 45 - "setup-helpers.mjs"
Cohesion: 0.06
Nodes (26): filesOf(), mkSyncRepos(), put, snapshots(), movePre(), fileStub(), gb(), linked() (+18 more)

### Community 46 - "parse"
Cohesion: 0.07
Nodes (42): Bank Memory Spec (README), adapters.md, ADR 0032: Memory Bank, ADR 0034: Backlog Replaces State, ADR 0036: Ollama Embeddings, ADR 0037: Layer Membership Definitions, ADR 0039: Work Layer Derived States, ADR 0040: Rule-Skill Boundary (+34 more)

### Community 47 - "Cost"
Cohesion: 0.13
Nodes (37): run(), agyHooksStep(), agySkillsStep(), bankSkeleton(), claudeLinks(), colorStatus(), configAndCliLinks(), dependencyStep() (+29 more)

### Community 48 - "curate/bg.mjs"
Cohesion: 0.09
Nodes (27): BY_LAYER, CURATE_RUN_V1, CURATE_RUN_V2, dayOf(), GUARD_V1, KIND_TABLE, missingPaths(), sampleRow() (+19 more)

### Community 49 - "feature/sync.mjs"
Cohesion: 0.10
Nodes (34): worktreeBranch(), agySessionsDir(), BG_LOG_FILE, BG_OFF_FILE, BG_SKIP_FILE, cacheRoot(), dbPath(), opencodeSessionsDir() (+26 more)

### Community 50 - "fs.mjs"
Cohesion: 0.06
Nodes (12): BASELINE_GLOBALS, clearDir(), GLOBAL_KEYS, INDEX_HTML, put(), resetUiState(), runPage(), stateOf() (+4 more)

### Community 51 - "share"
Cohesion: 0.08
Nodes (19): groupGuardsByMoment(), MOMENT_LABEL, MOMENTS, ui, groupTrash(), KIND_ORDER, byId, byId (+11 more)

### Community 52 - "latestPer"
Cohesion: 0.10
Nodes (25): clip80(), decisionKey(), DRAFT_SKIPS, LEDGER_REL, MERGE_FIELDS, mergeDecisions(), norm(), parseLedgerLines() (+17 more)

### Community 53 - "Memory: adapters"
Cohesion: 0.10
Nodes (29): FINDING_KINDS, normalizeSession(), resolveTranscript(), claudeSessions(), claudeIndexFromRows(), defaultEventCache, readGraphifyUse(), rulesWindowBounds() (+21 more)

### Community 54 - "Repo Grep Overview"
Cohesion: 0.15
Nodes (27): lastSnapshotAt(), withLedgerLock(), auditMain(), isDue(), removeMeasureRows(), snapshot(), rmLock(), withSetupLock() (+19 more)

### Community 55 - "Bank Guard Checks"
Cohesion: 0.13
Nodes (29): createLiveCostReader(), cachedOf(), defaultRouterDb(), join9(), loadRows(), readMeta(), resolve(), agentOutput() (+21 more)

### Community 56 - "Module Catalog Spec"
Cohesion: 0.20
Nodes (31): AUDIT_PANELS, AUDIT_PANELS_MORE, shapeCleanupBatches(), shapeCurateAcceptedPerRun(), shapeNeverLoadedSkills(), shapeUnreadNotes90d(), curateRoleC(), groupHeader() (+23 more)

### Community 57 - "feature/uninstall.mjs"
Cohesion: 0.10
Nodes (20): COMMON, HERE, ROOT, FOREVER, compute(), rowTokens(), GROUPING, loadKinds() (+12 more)

### Community 58 - "Curate Run Findings"
Cohesion: 0.08
Nodes (19): firstSentence(), parseComment(), parseItemMarkdown(), parseTodo(), kb, byId, fakeWindow, mkNode() (+11 more)

### Community 59 - "Guard Dispatch"
Cohesion: 0.10
Nodes (26): compute(), BRAINSTORMER_CHECKS, checkBrainstormerSession(), checkDispatcherSession(), checkLeadSession(), checkRoleSession(), DISPATCHER_CHECKS, INVARIANT_PRECISION (+18 more)

### Community 60 - "Coding Standards"
Cohesion: 0.14
Nodes (30): api(), doCommit(), doSem(), fetchRefs(), FKEY(), hashFile(), home(), isAutoCollapseView() (+22 more)

### Community 61 - "pure.test.mjs"
Cohesion: 0.14
Nodes (29): logOf(), archiveOne(), archiveProof(), arr(), combineByTarget(), exists(), fsyncDir(), hold() (+21 more)

### Community 62 - "Memory: role session context Specification"
Cohesion: 0.15
Nodes (23): aggregateLiveCost(), CTX_LIMIT, CTX_SUB, freshnessChipText(), freshnessState(), itemFreshness(), localDateKey(), needsYouLines() (+15 more)

### Community 63 - "feature/log-sweep.mjs"
Cohesion: 0.13
Nodes (21): hasMatch(), input(), matchError(), matchGuard(), pathOf(), test, texts(), vals() (+13 more)

### Community 64 - "testkit.mjs"
Cohesion: 0.14
Nodes (24): appendSignal(), clip(), DETAIL_MAX, GUARD_KINDS, readSignals(), shape(), SIGNAL_EFFECTS, SIGNAL_KINDS (+16 more)

### Community 65 - "audit-history.mjs"
Cohesion: 0.13
Nodes (25): DOCS_DIR, LAYERS, searchSources(), BANK_BIN, extractFactSource(), factSources(), fieldProblems(), indexItems() (+17 more)

### Community 66 - "guard-reply.mjs"
Cohesion: 0.08
Nodes (27): Agent: Implementer, Skill: Delegate to Subagent, Reference: Orchestrate Auto, Reference: Orchestrate Planning, Skill: Orchestrate SKILL.md, Judgment-Based Agent Roles, Auto Mode as Argument, Agent Isolation Hook (+19 more)

### Community 67 - "parse"
Cohesion: 0.15
Nodes (28): BANK_JS, check(), CLI_TIMEOUT_MS, extractStep(), failNoRun(), firstBad(), lines(), markReady() (+20 more)

### Community 68 - "archive.mjs"
Cohesion: 0.10
Nodes (29): ADR 0045 orchestrator picks per-unit effort, docs/spec/memory/README.md, pstack/models.md, agent-isolation hook, Backlog lane, bank backlog, check-playbooks.mjs, Dispatch (+21 more)

### Community 69 - "gate.test.mjs"
Cohesion: 0.16
Nodes (21): readGuards(), byVersion(), eventsOf(), findGuard(), mine(), tally(), cmp(), HEADER (+13 more)

### Community 70 - "backlog-sync.test.mjs"
Cohesion: 0.24
Nodes (28): bashSegments(), checkB5(), checkD1(), checkD2(), checkD3(), checkD5(), checkL10(), checkL11() (+20 more)

### Community 71 - "Steps"
Cohesion: 0.13
Nodes (23): bareName(), candidatesFromEvent(), collectGraphifyEvents(), extractIdentifier(), findGraph(), graphifyNames(), graphNodeSearches(), GREP_VAL_FLAGS (+15 more)

### Community 72 - "pstack-models.mjs"
Cohesion: 0.11
Nodes (27): agents/dumbee.md, agents/researcher.md, agents/reviewer.md, agents/thinker.md, CLAUDE.md, agents/implementer.md, pstack/bank.md, pstack/orca.md (+19 more)

### Community 73 - "audit-history.mjs"
Cohesion: 0.16
Nodes (24): run(), botContext(), file(), groupNames(), isOff(), offSet(), setOff(), SUBAGENT_SWITCHABLE (+16 more)

### Community 74 - "commit.mjs"
Cohesion: 0.20
Nodes (25): bankRoot(), canonInput(), canonTool(), CONFIG_PATH, detach(), dump(), hookAfterTool(), hookBeforeTool() (+17 more)

### Community 75 - "runAskGemini"
Cohesion: 0.17
Nodes (23): guardRun(), guardSignal(), parseRun(), readHookJson(), run(), SUBS, answer(), CHECK() (+15 more)

### Community 76 - "cache.mjs"
Cohesion: 0.17
Nodes (22): run(), toolEventsDir(), toolEventsStateDir(), sidSafe(), appendToolEvent(), cleanError(), clip(), ERROR_MAX (+14 more)

### Community 77 - "feature/skill-use.mjs"
Cohesion: 0.17
Nodes (21): run(), AGY_HOOK_KEY, agyHooksFile(), agyHookSpec(), isOurs(), lst(), rp(), setupLockDir() (+13 more)

### Community 78 - "test-select.mjs"
Cohesion: 0.15
Nodes (16): curateDir(), RUN_RE, runDate(), collect(), curateFindingRows(), NOW, put(), collect() (+8 more)

### Community 79 - "Audit framework spec"
Cohesion: 0.17
Nodes (23): isDraftLayer(), LAYER, archiveSourceFiles(), applyLines(), archiveResolved(), commit(), commitMessage(), CURATE_COMMIT_PREFIX (+15 more)

### Community 80 - "Ollama Embeddings Decision"
Cohesion: 0.13
Nodes (18): bashCall(), collectVars(), exitFromResult(), expandVars(), extractText(), hasToolResult(), normalizeRecords(), parseBashArgv() (+10 more)

### Community 81 - "skill-use.test.mjs"
Cohesion: 0.10
Nodes (24): Config Defaults (Timeouts and Windows), ADR 0033: Curate Trace and Signals, ADR 0043: Curate Pipeline Shape, Curate Pipeline Documentation, ADR 0033: Curate Trace and Signals, Curate Role Split Proposal (2026-10-24), Curate Failure Modes Audit, adapters.md (curate refs) (+16 more)

### Community 82 - "Code index: how this code space is indexed and asked"
Cohesion: 0.13
Nodes (21): adapterCfg(), agyDir(), canonicalEvent(), configPath, denyOf(), findTranscript(), HANDLERS, hasUserInput() (+13 more)

### Community 83 - "capture-measure.mjs"
Cohesion: 0.11
Nodes (19): listed, rawArgs, run(), agentIsolation(), formatCmdHelp(), formatTopHelp(), GROUPS, ALIASES (+11 more)

### Community 84 - "bank-use.test.mjs"
Cohesion: 0.14
Nodes (21): run(), ISO_WEEK_RE, MONTH_RE, buildMeasureComparison(), classifyChangeType(), CODE_PREFIXES, computeSessionCosts(), findCitingFixItems() (+13 more)

### Community 85 - "inputs.mjs"
Cohesion: 0.13
Nodes (20): CLASSES, SKIP_REASONS, LABELS, STATUSES, validateBatch(), WRITES, val(), validate() (+12 more)

### Community 86 - "Curate Pipeline Design"
Cohesion: 0.14
Nodes (22): newRunId(), readUnits(), runDir(), runExists(), runStamp(), sourceFiles(), statusUnreadable(), unitsPath() (+14 more)

### Community 87 - "bank-use.test.mjs"
Cohesion: 0.26
Nodes (20): esc(), ensureAuditMeasuresLoaded(), buildKpiItem(), renderCatalogTopic(), judgeMeasure(), fmtU(), kpiStrip(), PRKIND (+12 more)

### Community 88 - "protocol.md"
Cohesion: 0.17
Nodes (21): ../sub/c.mjs, FULL_TARGETS, main(), parseArgs(), recordTestResults(), REPO, REPORTER, RESULTS_REPORTER (+13 more)

### Community 89 - "audit-session-cost.mjs"
Cohesion: 0.09
Nodes (23): adapters.md, agents/lead.md, onboard-agy-onto-the-bank-2026-11-24.md, role-session-context-spec.md, worker-sessions-get-subagent-context-2026-11-25.md, sessionstart-context-not-in-subagents.md, commands/brainstormer/SKILL.md, commands/dispatcher/SKILL.md (+15 more)

### Community 90 - "repo-grep.mjs"
Cohesion: 0.15
Nodes (17): BG_FORMS, run(), run(), mkrun(), args2(), curateBg(), GATE_SKIP_NOTICE, httpPing() (+9 more)

### Community 91 - "Bank (memory data repo)"
Cohesion: 0.09
Nodes (23): Run State Entity Test Suite, Apply Test Suite, Archive Module, Archive Test Suite, Background Curate Module, Commit Stamp Test Suite, Commit Test Suite, Prep Module (+15 more)

### Community 92 - "0044: Code-index layering"
Cohesion: 0.19
Nodes (20): el(), ESC_MAP, fmt(), WORKER_FAIL_STATES, WORKER_LIVE_STATES, workerIcon(), workerRowResult(), checkCard() (+12 more)

### Community 93 - "dependency-install.mjs"
Cohesion: 0.12
Nodes (20): Orchestrate SKILL.md, Claude CLI, Recount Scripts (D/ directory), docs/goals.md, Audit Snapshot Topic Measures Proposal, docs/reference/eval-pilot-design.md, Budget tuning, eval/curate-roles/ (+12 more)

### Community 94 - "audit-bank-scan.mjs"
Cohesion: 0.11
Nodes (17): Curate Commit Module, 0035: Stub signals carry tool error text; session log uses a fixed template, Consequences, Context, Decision, Rejected options, 0037: Layer membership defined by intrinsic properties, priced by load cost, Consequences (+9 more)

### Community 95 - "Code index: how this code space is indexed and asked"
Cohesion: 0.21
Nodes (21): claudeCalls(), collectAgy(), collectClaude(), collectOpencode(), compareMeasure(), computeMeasures(), isoWeek(), JOIN_MS (+13 more)

### Community 96 - "Dispatch Timeout Guards"
Cohesion: 0.18
Nodes (18): matchCommand(), collect(), classify(), hasInScopeSession(), hasMatchCmd(), idleReport(), indexRootSessions(), isRootRow() (+10 more)

### Community 97 - "isoWeek"
Cohesion: 0.16
Nodes (17): CELLS, CHECK_FILE, EFFECTS, EVENTS, FIXTURE_NAME_RE, GUARD_BODY_MAX, GUARD_FILE, GUARD_ID_MAX (+9 more)

### Community 98 - "adapters.md"
Cohesion: 0.10
Nodes (20): declVersion(), pruneSignals(), 1. Author and lint, 2. Dispatcher entry, 3. Target and decide, 4. Reply, 5. Record signals, 6. Read: list, show, absence (+12 more)

### Community 99 - "cfg"
Cohesion: 0.19
Nodes (19): roleSaveFiles(), drive(), driveRun(), goneWithin(), line(), needWork(), prepFailure(), printWhy() (+11 more)

### Community 100 - "GitHub PR Utilities"
Cohesion: 0.12
Nodes (13): envOf(), fakeGh(), MERGED, RUNNER, setup(), SHARED_BANK, SHARED_BIN, SHARED_CD (+5 more)

### Community 101 - "guard-block-fires-per-session.mjs"
Cohesion: 0.12
Nodes (20): Map Skill (commands/map/SKILL.md), ADR 0044: Code Index Layering, docs/goals.md, Repository Map (docs/map.md), Graphify Policy (docs/policies/graphify.md), Asking, Code index: how this code space is indexed and asked, Code Index Spec (+12 more)

### Community 102 - "feature/skill-use.mjs"
Cohesion: 0.12
Nodes (20): ADR 0032: Memory Bank, ADR 0034: Backlog Replaces State, ADR 0036: Ollama Embeddings, ADR 0039: Work Layer Derived States, ADR 0041: Guards Definition and Engine, Goals Document, Audit Spec, Guards Spec (+12 more)

### Community 103 - "parse"
Cohesion: 0.15
Nodes (16): BAND, buildSpec(), catalog(), cut(), drift(), LAYERS, REPO, role() (+8 more)

### Community 104 - "0032-memory-bank.md"
Cohesion: 0.22
Nodes (13): adapterCfg(), adapterMs(), bank(), bankEnv(), dispatched(), isServer(), W, readSessionHandle() (+5 more)

### Community 105 - "Quality"
Cohesion: 0.17
Nodes (11): F, CUR_STEPS, fmtElapsed(), shapeLiveCurate(), drawLastRuns(), drawRunFunnel(), liveCurateState, onDataReady() (+3 more)

### Community 106 - "Config Loading"
Cohesion: 0.18
Nodes (18): applies(), decodeArg(), decodeArgs(), extractUserText(), idOf(), lastCreatedAt(), logsTranscript(), logsTranscriptFull() (+10 more)

### Community 107 - "checkParity"
Cohesion: 0.20
Nodes (14): applies(), claudeRecords(), cmdText(), idOf(), isNoiseContent(), isNoiseText(), jsonl(), load2() (+6 more)

### Community 108 - "report.mjs"
Cohesion: 0.21
Nodes (16): CLIS, adapterStatus(), cliFromTranscript(), collectLedger(), collectSignals(), collectStubs(), CORE_EVENTS, EXPECTED_TRACES (+8 more)

### Community 109 - "Adapter Command Parity"
Cohesion: 0.22
Nodes (16): countKeywords(), expandHome(), extractKeywords(), gitLogHits(), gitRoot(), grepMs(), makeTop(), NO_REPO_PATH (+8 more)

### Community 110 - "Component Architecture Map"
Cohesion: 0.13
Nodes (13): addGuard(), AFTER, BLOCK, ev(), go(), kinds(), NOW, PROMPT (+5 more)

### Community 111 - "cmd/guard.mjs"
Cohesion: 0.17
Nodes (12): ST, windowLabel(), drawRiver(), drawSinceTimeline(), getLastVisitMs(), hhmm(), liveOverviewState, onDataReady() (+4 more)

### Community 112 - "walkFiles"
Cohesion: 0.15
Nodes (18): 0044: Code-index layering, 0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand, ADR 0032: Memory Bank layers, ADR 0039: work layer derived states, docs/spec/code-index/README.md (code-index spec), Context, Decisions, docs/map.md (orientation layer) (+10 more)

### Community 113 - "graphFrom"
Cohesion: 0.12
Nodes (17): map/backlog-and-orchestrate.md, map/bank-ui.md, Code architecture, map/conventions.md, map/data-layout.md, Annotated directory tree, map/curate.md, Data and storage layout (+9 more)

### Community 114 - "0032: One memory bank, shared by all projects and CLIs, curated manually"
Cohesion: 0.22
Nodes (17): Guard engine overview (10-guard-engine.html), Proposal 2026-11-06: guard engine v2, CLI effect parity matrix, bank check (guard lint and fixtures), Bank guard, Cell (supported moment and effect pair), check.mjs (guard check script), Guard dispatcher (bank guard run) (+9 more)

### Community 115 - "Quality"
Cohesion: 0.21
Nodes (12): run(), run(), ARG, GIT, gitGuard(), verb(), collect(), contextCheck() (+4 more)

### Community 116 - "walkFiles"
Cohesion: 0.12
Nodes (9): NOW, POST, ROWS, V1, NOW, POST, ROWS, V1 (+1 more)

### Community 117 - "0033: Curate keeps a trace of every candidate and reads mechanical session signals"
Cohesion: 0.12
Nodes (12): perPlatformSessions(), AGY_UNK, GAPS, NOW, POST, ROWS, tok, GAPS (+4 more)

### Community 118 - "0035: Stub signals carry tool error text; session log uses a fixed template"
Cohesion: 0.22
Nodes (16): assertManifestInputs(), computePluginVersion(), listFilesSorted(), marketplaceNeedsMigration(), PLUGIN_DIRS, PLUGIN_FILES, pluginSourceDir(), pluginStep() (+8 more)

### Community 119 - "0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand"
Cohesion: 0.14
Nodes (15): Adapter (host-to-bank event mapper), Close Agy Adapter Gaps Backlog, Context Injection, Bank Goals, Bank Map, Hook Standards Policy, Agent Isolation Hook Proposal, CLI Effect Parity Matrix (+7 more)

### Community 120 - "bank-memory"
Cohesion: 0.26
Nodes (14): run(), addVerb(), entryPath(), handoffMain(), HEADER, listVerb(), lockOpts(), oneLine() (+6 more)

### Community 121 - "Memory: eval"
Cohesion: 0.33
Nodes (12): run(), addSessionProject(), defaultProject(), defaultProjectTarget(), readSessionProjects(), sessionKey(), sessionProjects(), sessionProjectsDir() (+4 more)

### Community 122 - "0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand"
Cohesion: 0.14
Nodes (16): Ledger Entity Test Suite, Driver Test Suite, Inputs Test Suite, Repo Grep Test Suite, Runner Test Suite, Validate Test Suite, Drafter Agent Prompt, Extractor Agent Prompt (+8 more)

### Community 123 - "0035: Stub signals carry tool error text; session log uses a fixed template"
Cohesion: 0.17
Nodes (12): any(), bank, env, FAILED_COOLDOWN_MS, logs(), logsOn(), mkrun(), readyRun() (+4 more)

### Community 124 - "0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand"
Cohesion: 0.22
Nodes (13): grepOut(), grepRepo(), makeRepo(), makeRun(), nextRun(), realTool(), repoBank(), runGrepInProc() (+5 more)

### Community 125 - "0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand"
Cohesion: 0.14
Nodes (11): agyDir, claudeDir, NOW, NOW_ISO, opencodeDbPath, PAST, PAST_WEEK, put (+3 more)

### Community 126 - "bank-memory"
Cohesion: 0.13
Nodes (15): 0. Invoke, mode and Entry gate, 1. Decide, 2. Split, 2a. Item and worktree, 2b. Find plan and 2c. Tier, 2d. Plan (complex), 2e. Plan check and split, 2f. Resume and 2g. Fresh split (+7 more)

### Community 127 - "Memory: eval"
Cohesion: 0.20
Nodes (12): canStartRegex(), checkAddedComments(), HASH_EXTS, hasShebang(), isAllowedComment(), JS_EXTS, parseDiff(), REGEX_PREV_KEYWORDS (+4 more)

### Community 128 - "judge.test.mjs"
Cohesion: 0.24
Nodes (13): agent-skills/utility/project-standard/SKILL.md, docs/goals.md, docs/policies/design-standards.md, docs/spec/audit/README.md, Design review, Diagnosis, Eval, How the activities connect (+5 more)

### Community 129 - "fakeGroup"
Cohesion: 0.29
Nodes (12): RELOAD, run(), projectSkillsHome(), skillsHome(), excludeLinks(), linkScope(), lst(), rp() (+4 more)

### Community 130 - "color.mjs"
Cohesion: 0.20
Nodes (10): MOMENT_OF, composeReply(), DEFAULT, eventOf(), keep(), line(), NONE, plain() (+2 more)

### Community 131 - "work layer (task and session state)"
Cohesion: 0.14
Nodes (14): Project Index, ADR 0033: Curate Trace and Signals, ADR 0035: Session Error Signals, ADR 0037: Layer Membership Definitions, ADR 0040: Rule/Skill Boundary, ADR 0045: Orchestrator Picks Per-Unit Effort, Curator Spec, Orchestrate Spec (+6 more)

### Community 132 - ".exec"
Cohesion: 0.14
Nodes (14): Audit framework spec, Automation, Charter proposals: ground truth and out of scope, Cost, Owner decisions, Piece 1: the standard, Piece 2: the audit set, Piece 3: the recorders (+6 more)

### Community 133 - "report.mjs"
Cohesion: 0.30
Nodes (12): burn(), dbBurn(), decodeGeneration(), DEFAULT_DIR, genBlob(), main(), render(), tagged() (+4 more)

### Community 134 - "0038-pi-coding-agent-adapter.md"
Cohesion: 0.19
Nodes (13): agy adapter, docs/reports/2026-11-25-agy-adapter-audit-report.md, BANK_DUMP_EVENTS, BANK_FRAMEWORK, bank setup (writes luna-bank hook entry), bank uninstall (removes luna-bank hook entry), bank:work/luna-bank-framework/backlog/close-agy-adapter-gaps.md, ~/.gemini/config/hooks.json (+5 more)

### Community 135 - "Audit Measures System"
Cohesion: 0.18
Nodes (8): bank, cache, chainFx(), env, lockDir, mkready(), reset(), skipFile

### Community 136 - "audit-bank-scan.mjs"
Cohesion: 0.19
Nodes (7): ageShort(), drawBankSync(), liveBankState, onDataReady(), renderLiveBank(), setLiveBankRefresh(), byId

### Community 137 - "cmd/guard.mjs"
Cohesion: 0.28
Nodes (10): bResetsAt(), mapRouterQuotas(), parseRouterSlot(), pickAgyBucket(), readActiveRouterConnections(), readAgyQuota(), readAllQuota(), readRouterQuota() (+2 more)

### Community 138 - "search-index.test.mjs"
Cohesion: 0.17
Nodes (13): CLAUDE.md, context-check, Exit Code Conventions, git-guard, Guard Dispatcher, Hook Commands (log-stub, context-check, git-guard, log-sweep), log-stub, PostToolUse Hook Event (+5 more)

### Community 139 - "sync-commit.test.mjs"
Cohesion: 0.15
Nodes (13): Appendix: judge prompts, J10 Captured: repeat after curation, J11 Used: which items applied, J12 Valuable: answer meets the item, J1 Verified: PR body facts, J2 No bugs from the process: catchable fix, J3 Consistency: run kind, J4 No repeated mistakes: recurrence (+5 more)

### Community 140 - "0045: Orchestrator picks per-unit effort"
Cohesion: 0.18
Nodes (10): BANK_CLI, EVENTS, fail(), file, o, once(), parseArgs(), ROOT (+2 more)

### Community 141 - "0036: Ollama as an optional external tool for note embeddings"
Cohesion: 0.33
Nodes (10): botBankPaths(), BOTS, DEFAULT_BOT_MEMORY, orcaBotsDir(), renderSoul(), botsStep(), syncMemoryDir(), syncMemoryFile() (+2 more)

### Community 142 - "0040: Rule/skill boundary as retrieval reachability"
Cohesion: 0.33
Nodes (10): pad2(), pruneTestResults(), readTestResults(), shape(), testResultDir(), testResultsRoot(), timePart(), writeTestResult() (+2 more)

### Community 143 - "0041: Guards: definition, two effects, one declaration for every CLI, authored by hand"
Cohesion: 0.21
Nodes (12): boundaryFiles(), designFiles(), graphOf(), isScopeSource(), scopeFiles(), src(), toolFiles(), toolLayoutFiles() (+4 more)

### Community 144 - "schema.mjs"
Cohesion: 0.26
Nodes (11): classifyRef(), collectRefs(), extractRefs(), isScanned(), normalizeRef(), resolveRef(), root, SCAN_DIRS (+3 more)

### Community 145 - "guard-sessions.test.mjs"
Cohesion: 0.15
Nodes (11): 0032: One memory bank, shared by all projects and CLIs, curated manually, Amendment (2026-11-08): background curate, Consequences, Context, Decision, Rejected options, 0036: Ollama as an optional external tool for note embeddings, Alternatives considered (+3 more)

### Community 146 - "pstackSheetsStep"
Cohesion: 0.17
Nodes (10): 0034: Backlog of plain files in the bank replaces state.md and branch states, Consequences, Context, Decision, Rejected options, 0039: Work layer: links mean ownership, item state is derived, Consequences, Context (+2 more)

### Community 147 - "walkFiles"
Cohesion: 0.24
Nodes (12): Backlog and Orchestration (map section), ADR 0034: backlog replaces state, Agent isolation copy (.claude/worktrees/agent-<id>), Backlog item system (lanes, claims, comments, idle tiers), bin/feature/backlog-sync.mjs, bank setup (pstackSheetsStep, pstackAgyStep), docs/map.md (router), Item worktree (.worktrees/<slug>-<MMDD>) (+4 more)

### Community 148 - "Bank UI Documentation"
Cohesion: 0.20
Nodes (10): opencode Adapter (bank.js), bank.mjs CLI Entry, 0038: pi coding agent support via a user-level bank extension, Alternatives considered, Consequences, Context, Decision, pi Event Mapping (+2 more)

### Community 149 - "feature/backlog.test.mjs"
Cohesion: 0.42
Nodes (8): DEPENDENCY_SKILLS, fetchSkill(), validateSkillContent(), download(), entry(), inspectExisting(), installDependencySkills(), writeSkill()

### Community 150 - "guard-limits.mjs"
Cohesion: 0.25
Nodes (11): 0045: Orchestrator picks per-unit effort, DEFAULT: bank backlog comment recording each effort choice, Proposal 2026-11-23-orchestrator-picks-model-tier.md, bin/entity/pstack-models.mjs lint, Opencode default variant (bare provider/model), Proposal 2026-11-22-orca-dispatch-design-proposal.md (line 32 effort clause, reversed), Per-unit effort selection starting from default effort medium, poteto-mode SKILL.md ('Match the model to the job') (+3 more)

### Community 151 - "0037: Layer membership defined by intrinsic properties, priced by load cost"
Cohesion: 0.18
Nodes (11): bank-memory / Followed, bank-memory / No repeated mistakes, bank-memory / Not misled, bank-memory / Right requirement, curate / Reliable, curate / Survives, orchestrate / Consistency, orchestrate / High quality (+3 more)

### Community 152 - "cmd/agent-isolation.mjs"
Cohesion: 0.29
Nodes (10): agent-skills/audit/audit-knowledge/SKILL.md, Audit spec, docs/goals.md, docs/proposals/2026-11-16-audit-snapshot-topic-measures.md, Audit instruments, Bar, Step 1: Collect a snapshot, Step 3: Judge and record an audit (+2 more)

### Community 153 - "Cost"
Cohesion: 0.20
Nodes (9): compilerOptions, allowJs, checkJs, module, moduleResolution, noEmit, strict, target (+1 more)

### Community 154 - "Steps"
Cohesion: 0.42
Nodes (6): claim(), DISPATCH_TIMEOUT_MS(), marker(), safe(), unclaimed(), withDeadline()

### Community 155 - "SessionStart (agy event)"
Cohesion: 0.28
Nodes (4): ago(), byId, orcaPayload(), payload()

### Community 156 - "Subagent"
Cohesion: 0.31
Nodes (6): fakeGh(), ORCA_STUB, put, setPrefix(), SHARED_BANK, syncSetup()

### Community 157 - "guard-list.mjs"
Cohesion: 0.22
Nodes (9): map/hooks-and-sessions.md, PostToolUse (Claude Code hook), PreCompact (Claude Code hook), PreToolUse (Claude Code hook), SessionEnd (Claude Code hook), SessionStart (Claude Code hook), Stop (Claude Code hook), SubagentStart (Claude Code hook) (+1 more)

### Community 158 - "ADR 0032: One memory bank, shared by all projects and CLIs, curated manually"
Cohesion: 0.22
Nodes (9): bank-memory / Faster, bank-memory / Lean context, bank-memory / Worth its context, Cost, curate / Cost per kept item, curate / Valuable, orchestrate / Lean process, orchestrate / Lower cost at kept quality (+1 more)

### Community 159 - "instruments.md"
Cohesion: 0.29
Nodes (8): audit snapshot command, backlog sync command, bank context command, curate-bg command, log-sweep command, Orca launch (ORCA_AGENT_LAUNCH), SessionStart (agy event), skills-sync command

### Community 160 - "Audit Measures System"
Cohesion: 0.25
Nodes (8): context-check command, git-guard command, guard run command, PostToolUse (agy event), PreInvocation (agy event), PreToolUse (agy event), Stop (agy event), sync command

### Community 161 - "Automation"
Cohesion: 0.50
Nodes (7): classifyFinding(), isGlobalTarget(), itemKindOf(), readCurateCache(), readJsonLines(), readRunArtifacts(), parseJsonLines()

### Community 162 - "Bank UI Documentation"
Cohesion: 0.39
Nodes (8): checkBoundary(), checkTools(), checkToolsLayout(), checkToolsLeaf(), graphFrom(), importSpecs(), isAllowedToolImport(), resolveSpec()

### Community 163 - "0033: Curate keeps a trace of every candidate and reads mechanical session signals"
Cohesion: 0.25
Nodes (8): ADR 0032: One memory bank, shared by all projects and CLIs, curated manually, ADR 0033: Curate keeps a trace of every candidate and reads mechanical session signals, ADR 0034: Backlog of plain files in the bank replaces state.md and branch states, ADR 0035: Stub signals carry tool error text; session log uses a fixed template, ADR 0037: Layer membership defined by intrinsic properties, priced by load cost, ADR 0039: Work layer: links mean ownership, item state is derived, ADR 0040: Rule/skill boundary as retrieval reachability, ADR 0041: Guards: definition, two effects, one declaration for every CLI, authored by hand

### Community 164 - "0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs"
Cohesion: 0.25
Nodes (8): docs/overview/11-backlog-orchestrate.html, Orca dispatch design proposal (2026-11-22), Orchestrator picks model tier proposal (2026-11-23), Specs as behaviour contracts proposal (2026-11-23), ADR 0042 orchestrate one-item loop, docs/goals.md, auto-mode-override guard, Orchestrate spec (README)

### Community 165 - "color.mjs"
Cohesion: 0.43
Nodes (6): CODE_DIRS, codeChangedSince(), git(), gitRepoState(), isGraphFresh(), stampGraph()

### Community 166 - "Bank Storage Layout"
Cohesion: 0.29
Nodes (3): canQuoteDesc(), FM_RE, isQuotedDescLine()

### Community 167 - "One Item Per Run"
Cohesion: 0.29
Nodes (3): canQuoteDesc(), FM_RE, isQuotedDescLine()

### Community 168 - "0040: Rule/skill boundary as retrieval reachability"
Cohesion: 0.29
Nodes (3): canQuoteDesc(), FM_RE, isQuotedDescLine()

### Community 169 - ".attachShadow"
Cohesion: 0.29
Nodes (7): checkD10(), checkL1(), cmdName(), gitMergeState(), gitWorktreeAddPath(), isRepoCodePath(), recordWrittenFromBash()

### Community 170 - "Component Map"
Cohesion: 0.29
Nodes (7): adapterCallsCommand(), adapterCommands(), checkParity(), escRe(), hookCommands(), parseParityTable(), registeredCommands()

### Community 171 - "Audit Working Directory (A/ and /tmp/)"
Cohesion: 0.33
Nodes (7): checkCmdThin(), checkFeatureAcyclic(), checkImports(), featureDomainOf(), findCycle(), importViolations(), isCmdInfra()

### Community 172 - "ADR 0036: Ollama as an optional external tool for note embeddings"
Cohesion: 0.33
Nodes (7): Audit Measures System, Curate Rows (curate-end, curate-run v3), Judge Instruments (J1-J12), Platform Classification, Orchestrate vs Pstack Rater Brief, Session Cost Rows, Shared Populations (PRs, Transcripts, Logs, Stubs)

### Community 173 - "mermaid-theme.js"
Cohesion: 0.29
Nodes (7): bank setup Process, Bank Storage Layout, skills-sync, Data and Storage Layout, docs/spec/memory/README.md, protocol/knowledge.md, protocol/protocol.md

### Community 174 - ".attachShadow"
Cohesion: 0.29
Nodes (7): Automation, bank-memory / Knowledge measures (snapshot history), curate / Captured, curate / Good drafts, orchestrate / Autonomy, orchestrate / Flexibility, orchestrate / High confidence

### Community 176 - "Audit Working Directory (A/ and /tmp/)"
Cohesion: 0.73
Nodes (4): inline(), linkPaths(), PATH_RE, render()

### Community 177 - "ADR 0036: Ollama as an optional external tool for note embeddings"
Cohesion: 0.33
Nodes (6): Brief Design (Verbatim Decisions + Line Ranges), One Item Per Run, Verify After Every Call, Worktree Isolation, Proposal: Orchestrate Briefs, Proposal: Orchestrate One Item

### Community 178 - "mermaid-theme.js"
Cohesion: 0.33
Nodes (5): 0040: Rule/skill boundary as retrieval reachability, Consequences, Context, Decision, Rejected options

### Community 179 - "mermaid-theme.js"
Cohesion: 0.33
Nodes (5): 0041: Guards: definition, two effects, one declaration for every CLI, authored by hand, Consequences, Context, Decisions, Superseded

### Community 181 - "Audit Working Directory (A/ and /tmp/)"
Cohesion: 0.40
Nodes (3): DOUBLE_QUOTE_ESCAPES, extractHeredocs(), splitCommandSegments()

### Community 182 - "ADR 0036: Ollama as an optional external tool for note embeddings"
Cohesion: 0.40
Nodes (5): checkHot(), checkRoot(), isDesignSource(), layerOf(), walkHot()

### Community 183 - "mermaid-theme.js"
Cohesion: 0.40
Nodes (5): Dashboard Cards (Bank Check + Session Context), Guards View, Kanban Board, Trash System, Bank UI Documentation

### Community 184 - "mermaid-theme.js"
Cohesion: 0.40
Nodes (5): 0033: Curate keeps a trace of every candidate and reads mechanical session signals, Consequences, Context, Decision, Rejected options

### Community 185 - ".attachShadow"
Cohesion: 0.40
Nodes (5): Audit instruments, bank-memory / Every platform, bank-memory / Used, Precondition, Summary

### Community 186 - "Component Map"
Cohesion: 0.40
Nodes (5): History rows, Judge instrument, Prior audit, Shared conventions, Shared populations

### Community 187 - "0033: Curate keeps a trace of every candidate and reads mechanical session signals"
Cohesion: 0.50
Nodes (4): Layer Architecture (cmd → feature → entity → infra → source), Code Architecture Documentation, docs/policies/coding-standards.md, Code Architecture Proposal (2026-10-31)

### Community 188 - "post-commit"
Cohesion: 0.50
Nodes (4): 0042: Orchestrate: one item per run, tiered planning, auto as a mode, Context, Decisions, Superseded

### Community 189 - ".attachShadow"
Cohesion: 0.50
Nodes (4): 0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs, Context, Decisions, Superseded

### Community 190 - "Component Map"
Cohesion: 0.67
Nodes (3): checkSwallow(), SWALLOW_SKIP_FILE(), swallowWindows()

### Community 191 - "Shared conventions"
Cohesion: 0.67
Nodes (3): graphify rules, docs/spec/code-index/README.md, graphify-out/graph.json

### Community 192 - "post-commit"
Cohesion: 0.67
Nodes (3): Bank guard no-nested-subagent, Bank guard tool-cap-block, Subagent

## Ambiguous Edges - Review These
- `post-checkout Hook (hooks/git/post-checkout)` → `ADR 0044: Code Index Layering`  [AMBIGUOUS]
  docs/spec/code-index/README.md · relation: references
- `Orca dispatch design proposal (2026-11-22)` → `pstack/models.md`  [AMBIGUOUS]
  docs/spec/orchestrate/README.md · relation: conceptually_related_to

## Knowledge Gaps
- **238 isolated node(s):** `ADR-0034`, `../../bin/y.mjs`, `../../bin/bank.mjs`, `../../tools/a/a.mjs`, `../registry.mjs` (+233 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1486 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **11 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `cfg()` connect `driver.mjs` to `feature/setup.mjs`, `fakeGroup`, `session-audit.mjs`, `session-audit.mjs`, `audit-history.mjs`, `serve.mjs`, `run.mjs`, `cmd/guard.mjs`, `Findings Data Schema`, `0036: Ollama as an optional external tool for note embeddings`, `0040: Rule/skill boundary as retrieval reachability`, `serve.mjs`, `feature/backlog.test.mjs`, `prep.mjs`, `tmp`, `feature/backlog.mjs`, `Steps`, `curate/bg.mjs`, `serve.mjs`, `judge-populations.mjs`, `driver.mjs`, `map.test.mjs`, `feature/log-sweep.mjs`, `sections.mjs`, `measure-kit.mjs`, `cfg`, `Cost`, `feature/sync.mjs`, `latestPer`, `Memory: adapters`, `Repo Grep Overview`, `Bank Guard Checks`, `feature/log-sweep.mjs`, `testkit.mjs`, `parse`, `audit-history.mjs`, `runAskGemini`, `cache.mjs`, `protocol.md`, `repo-grep.mjs`, `Code index: how this code space is indexed and asked`, `Dispatch Timeout Guards`, `adapters.md`, `cfg`, `Config Loading`, `checkParity`, `Adapter Command Parity`, `graphFrom`, `Quality`, `0035: Stub signals carry tool error text; session log uses a fixed template`, `bank-memory`, `Memory: eval`?**
  _High betweenness centrality (0.036) - this node is a cross-community bridge._
- **What connects `ADR-0034`, `../../bin/y.mjs`, `../../bin/bank.mjs` to the rest of the system?**
  _238 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `feature/setup.mjs` be split into smaller, more focused modules?**
  _Cohesion score 0.03923853923853924 - nodes in this community are weakly interconnected._
- **Why does `tmp()` connect `g` to `feature/setup.mjs`, `session-analysis.mjs`, `session-audit.mjs`, `session-audit.mjs`, `feature/search.mjs`, `Audit Measures System`, `run.mjs`, `feature/search.mjs`, `commit.mjs`, `feature/check.mjs`, `log-list.mjs`, `ref_node_url`, `Steps`, `Subagent`, `serve.mjs`, `role-map.mjs`, `driver.mjs`, `map.test.mjs`, `measure-kit.mjs`, `setup-helpers.mjs`, `curate/bg.mjs`, `feature/sync.mjs`, `fs.mjs`, `Repo Grep Overview`, `Guard Dispatch`, `feature/log-sweep.mjs`, `testkit.mjs`, `audit-history.mjs`, `gate.test.mjs`, `test-select.mjs`, `Curate Pipeline Design`, `GitHub PR Utilities`, `checkParity`, `Component Architecture Map`, `0035: Stub signals carry tool error text; session log uses a fixed template`, `0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand`, `0044: Code-index layering — five layers, graphify as the relationship engine, semantic by hand`?**
  _High betweenness centrality (0.034) - this node is a cross-community bridge._
- **Should `session-analysis.mjs` be split into smaller, more focused modules?**
  _Cohesion score 0.041666666666666664 - nodes in this community are weakly interconnected._

### Low-confidence Hints
_AMBIGUOUS edges — the extractor was unsure. Verify before acting on these._

- **What is the exact relationship between `post-checkout Hook (hooks/git/post-checkout)` and `ADR 0044: Code Index Layering`?**
  _Edge tagged AMBIGUOUS (relation: references) - confidence is low._
- **What is the exact relationship between `Orca dispatch design proposal (2026-11-22)` and `pstack/models.md`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._