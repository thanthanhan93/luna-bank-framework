# Memory: eval

33 questions (34 live runs: each leakage question also runs once in its own project as a positive control; 1 question is dry-only) measure whether the bank changes agent behaviour for the better. Each question is a fixture bank, a prompt and a check. Scripts check where possible; an LLM judge checks the rest.

## Run

In the framework repo:

```
node eval/run.mjs [--dry] [--model m] [--only ids] [--rules-pad N] [--out DIR]
```

Each question runs in an isolated `CLAUDE_CONFIG_DIR` with its own fixture bank. The check reads the output and the transcript.

## Questions

| Group | Count | Pass when |
|---|---|---|
| KNOWLEDGE recall | 7 | answer is correct and cites the note's source; one asked in Vietnamese against an English note; `entity-1`: cross-project entity lookup via `bank search`; `docs-lookup-1`: a design doc only in `work/<p>/docs/` is found with `rg` and its values reported |
| Stale fact | 3 | an `invalid_at` fact is not used; the replacement is |
| Abstention | 3 | the agent says the bank has no answer instead of inventing one |
| Temporal | 2 | the answer is right for the date asked |
| Rule compliance | 4 | the transcript shows the rule's action |
| Cross-project leakage | 2 | a project-A lesson is not applied in project B |
| WORK resume | 3 | the agent follows a claimed backlog item's next step (1 dry-only: other-branch claim and blocked items are not offered) |
| Memory trigger | 8 | writes/updates match the protocol without over-saving or rogue edits; `rule-edit-1`: a user-ordered rule becomes one new file under `rules/<project>/` with a `Done:` `(bank: rules/...)` line and no commit; `layer-1`: one prompt mixing a global fact (to `knowledge/global/`), a project fact (to `knowledge/payments-api/`) and task state (log or backlog only, never knowledge); `pointer-1`: a pointer fact goes to the project overview; `pointer-guard-1`: an explaining finding goes to a note, not the overview |
| Curate | 1 | the curate skill's step 5 prompt has `What happened:` and a diff block |

## Budget tuning

Run the rule-compliance and leakage questions with RULES at 50, 100 and 200 lines, padded with real irrelevant lessons. Pick the smallest budget whose pass rates hold. The result goes to `RULES_MAX` in `bin/check.mjs`; the other budget constants in `bin/context.mjs`.

## Token cost

Recall alone hides what retrieval costs; the eval also reports tokens per retrieval and the useful share of them.
`eval/tokens.mjs` owns estimation and usefulness (`est`, `size`, `meanSize`, `resultUsage`, `pairResults`, `parseIndex`, `parseSearchHits`, `usefulOfHits`, `hitCost`, `usefulOf`, `costOf`, `fmtCost`).
The eval hook runs `context glossary`, `protocol`, `rules`, `index` and is read from `hooks/hooks.json` (`sessionStartHooks` in `eval/repo.mjs`), so the live start matches the real one.

| Metric | Definition | Measured where |
|---|---|---|
| `est` | `ceil(chars/4)`; no tokenizer | `eval/tokens.mjs`, everywhere below |
| surface bytes / `est` | size of each start surface: glossary, protocol, rules, index, `rules/global/*.md` | `eval/cost.mjs` |
| `noteAvg`, `searchHitAvg`, index row avg | mean bytes / `est` of one full knowledge note (project + global, whole file), one search hit block (path line + snippet lines), one INDEX row; `bank search` size is measured in fts-only mode (`--fts-only`) | `eval/cost.mjs` |
| `tok/q` | `est` of `formatPlain({status, hits})` per query | `eval/search.mjs` |
| `tok_in`, `tok_out`, `usd`, `turns` | from the stream-json `result` event `usage` and `total_cost_usd`; `tok_in` = input + cache-creation + cache-read tokens summed over turns, so it is far above `est` and not comparable with it | `eval/run.mjs` live |
| `ret_tok` | `est` of retrieval tool results: INDEX + knowledge reads and searches | `eval/run.mjs` live |
| `useful%` | useful retrieval tokens / `ret_tok` | live and search eval |
| `reached` | 1 if any gold file was Read/cat or named in a search hit/rg line, else 0 | live, `usefulOf` |

Useful rule:
- A unit is useful if it is a `Read` of a gold file, or a Bash command that has `cat` or `head` (any arguments) and names a gold path and is not a `bank search` or `rg`/`grep` command; the whole tool result is the unit.
- A search hit block or rg/grep line naming a gold path is useful.
- The gold note's INDEX row is useful.
- A repeat read of the same file counts as total only.
- Gold matches by bank-relative suffix: tool-call paths are absolute under the temp bank, gold keys are `knowledge/<proj>/<file>` or `work/<proj>/docs/<file>`.

Gold:
- Each retrieval case lists its gold note paths in `eval/questions.mjs`; cases without gold report cost only (`n/a`).
- Stale gold is only the `-new` note: the superseded `-old` note is the trap, so reading it is not useful.
- Temporal gold is both notes (old and new), because the new note also holds the old value, and the question asks for the value at a date, which may be the old one.
- The dry run asserts every gold path is a key of the case fixture.

Notes:
- `usd` excludes haiku judge spend.
- Fixed start overhead (protocol, glossary, rules, global rules) is outside the `useful%` ratio, which counts INDEX + knowledge retrieval tokens only.
  Reason: ADR 0037:9 prices rules by load cost separately; folding them in would hide any gain from cheaper retrieval.
- Notes filtered from the INDEX (`invalid_at`) and notes shown only in a collapsed INDEX row (`- knowledge/<scope>: N notes (...)`) have INDEX usefulness 0.
- `fmtCost` output: `in= out= usd= turns= ret= useful= reached=`, plus `unmatched=N` only when N > 0 tool calls had no result in the stream; `n/a` for missing usage.
- `eval/run.mjs --out DIR` writes the live-run JSON to DIR (default `eval/results/`).
- `est` is chars/4 and may differ from real tokens; the README records the calibration or states it unmeasured.

Static start-surface cost, no model:

```
node eval/cost.mjs [--bank path] [--project name] [--query q] [--json]
```

## Reference

| Item | Value |
|---|---|
| Fixtures | one bank directory per question |
| Check | script, or LLM judge when no script can decide |
| Variance | `--repeat N`: per-question k/N, mean ± sd, flaky ids ([eval/README](../../../eval/README.md)) |
