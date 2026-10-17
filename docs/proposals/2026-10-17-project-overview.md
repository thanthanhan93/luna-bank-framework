# Proposal: project overview notes for cross-project lookup

- **Status:** accepted 2026-10-17; spec edited; bank edits pending `/curate`
- **Date:** 2026-10-17
- **Source:** design discussion with the user, 2026-10-17 (5 items, 4 evaluation subagents)

## Problem
20-30 projects share the bank; some repos keep no docs. A session in project Y that hears about project X cannot learn what X does: INDEX loads only `global/` + the current project (ADR 0032:15), `rg` matches body text only (`rg -i "flux op"` misses `flux-operator`), and project names are spread over `rules/`, `work/`, `knowledge/`. The original request (move framework `docs/` into the bank) was one instance of this.

## Decisions
1. **Overview per project (tier 1).** `knowledge/<project>/overview.md`: frontmatter `source`, `created`, `summary` (what the project does, ≤80 chars); body: aliases, repo path, where docs live (repo `docs/`, `knowledge/<project>/`, or URL), entry points. A living note: edited in place; invalidated only when the project is gone or renamed.
2. **Lookup by rule, no INDEX lines.** New `bank-protocol.md` line:
   > User names another project: `ls knowledge/ work/`, pick the closest name, read `knowledge/<p>/overview.md`; none: say so and ask. Task touches a system not in this repo: `rg -m1 '^summary:' knowledge/*/overview.md`.
3. **Framework docs stay in the repo.** `knowledge/global/memory-bank-how-it-works.md` becomes `knowledge/luna-bank-framework/overview.md`; nothing left in `global/`.
4. **Sessions write missing overviews.** New `bank-protocol.md` line:
   > No `knowledge/<project>/overview.md`: write one from the repo (README, layout); `source: <repo>/README.md:1`.
   `/curate` commits it like any note. Backfill now: luna-bank-framework only.
5. **Repos without docs: overview only.** No spec/ADR mirrors, no architecture section. Simplest version, used to learn its limits.

## Rejected
- Moving framework `docs/` into the bank: breaks code/data split (ADR 0032:13), spec/code no longer atomic (:18), clones lose docs, specs need in-place edits (:16).
- One card per project in `global/`: 20-30 INDEX lines in every session.
- Hand-maintained catalog `global/projects.md`: drifts from overview summaries; parallel sessions race on one file.
- Curator writes overviews: runs in the framework repo, cannot see the other repo; projects without logs give it nothing to read.
- Full docs as `spec-*`/`adr-*` notes per project: drift, against invalidate-never-delete, risks the 120-line INDEX collapse (`bin/bank.mjs:138`).
- Overview "Talks to" section (cross-project contracts) and `status: not local`: parked for the trial.

## Upgrade triggers (record, do not build)
- Generated catalog in `bank.mjs` (~10 lines): ≥2 real misses identifying the owning project, or ~8-10 overviews, or a failing eval scenario "unnamed shared service".
- "Talks to" section or `interface-<peer>.md`: a session re-reads the same repo's code twice for the same cross-project question.
- `check` warns on missing overview: overviews still missing after real use.

## Edits after approval
- Framework (worktree `project-overview`): ADR 0032 line 17 + `docs/spec/memory/README.md` "Project docs" (:92-98): one sentence each on `overview.md`; README notes it is a living note (exception to invalidate-never-delete).
- Bank (committed by `/curate` only): the two `bank-protocol.md` lines; move the pointer note to `knowledge/luna-bank-framework/overview.md`.
- Untouched: `bin/bank.mjs`, INDEX shape, framework `docs/` location.

## Open points for review
- `links.md` (README:98) vs overview "docs" line pointing to a URL: keep both, or overview replaces `links.md` for one-URL projects?
- Capture risk (separate topic): proposed rule "a session that answered an architecture question by reading more than N files writes one fact note before handoff". Not part of this proposal.
