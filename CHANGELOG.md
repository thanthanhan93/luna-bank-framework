# Changelog

What the framework supports, and when each feature landed. Detail: [spec](docs/spec/memory/README.md), [CLI parity](docs/spec/memory/adapters.md).

## Features today

| Feature | What it does | Claude Code | opencode | Since |
|---|---|---|---|---|
| `context rules` | session start: global + project rules, branch state, other branch states, curate nudge | SessionStart hook | `context` hook | 01:15 |
| `context index` | INDEX of knowledge notes (≤120 lines) from `summary:` | SessionStart hook | `context` hook | 01:15 |
| `paths:` lessons | rules scoped to files load when the file is read | mirror + native | `context paths` on `read` | 01:16 |
| `log-stub` | session ended without a log → pointer stub so content is not lost | SessionEnd, PreCompact | turn end, compaction, `session.deleted` | 01:25 / 02:06 |
| stub `signals:` | repeated Bash, auto-mode denials, interrupts, long waits → hint for curate | yes | no (no transcript) | 11:40 |
| per-branch state | `state/<branch>.md` per worktree; `state.md` on main | yes | yes | 01:25 |
| curate nudge | ≥5 uncurated logs → agent asks "Run curate now? (y/n)" | yes | yes | 01:59 |
| `/curate` skill | logs → knowledge/rules with trace, snapshot, cross-run patterns; commits + pushes bank | skill | same skill dir | 01:15, ADR 0033 11:40 |
| `context-guard` | warns at 150k tokens: write log, hand off | UserPromptSubmit + Stop | turn-end tokens | 12:06 / 14:06 |
| `check` | lint: budgets, frontmatter, lesson sources, secrets | CLI | CLI | 01:25 |
| plugin `luna-bank` | one install for hooks; bank-missing warning | marketplace | symlinked `bank.js` | 12:17 |
| critic agent | shared reviewer subagent | `~/.claude/agents` (copy) | linked | 14:06 |
| project overviews | `knowledge/<project>/overview.md` for cross-project lookup | rule | rule | 07:35 |
| eval | 23 questions, bank vs `--no-bank`, `--repeat N` variance | — | — | 01:15 / 02:06 |

## Timeline (all 2026-10-17)

### 1. Bootstrap, 01:15–02:07
- Moved `bank.mjs`, `/curate`, eval, spec, ADR 0032 out of `~/bank` and an-agent-teams-setup (d6d95ea).
- opencode adapter; `context rules --global/--no-mirror`, `context paths` (ae7d0e0).
- `log-stub`, secret lint, per-branch state, cross-language retrieval (f72d287).
- Curate nudge at 5 logs, asked "at a natural pause", never unattended (fb1e5cc, 201210f).
- opencode log-stub on compaction and session end; per-event try/catch (45d3e35, dd57fac, 32d49ae).
- Eval fixes (control can now fail) and `--repeat N` (bb48f82, f98f286).

### 2. Rules and scope, 05:51–07:35
- FTS5 search gated on eval failure or ~1000 notes (049e885).
- One worktree per plan, never work on `main` (5661b0e).
- Project overview notes (da9c0a3).

### 3. Backlog spikes, 10:36
- Compared file / GitHub Issues / Jira backlog; docs only, code on `spike-backlog-*` branches; decision open (ea526f0).

### 4. Curate quality + packaging, 11:35–12:49
- ADR 0033: candidate trace, log snapshot, cross-run patterns, stub signals, clean commit (0acb9be, 8b36347).
- `context-guard` at 150k tokens (11a78e4, d3faf0f).
- Claude Code plugin + marketplace ships the hooks (b22a4e2, 633b0e7).
- `/curate` became a standalone skill in `agent-skills/curate`, CLI-neutral (c2a72f7).
- Re-running curate is harmless: trace dedupe, stub skip by transcript mtime, skip logs <5 min old (45b5293).

### 5. opencode parity, 14:06–19:17
- opencode: `context-guard`, stub fixes, shared critic agent (44574f9).
- Parity table, runtime probe, human setup README (fbe1446, ab4d4be, 3be7e28).

## Not built yet
- FTS5 / semantic search: parked on `spike-fts5`, `spike-semantic`; trigger above.
- opencode stub `signals:` (needs `opencode session export`).
- Backlog tool choice; PR-based approval (when >1 writer).
