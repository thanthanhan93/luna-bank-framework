# Curate terms

Terms of one /curate run. Bank terms (item link, pointer, explaining fact, knowledge test, scope, project) are in `prompts/protocol/glossary.md`.

- **Run**: one curated project's pass. Id `<UTC stamp>-<project>`; files in `$MEMORY_BANK/.cache/curate/<run>/` (the run dir).
- **Unit**: one session log, with its stub when the stub has the log's `session:`. A stub with no log is noise.
- **Batch**: the units given to one extractor, packed in time order by input size (default budget `curate.batch_budget_chars` in `config/defaults.json` (`--budget N`)); `--batch N` optionally caps units per batch. A background run (`--one-batch`) takes one batch, the oldest units that fit the budget, and leaves the rest uncurated for a later run.
- **Curate claim**: one point the extractor takes from a unit, labelled `fact` or `lesson`; an unknown scope drops it (reason `unknown-project:<scope>`, the scope's folders are absent). Not an item link.
- **Group**: claims of one kind that land on one destination: a fact group -> one writer manifest entry (the note), a lesson group -> one draft with one destination (a rule or a learned skill).
- **Target**: a note `<scope>/<slug>` under `knowledge/` (facts, written by the writer), or for lessons (drafted by the drafter) `rules/<scope>/<slug>.md` or `skills/<scope>/<name>/SKILL.md`.
- **Skip**: a group the funnel writes nothing for, fact groups and lesson groups (rule or skill) alike. Writer manifest `reason`: `in-repo|dup-note|thin|pointer|unstable|procedure|user-ordered`; drafter `skip`: `no-evidence|not-rule|user-ordered|covered`.
- **Decision slice**: bounded view of `curate/decisions.jsonl` for one layer, written by `bank curate inputs`; agents never read the ledger itself.
- **Decision ledger**: `curate/decisions.jsonl`. One line per distinct root cause of a /curate decision: a lesson the user declined, a rule or skill draft the drafter skipped, a note the writer skipped. `curate/` is a bank folder outside the five layers.
