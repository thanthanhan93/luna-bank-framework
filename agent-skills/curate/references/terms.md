# Curate terms

Terms of one /curate run. Bank terms (item claim, pointer, explaining fact, knowledge test, scope, project) are in `protocol/glossary.md`.

- **Run**: one curated project's pass. Id `<UTC stamp>-<project>`; files in `$MEMORY_BANK/.cache/curate/<run>/` (the run dir).
- **Unit**: one session's log paired with its stub by `session:`, or either alone.
- **Batch**: the units given to one extractor (default 3).
- **Curate claim**: one point the extractor takes from a unit, labelled `fact` or `lesson`; `keep: false` drops it (reason `not-durable`, or `unknown-project:<scope>` when the scope's folders are absent). Not an item claim.
- **Group**: claims of one kind that land on one target: a fact group -> one writer manifest entry (the note), a lesson group -> one rule draft.
- **Target**: `<scope>/<slug>`: a note under `knowledge/` (facts, written by the writer) or a rule under `rules/` (lessons, drafted by the drafter).
- **Skip**: a group the funnel writes nothing for. Writer manifest `reason`: `in-repo|dup-note|thin|pointer|unstable|procedure`; drafter `skip`: `no-evidence|not-rule|user-ordered`.
- **Decision slice**: bounded view of `curate/decisions.jsonl` for one layer, written by `bank curate inputs`; agents never read the ledger itself.
