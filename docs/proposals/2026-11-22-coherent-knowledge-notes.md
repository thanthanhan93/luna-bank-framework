# Coherent Subject Knowledge Notes

Status: Proposed (implementation in this PR; migration option for owner choice)
Date: 2026-11-22

## Purpose and Units

Knowledge gives working agents what they need to work on a subject.

Two units:
1. **Fact:** one statement with its own re-checkable `source:`. The four knowledge-test conditions (external and stable, re-checkable, declarative, not cheaply recoverable) apply per fact.
2. **Note:** `knowledge/<scope>/<slug>.md` holding all facts about one subject (a flow, entity, or system).

**Test:** an agent that reads only the note can describe the subject end to end.

## Baseline and Limitations

Baseline run (read-only, `agy` `gemini-4-neon-high`) on two individual notes in `~/bank/knowledge/cds-morpheus/`:
- `cds-ci-sa-topology.md`: identified auth and post-merge deploy, but could not identify the BigQuery execution project, runtime service accounts, or infra wiring (those facts are split across `bq-job-execution-project.md` and `data-platforms-infra-repo-map.md`).
- `adhoc-dag-run-dbt-vars.md`: identified the manual run override, but did not identify the task graph, execution, or verification.

Follow-up descriptive run (read-only, `agy` `gemini-4-argon-medium`) on the concatenation in order of `cds-ci-sa-topology.md`, `bq-job-execution-project.md`, and `data-platforms-infra-repo-map.md`, with a prompt asking for the end-to-end CI SA flow, job projects and runtime identities, and unknowns:
- Named dev/prod execution projects, IAM separation, and morpheus/migration identities.
- Still identified missing build/deploy identity and QA identity.

**Limitations:**
- This is a one-run descriptive comparison, not a controlled benchmark or proof of a complete flow: both the model (`gemini-4-neon-high` vs `gemini-4-argon-medium`) and the prompt changed between runs, and concatenating three separate files is not a curated merged note.
- True curated-note acceptance remains unverified on real bank data (existing bank notes were not altered or merged).

## Design and Reversible Defaults

### 1. Per-fact `source:` and `invalid_at:`
- Subject notes require `created:` and `summary:` in frontmatter; `source:` in frontmatter is optional when at least one `- <fact> (source: ...)` line appears in the body.
- `overview.md` and legacy notes keep `source:` in frontmatter so all existing notes remain valid without edits.
- Per-fact invalidation uses `(invalid_at: YYYY-MM-DD)` or `; invalid_at: YYYY-MM-DD` on the fact line: `bank search` strips invalidated fact lines before FTS/vector indexing and snippets, and `bank check` skips them in `staleRefs`. Whole-note `invalid_at:` in frontmatter continues to exclude the entire note from `INDEX`, `bank search`, and `staleRefs`.

### 2. Size Signal
Measured `~/bank/knowledge/` with `node tools/note-size-measure.mjs` (459 `.md` files: 171 invalidated, 288 live — 18 `overview.md`, 270 regular notes):
- Regular live notes chars: min 203, p50 518, p90 2,126, p95 3,802, max 22,293.
- Regular live notes lines: min 6, p50 8, p90 21, p95 40, max 159.
- Top notes (>8,000 chars): 6 of 270 (~2.2%).

**Default:** `knowledge.note_warn_chars = 8000` (env `BANK_NOTE_WARN_CHARS` in `config/defaults.json`). `bank check` emits a `warn:` line for live non-overview notes exceeding this limit; it never fails the check. Oversized notes should split into sub-subjects, never into loose single-fact notes. Reversible by changing `config/defaults.json` or setting `BANK_NOTE_WARN_CHARS`.

### 3. Cross-project Subject Placement
**Default:** place a cross-project flow in its primary caller/owner project (e.g., `cds-morpheus` for the CDS CI -> Airflow -> BQ flow) and link to it from other participating projects' `overview.md` `## Related`. Place platform-wide subjects with no single caller in `global` (or their infra project). This avoids duplicating facts across project folders and keeps `global` `INDEX` focused. Reversible by moving the note and updating `overview.md` links.

## Migration Options for Existing Notes

1. **Option 1 (Recommended default): Gradual on-touch migration.** Preserve all existing notes as-is (frontmatter `source:` stays valid). Whenever a session or `curate-writer` updates a subject or touches related notes, merge split facts into one subject note with per-fact `(source: ...)` and invalidate absorbed split notes (`invalid_at:`).
2. **Option 2: Scoped consolidation pass.** Run a project-by-project consolidation pass (starting with `cds-morpheus` and `global`) to merge split notes into coherent subject notes in reviewable batches.
3. **Option 3: Full automated rewrite (not recommended).** Batch-rewriting all live notes without per-subject review risks mis-scoping cross-project subjects and losing nuance.
