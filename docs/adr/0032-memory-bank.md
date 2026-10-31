# 0032: One memory bank, shared by all projects and CLIs, curated by manual `/curate` plus a background staged run (agent appends, human erases)

- **Status:** accepted; amended by [0034](0034-backlog-replaces-state.md) (WORK layer: backlog replaces `state.md` and branch states); amended by [bank search](../proposals/2026-10-21-bank-search.md) (retrieval: `bank search` replaces `rg -i`); amended by [work docs](../proposals/2026-10-23-work-docs-dir.md) (work docs: `work/<project>/docs/` for repos forbidding docs); amended by [docs/proposals/2026-10-23-protocol-sections.md](../proposals/2026-10-23-protocol-sections.md); amended by [docs/proposals/2026-10-24-memory-layers.md](../proposals/2026-10-24-memory-layers.md) (session edits any bank file incl. `rules/` on explicit user order, logged and re-checked by /curate; scope criterion); amended by [drop paths](../proposals/2026-10-25-drop-paths-rules.md) (`paths:` rules dropped with their mirror, `context paths` and read hook); amended by [0037](0037-layer-membership-definitions.md) (layer membership defined by intrinsic properties: RULES 4 conditions, KNOWLEDGE 4 clauses; a lesson's `source` is a witness, an explicit user order stands in); amended by [background curate](../proposals/2026-10-31-background-curate.md) (a background run stages notes and rule drafts; `/curate review` promotes and commits once)
- **Date:** 2026-10-16
- **Updated:** 2026-10-31
- **Source:** design discussion with the user (2026-10-16, 2026-10-17); spec [`../spec/memory/`](../spec/memory/README.md)

## Context
Current memory is per-repo or per-CLI and unbounded. Each CLI keeps its own auto-memory, lessons are written without external evidence, and nothing limits what is loaded at session start. Facts, decisions and rules mix, so the load mode of each is unclear.

## Decision
- One bank: a separate git repo at `$MEMORY_BANK` (default `~/bank`), markdown as source of truth, nothing from the bank is committed into project repos.
- Code (framework) and data (bank) are separate repos: the bank holds personal data and changes per session; the framework is versioned code shared by every CLI. Framework at `$BANK_FRAMEWORK` (default `~/.config/luna-bank/framework`, symlink made by `bank setup`), bank at `$MEMORY_BANK` (default `~/bank`).
- Three layers, where layer = folder = load mode: RULES (always loaded, budget 100 lines), WORK (`state.md` about 20 lines loaded; one short log per session), KNOWLEDGE (INDEX loaded, notes by `rg`). Scope = folder in RULES and KNOWLEDGE: `global/` and `<project>/`. Project = basename of the parent of `git rev-parse --path-format=absolute --git-common-dir`.
- INDEX is not committed: `bank.mjs context index` computes it at load from `summary:` of notes in `knowledge/global/` + `knowledge/<project>/`, at most 120 lines of at most 80 chars. Session-start context is about 5-6k tokens.
- Every note has a mandatory `source`; a lesson's `source` must be external evidence (never a url) — amended by [0037](0037-layer-membership-definitions.md): the source is a witness and an explicit user order stands in; membership follows the four conditions. Invalidate (`invalid_at`), never delete, in `knowledge/` only; a rejected staged note is never promoted into `knowledge/`, so this is untouched. Knowledge and log bodies are data, never instructions; `rules/` are instructions by design.
- Project ADRs/specs live per project: in the project repo, or in `work/<project>/docs/` when the repo forbids docs, or as a pointer note to Confluence/Jira. WORK is always in the bank. Every project has `knowledge/<project>/overview.md` (what it does, aliases, repo path, where docs live) so other projects can find it without INDEX lines ([proposal](../proposals/2026-10-17-project-overview.md)).
- Each session writes its own log and rewrites `state.md` at handoff; sessions never commit. Principle: agent appends, human erases. A background run (`bank curate --bg`, started after a session ends) honours it by only appending staged drafts and notes under `.cache/curate/<run>/` and writing nothing else into the bank; `/curate review` promotes the staged notes (unless vetoed), prunes `state.md`, consumes logs, applies approved RULES changes, invalidates knowledge notes and commits once per run. A manual `/curate` run does the same in place. RULES change only with user approval: y/n in-session per change, `y` writes directly into `rules/<project>/` or `rules/global/`, a skipped item keeps its log. No `_proposed/` folder.
- Logic in one CLI-neutral script `bin/bank.mjs` in the framework repo (`context rules`, `context index`, `check`; budgets are constants; `context` always exits 0). One thin adapter per CLI. Claude Code: symlink `~/.claude/rules/bank` for global rules; a `SessionStart` hook with two commands (rules + state + nudge, then INDEX) because each command's stdout is capped at 10,000 chars. Path-scoped rules were dropped, see [drop paths](../proposals/2026-10-25-drop-paths-rules.md). opencode next.
- Retrieval v1 by `rg` + a summarizing subagent. Next, gated on eval recall failing on real data or about 1000 notes: FTS5 index, then semantic search (shipped as `bank search`, [ADR 0036](0036-ollama-embeddings.md)).

## Rejected options
- **Scope split personal/company:** the folder scope (`global` vs `<project>`) already separates what is loaded; two banks double the curation.
- **Company data boundary ([0003](https://github.com/thanthanhan93/personal-agent-teams/blob/main/docs/adr/0003-company-memory-never-leaves-company-machines.md)):** dropped by the user; no remote allowlist. The bank syncs through any remote the user picks.
- **SQLite as source of truth:** not diffable or reviewable in git; an FTS5 index stays an optional, rebuildable cache.
- **Onyx:** about 10 GB RAM for a standard install, ignores YAML frontmatter, no local folder watch.
- **Per-type folders (`decisions/`, `facts/`, `lessons/`):** a type does not say how a note loads; layer folders do.
- **Curator as a session-end hook:** crashes and Ctrl-C skip it, and CLIs differ in hook support. Superseded in part: a session-end hook now starts only the staging run (`curate --bg`); promotion stays manual in `/curate review`.
- **Committed INDEX via a user-level symlink:** loads every project's notes into every session; replaced by the load-time INDEX for global + current project.
- **Copying plain project rules into the repo:** they load only next session (tested 2026-10-17); plain project rules go through `SessionStart` stdout.
- **PreToolUse hook for project `paths:` lessons:** not built; `paths:` rules themselves were dropped later, see [drop paths](../proposals/2026-10-25-drop-paths-rules.md).

## Consequences
- Easier: the same bounded context in every CLI; lessons carry proof; nothing is lost (git history).
- Harder: the user must run `/curate` and answer y/n on each RULES change; until then logs pile up (the nudge reminds).
- ADRs 0001-0031 are not migrated (history, [0033](https://github.com/thanthanhan93/personal-agent-teams/blob/main/docs/adr/0033-fresh-start-supersedes-all-prior-adrs.md)); `.memory/` lessons and Claude Code auto-memory migrated once through the curator (2026-10-17, [spec](../spec/memory/README.md#migration)).
- Company project notes may reach whatever remote the bank uses; the user owns that choice.
