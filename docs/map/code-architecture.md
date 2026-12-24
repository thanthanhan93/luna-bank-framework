# Code Architecture

Router: [docs/map.md](../map.md)

## Layers and structure enforcement

Current: layers are folders under `bin/` (`cmd` → `feature` → `entity` → `infra`, `source/` at the edge); `bin/bank.mjs`, `bin/registry.mjs` and `bin/testkit.mjs` are the only non-test files in the `bin/` root.
`bin/map.test.mjs` derives each file's layer from its folder: `structure[imports]` (direction, no cycles), `structure[root]`, `structure[tools]` (`tools/` imports `bin/infra` only), `structure[hotpath]` (hot features reach only entity, infra, source), `structure[hotpath-registry]` (`bin/registry.mjs` imports no cmd statically), `structure[cmd-thin]` (cmd descriptors import only `bin/feature/`), `structure[boundary]` (adapters and hooks import only `bin/infra/detach.mjs` from `bin/`), `structure[detach]` (only `bin/infra/detach.mjs` sets a `detached` spawn option), `structure[owners]`.
`structure[layers]` fails on a hand-written layer-name array outside `bin/entity/layers.mjs`.
Rules for new code are in `docs/policies/coding-standards.md`.
Decisions, target tree, migration order and open questions: `docs/proposals/2026-10-31-code-architecture.md`.

## Directory detail (`bin/` and `eval/`)

- `bin/`: CLI dispatch `bin/bank.mjs`, registry `bin/registry.mjs`, command descriptors `bin/cmd/`, and the layer folders `bin/feature/`, `bin/entity/`, `bin/infra/`, `bin/source/` (module catalog: `node tools/module-catalog/module-catalog.mjs --check`), including `bin/infra/util.mjs` (leaf, like `bin/infra/roots.mjs`), `bin/feature/setup/setup.mjs`, `bin/feature/setup/uninstall.mjs`, `bin/feature/live/serve.mjs`, `bin/feature/curate/index.mjs` (dispatcher), `bin/feature/curate/{target,schema,sections,role-prompt,reports}.mjs`, `bin/feature/curate/{prep,validate,verify,apply,publish,commit,inputs}.mjs` (`publish.mjs`: no-overwrite NEW writes, EDIT replace, hash-checked `from` removal; temp and private names under the run dir), tests in `bin/feature/curate/*.test.mjs`, shared test helpers in `bin/testkit.mjs`; touch for any behavior change.
- `eval/`: unified runner `eval/run.mjs` (`--changed`, `--mode baseline|compare|fails-on`), `eval/methods/` (`probe/`, `trigger/`), `eval/suites/memory-protocol/` (`run.mjs`, `questions.mjs`, `select.mjs` pure question selection and `refsRead`, `stats.mjs` `resultStats` duration/turn/cost/token fields of the `claude -p` result), `eval/suites/search/` (`search.mjs` rg baseline vs fts/sem/hybrid on `search-queries*.jsonl`), `eval/suites/curate/` (`sandbox.sh` smoke sandbox setup, extractor/drafter role eval), `eval/suites/skills/` (`evaluate-prompt-change/`), and `eval/kit/` (shared claude, grade, pool, report, sandbox helpers); touch when changing what the bank must inject.
