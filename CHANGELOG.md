# Changelog
<!-- covered through: ba1e978 -->

User-visible changes to the framework, newest first. Format: [Keep a Changelog](https://keepachangelog.com); one section per merge to `main`, headed by date and a short name. Each line: `area: what the tool now does (commit)`. Update with `/changelog` (`.claude/skills/changelog/SKILL.md`). Current features: [README](README.md#features).

## 2026-10-24 · arch dead code
### Changed
- curate: `curate prep [--project p|--all] [--batch N] [--skip-session <id>]` is the units pipeline (430af64)
### Removed
- curate: legacy `curate prep` (list mode) and its `--units` flag; `curate prep --units` exits 2 (430af64)
- sync: `--dry` flag (446e7c2)
- hooks: coauthor guard (446e7c2)
- opencode: `adapters/opencode/probe.js` (446e7c2)
- upgrade: call plain `curate prep` instead of `curate prep --units`

## 2026-10-21 · bank setup
### Added
- setup: `bank setup [--dry]` does the new-machine install (bank skeleton, `~/.config/luna-bank` links, `~/.local/bin/bank`, skills, rules, plugin, opencode) (pending)
### Changed
- config: bank resolves `$MEMORY_BANK` > `~/.config/luna-bank/bank` > `~/bank`; hooks default to `~/.config/luna-bank/framework`; no shell export needed (pending)
- context: protocol prints the resolved absolute bank path (pending)
- upgrade: run `bank setup` once; old `$HOME/workspace/luna-bank-framework` hook default is gone

## 2026-10-18 · protocol in framework
### Changed
- context: prints the bank protocol (`docs/spec/memory/protocol.md`) first, always (with or without `--global`, non-git, empty bank) (pending)
- check: counts protocol lines against the 100-line rules budget (pending)
- curate: a lesson changing the bank protocol records outcome `framework:<summary>` instead of writing to `rules/` (pending)
- upgrade: delete `rules/global/bank-protocol.md` from your bank, else Claude Code loads the protocol twice (via ~/.claude/rules/bank symlink) and `check` counts it twice

## 2026-10-18 · backlog replaces state
### Added
- bank: `bank.mjs backlog list|add|claim|drop|done` verbs for item lifecycle (ADR 0034, 6a7afd5)
### Changed
- context: prints claimed backlog item in full, then remaining items as a list sorted taken first, prio, id (replaces `state.md` and branch states) (46e978c)
- spec: backlog of plain files in `work/<project>/backlog/` replaces state files; `/curate` prunes backlog; `/handoff` updates claimed item

## 2026-10-17 · handoff skill
### Added
- repo: `/handoff` skill: writes the handoff doc to bank `work/<project>/handoff/<branch>.md` and a `Handoff:` line in the branch state (a40fb20)

## 2026-10-17 · curate commit body
### Changed
- curate: commit body is the ledger, one line per candidate with its outcome (06ffc27)

## 2026-10-17 · curate skill rewrite
### Changed
- curate: ledger lists every candidate once with an outcome; no logs → stop, no commits; stubs deleted only at the clean step; push only when a remote exists (f0e325a, 91be7ad)
- curate: nudge reads as a question, not an order (f0e325a)

## 2026-10-17 · state format
### Changed
- context: "Other branch states" shows line 1 of each branch state (the item that branch took) (f003fe8)
- spec: branch state Todo holds `- [ ]` lines only (f003fe8)

## 2026-10-17 · features grouping
### Changed
- docs: README Features grouped by session lifecycle (4a09e59)

## 2026-10-17 · bank ui
### Added
- bank: `bank.mjs ui` localhost page to browse, read and delete bank files (trash + restore, refs, dark mode, keyboard); never commits (7655314, 4351d15, 13696b4, 0b191fc)

## 2026-10-17 · curate nudge
### Changed
- curate: "Run curate now?" counts only real logs; stubs shown as a separate count (4147bde)
### Fixed
- log-stub: no stub for empty sessions (no transcript, no user text, `/clear`) (4147bde)
- log-stub: a log written via Bash heredoc with `$(date)`-style paths counts as written, no duplicate stub (4147bde)
- curate: stub whose transcript is gone is dropped (`no-transcript`) (4147bde)

## 2026-10-17 · orchestrate skill
### Added
- repo: `/orchestrate` skill (manual only): coordinator loop, worktree per task, critics before decisions, verify, PR template (96530f9)

## 2026-10-17 · changelog
### Added
- docs: `CHANGELOG.md`, README Features table, `/changelog` skill (2f875f8)

## 2026-10-17 · opencode parity
### Added
- opencode: `context-guard` warns at 150k tokens from turn-end token counts (44574f9)
- agents: shared `critic` reviewer agent, linked into opencode (44574f9)
- adapters: Claude Code / opencode parity table in `adapters.md` (fbe1446)
- opencode: `probe.js` dev probe for the runtime API (ab4d4be)
- docs: README setup guide for humans, Claude Code + opencode (3be7e28)
- curate: falls back to `opencode export` when a stub has no transcript (44574f9)
### Fixed
- opencode: log-stub runs detached so it survives `opencode run` shutdown; skips subagent sessions (44574f9)

## 2026-10-17 · curate quality + plugin
### Added
- curate: candidate trace, log snapshot, cross-run patterns, clean commit (ADR 0033, 8b36347)
- log-stub: `signals:` section on SessionEnd (repeated Bash, auto-mode denials, interrupts, long waits), Claude Code only (8b36347)
- context-guard: warns at 150k main-thread tokens, UserPromptSubmit + Stop in `/goal` loops (11a78e4)
- plugin: `luna-bank` Claude Code plugin + marketplace ships the hooks; warns when the bank is missing (b22a4e2, 633b0e7)
### Changed
- curate: standalone skill in `agent-skills/curate`, read by both CLIs; plugin ships hooks only; nudge is CLI-neutral (c2a72f7)
- curate: re-runs are harmless: trace dedupe, stub skip by transcript mtime, logs <5 min old skipped (45b5293)
### Fixed
- context-guard: skips zero-usage messages, needs `session_id` (d3faf0f)

## 2026-10-17 · backlog spikes
### Added
- docs: backlog tool options (file, GitHub Issues, Jira) and spike results; code stays on `spike-backlog-*`, decision open (ea526f0)

## 2026-10-17 · rules and scope
### Added
- spec: project overview notes `knowledge/<project>/overview.md` for cross-project lookup (da9c0a3)
### Changed
- search: FTS5 index gated on eval recall failure or ~1000 notes (049e885)
- repo: one worktree per plan, never work on `main` (5661b0e)

## 2026-10-17 · bootstrap
### Added
- bank: `bank.mjs` with `context rules`, `context index`, `check`; `/curate` skill; eval harness; spec + ADR 0032, moved from `~/bank` and an-agent-teams-setup (d6d95ea)
- opencode: adapter plugin; `context rules --global/--no-mirror`, `context paths` for `paths:` lessons (ae7d0e0)
- bank: `log-stub` hook, secret lint in `check`, per-branch state files, cross-language retrieval (f72d287)
- context: asks the user to run `/curate` at ≥5 uncurated logs, never unattended (fb1e5cc)
- opencode: log-stub on compaction, turn end, `session.deleted` (45d3e35, dd57fac)
- eval: `--repeat N` for variance (k/N, mean±sd, flaky) (f98f286)
### Changed
- curate: nudge asks "at a natural pause" (201210f)
### Fixed
- eval: control run can fail (rule-2), note path counts as source (recall-2, recall-4), work-2 checks files not tool calls (bb48f82, 7f15a29)
- opencode: per-event try/catch, stub once per session (32d49ae)
