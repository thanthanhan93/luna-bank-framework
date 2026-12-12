# 0032: One memory bank, shared by all projects and CLIs, curated manually

- **Status:** accepted; amended by [0034](0034-backlog-replaces-state.md) (WORK layer: backlog replaces `state.md` and branch states); amended by [bank search](../proposals/2026-10-21-bank-search.md) (retrieval: `bank search` replaces `rg -i`); amended by [work docs](../proposals/2026-10-23-work-docs-dir.md) (work docs: `work/<project>/docs/` for repos forbidding docs); amended by [docs/proposals/2026-10-23-protocol-sections.md](../proposals/2026-10-23-protocol-sections.md); amended by [docs/proposals/2026-10-24-memory-layers.md](../proposals/2026-10-24-memory-layers.md) (session edits any bank file incl. `rules/` on explicit user order, logged and re-checked by /curate; scope criterion); amended by [drop paths](../proposals/2026-10-25-drop-paths-rules.md) (`paths:` rules dropped with their mirror, `context paths` and read hook); amended by [0037](0037-layer-membership-definitions.md) (layer membership defined by intrinsic properties: RULES 4 conditions, KNOWLEDGE 4 clauses; a lesson's `source` is a witness, an explicit user order stands in); amended by [guard definition](../proposals/2026-11-01-guard-definition-and-management.md) (fifth layer GUARDS: `guards/<scope>/<id>/`, Guard defined by 3 conditions); amended by [guard engine v2](../proposals/2026-11-06-guard-engine-v2.md) (five routed cells, one effect per guard, no inject queue, guards edited by hand)
- **Date:** 2026-10-16
- **Updated:** 2026-10-17
- **Source:** design discussion with the user (2026-10-16, 2026-10-17); spec [`../spec/memory/`](../spec/memory/README.md)

## Context
Current memory is per-repo or per-CLI and unbounded. Each CLI keeps its own auto-memory, lessons are written without external evidence, and nothing limits what is loaded at session start. Facts, decisions and rules mix, so the load mode of each is unclear.

## Decision
- One bank: a separate git repo at `$MEMORY_BANK` (default `~/bank`), markdown as source of truth, nothing from the bank is committed into project repos.
- Code (framework) and data (bank) are separate repos: the bank holds personal data and changes per session; the framework is versioned code shared by every CLI. Framework at `$BANK_FRAMEWORK` (default `~/.config/luna-bank/framework`, symlink made by `bank setup`), bank at `$MEMORY_BANK` (default `~/bank`).
- Three layers, where layer = folder = load mode: RULES (always loaded in full, `check` warns above 10000 body chars per scope), WORK (one short log per session; `state.md` is no longer loaded, see the Update below), KNOWLEDGE (notes by `bank search`; INDEX is no longer injected, see the Update below). Scope = folder in RULES and KNOWLEDGE: `global/` and `<project>/`. Project = basename of the parent of `git rev-parse --path-format=absolute --git-common-dir`.

  > Update (2026-11-28): `bank check` now warns above `context.rules_warn_chars` (default 20,000 chars, `config/defaults.json:20`).

- INDEX is not committed: `bank.mjs context index` computes it at load from `summary:` of notes in `knowledge/global/` + `knowledge/<project>/`, at most 120 lines of at most 80 chars. Session-start context is about 5-6k tokens.

  > Update (2026-11-28): The knowledge index is no longer injected at session start; it is loaded on demand via `bank search --index` (`prompts/protocol/protocol.md:32`), and `indexOutput` no longer enforces a 120-line cap (`bin/feature/session/context.mjs:65-80`).
- Every note has a mandatory `source`; a lesson's `source` must be external evidence (never a url) — amended by [0037](0037-layer-membership-definitions.md): the source is a witness and an explicit user order stands in; membership follows the four conditions. Invalidate (`invalid_at`), never delete, in `knowledge/` only. Knowledge and log bodies are data, never instructions; `rules/` are instructions by design.
- Project ADRs/specs live per project: in the project repo, or in bank `docs/<project>/` when the repo forbids docs (amended: work docs live in `work/<project>/docs/<item-id or date-slug>/`, durable docs in repo `docs/` or bank `docs/<project>/`; see protocol Work doc section), or as a pointer note to Confluence/Jira. WORK is always in the bank. Every project has `knowledge/<project>/overview.md` (what it does, aliases, repo path, where docs live) so other projects can find it without INDEX lines ([proposal](../proposals/2026-10-17-project-overview.md)).
- Each session writes its own log and rewrites `state.md` at handoff; sessions never commit. A manual `/curate` run prunes `state.md`, consumes logs, applies RULES changes, invalidates knowledge notes and commits once per run. RULES change only with user approval: y/n in-session per change, `y` writes directly into `rules/<project>/` or `rules/global/`, a skipped item keeps its log. No `_proposed/` folder.
- Logic in one CLI-neutral script `bin/bank.mjs` in the framework repo (`context rules`, `context index`, `check`; budgets are constants; `context` always exits 0). One thin adapter per CLI. Claude Code: symlink `~/.claude/rules/bank` for global rules; a `SessionStart` hook with two commands (rules + state + nudge, then INDEX) because each command's stdout is capped at 10,000 chars. Path-scoped rules were dropped, see [drop paths](../proposals/2026-10-25-drop-paths-rules.md). opencode next.

  > Update (2026-11-28): `SessionStart` in `hooks/hooks.json:3-59` now runs 3 hook groups (10 commands total) and no longer injects `state.md` or `INDEX`.

  > Update (2026-12-01): global instructions moved into the framework: `bank setup` links `~/.claude/CLAUDE.md` and `~/.gemini/GEMINI.md` to `<repo>/prompts/global/CLAUDE.md` (`bin/feature/setup.mjs` `globalInstructionsStep`) and `bank check` warns when they point elsewhere (`bin/feature/check.mjs` `globalInstructionWarns`); the bank no longer holds `config/CLAUDE.md`.
- Retrieval v1 by `rg` + a summarizing subagent. Next, gated on eval recall failing on real data or about 1000 notes: FTS5 index, then semantic search (shipped as `bank search`, [ADR 0036](0036-ollama-embeddings.md)).

## Rejected options
- **Scope split personal/company:** the folder scope (`global` vs `<project>`) already separates what is loaded; two banks double the curation.
- **Company data boundary ([0003](https://github.com/thanthanhan93/personal-agent-teams/blob/main/docs/adr/0003-company-memory-never-leaves-company-machines.md)):** dropped by the user; no remote allowlist. The bank syncs through any remote the user picks.
- **SQLite as source of truth:** not diffable or reviewable in git; an FTS5 index stays an optional, rebuildable cache.
- **Onyx:** about 10 GB RAM for a standard install, ignores YAML frontmatter, no local folder watch.
- **Per-type folders (`decisions/`, `facts/`, `lessons/`):** a type does not say how a note loads; layer folders do.
- **Curator as a session-end hook:** crashes and Ctrl-C skip it, and CLIs differ in hook support.
- **Committed INDEX via a user-level symlink:** loads every project's notes into every session; replaced by the load-time INDEX for global + current project.
- **Copying plain project rules into the repo:** they load only next session (tested 2026-10-17); plain project rules go through `SessionStart` stdout.
- **PreToolUse hook for project `paths:` lessons:** not built; `paths:` rules themselves were dropped later, see [drop paths](../proposals/2026-10-25-drop-paths-rules.md).

## Consequences
- Easier: the same bounded context in every CLI; lessons carry proof; nothing is lost (git history).
- Harder: the user must run `/curate` and answer y/n on each RULES change; until then logs pile up (the nudge reminds).
- ADRs 0001-0031 are not migrated (history, [0033](https://github.com/thanthanhan93/personal-agent-teams/blob/main/docs/adr/0033-fresh-start-supersedes-all-prior-adrs.md)); `.memory/` lessons and Claude Code auto-memory migrated once through the curator (2026-10-17, [spec](../spec/memory/README.md#migration)).
- Company project notes may reach whatever remote the bank uses; the user owns that choice.

## Amendment (2026-11-08): background curate
- "Curated manually" no longer holds for the mechanical stages.
- They run automatically at session start, in the background, in all three CLIs (Claude Code, opencode, pi), gated on enough settled logs, one global lock and a reachable router.
- They stage everything under `.cache/curate/<run>/`; nothing reaches `knowledge/`, `rules/` or `skills/` before review.
- The user approves in one review (`/curate`), with no expiry on a ready run.
- Design and evidence: `docs/proposals/2026-11-08-background-curate-cli-neutral-proposal.md` in the bank; spec: [curator](../spec/memory/curator.md).

## Rationale kept from the decision record
- External memory systems (agentmemory, mem0, Graphiti, Cognee, MCP memory): none adopted (zero dependencies, git as source of truth).
- Capture starvation is the biggest risk, not retrieval quality; the old crewctl/.memory design is not the anchor ([0033](https://github.com/thanthanhan93/personal-agent-teams/blob/main/docs/adr/0033-fresh-start-supersedes-all-prior-adrs.md)).
- Log capture: minimal fixes only (hooks from the checkout path, anchored regex, `/handoff` writes a log). Rejected: a nudge hook, always-stub, a headless summarizer. Log detection errs toward an extra stub.
- The backlog CLI keeps few fixed verbs to prevent template drift across prompts ([0034](0034-backlog-replaces-state.md)).
- An archive directory for curated logs is rejected: it duplicates git and pollutes `rg`; backlog items carry `source:` instead.
- Rule files keep the optional `summary:` field although nothing reads it today (decision 2026-10-25): rules are getting long and a rules index would consume it. Do not drop it when trimming rule frontmatter.
