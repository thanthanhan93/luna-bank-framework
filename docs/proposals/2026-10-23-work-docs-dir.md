# Proposal: work/<project>/docs/ for repos that forbid docs

- **Status:** accepted 2026-10-23; amended by PR #200 (naming `<date>-<slug>-<type>`, plans always in the bank)
- **Date:** 2026-10-23
- **Superseded by:** `protocol/protocol.md` Work doc section (item and session folders; durable docs in repo `docs/` or bank `docs/<p>/`)
- **Source:** design discussion with the user, 2026-10-23

## Problem
Some project repos forbid committing documentation (for example `morpheus-jobs`).
In such a repo, an agent placed a 101-line proposal into `knowledge/morpheus-jobs/` because ADR 0032 line 17 stated project ADRs and specs may live "in `knowledge/<project>/`".
That placement breaks the memory bank model.
Draft proposals, design notes, and spikes are WORK, not durable KNOWLEDGE.
Placing full drafts in `knowledge/` bloats the 120-line INDEX budget.
Full documents drift, require in-place updates, and conflict with the invalidate-never-delete rule of `knowledge/`.
Proposal `docs/proposals/2026-10-17-project-overview.md:25` already rejected full docs as notes in `knowledge/`.

## Options

### 1A: Keep docs in knowledge/<project>/
Allow project proposals and specs to live as notes in `knowledge/<project>/`.
Rejected.
Full docs bloat the 120-line INDEX.
They drift as implementation changes.
They require rewriting rather than invalidation, violating the invalidate-never-delete invariant.

### 1B: work/<project>/docs/<YYYY-MM-DD>-<slug>.md (chosen)
Store project work documents in `work/<project>/docs/<YYYY-MM-DD>-<slug>.md`.
Free-form markdown, not included in INDEX, not searched as knowledge by default.
Working drafts live in the WORK layer where they belong.
When decisions settle or durable facts emerge, a short note is written to `knowledge/<project>/` with `source:` pointing to the work doc path.

### 1C: Confluence pointer note
Require an external wiki or issue tracker (Confluence, Jira) for all docs, with only pointer notes in `knowledge/<project>/links.md`.
Rejected.
Requires external service access, permissions, and browser workflows for local spikes and draft iterations.
Adds friction for CLI-driven agent workflows.

## Decision
1. **Repo allows docs:** documentation stays in the project repository (`docs/`).
2. **Repo forbids docs:** proposals, design notes, and analyses go to `work/<project>/docs/<YYYY-MM-DD>-<slug>.md` (amended: `<date>-<slug>-<type>.md`, see glossary Work doc).
   Files are free-form markdown, not listed in INDEX, and not searched as knowledge.
3. **Settled facts:** only a settled decision or durable fact becomes a short note in `knowledge/<project>/`.
   Its frontmatter `source:` points to the work doc path (or commit).
4. **ADR 0032 and spec updates:** amend ADR 0032 and update `docs/spec/memory/README.md` and `docs/map.md` to reflect the new directory.
   Add a concise rule to `docs/spec/memory/protocol.md`.
