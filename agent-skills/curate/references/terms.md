# Curate terms

Terms of one /curate run. Bank terms (item claim, pointer, explaining fact, knowledge test, scope, project) are in `protocol/glossary.md`.

- **Run**: one curated project's pass. Id `<UTC stamp>-<project>`; files in `$MEMORY_BANK/.cache/curate/<run>/` (the run dir).
- **Unit**: one session's log paired with its stub by `session:`, or either alone.
- **Batch**: the units given to one extractor (default 3).
- **Curate claim**: one point the extractor takes from a unit, labelled `fact`, `lesson`, `todo` or `drop`. Not an item claim.
- **Group**: curate claims the dedup judged to say the same thing.
- **Target**: where a group goes, `<scope>/<slug>` (facts); `rules/<scope>/<slug>.md` (lessons); an open item id, `new` or `drop` (todos).
