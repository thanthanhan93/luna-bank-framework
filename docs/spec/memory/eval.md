# Memory: eval

33 questions (34 live runs: each leakage question also runs once in its own project as a positive control; 1 question is dry-only) measure whether the bank changes agent behaviour for the better. Each question is a fixture bank, a prompt and a check. Scripts check where possible; an LLM judge checks the rest.

## Run

In the framework repo:

```
node eval/run.mjs [--dry] [--model m] [--only ids] [--rules-pad N] [--jobs N] [--no-bank] [--repeat N]
```

`--jobs N`: parallel questions (default 4; dry runs use 8).
`--no-bank`: control run with a fixture repo and an empty bank, no hook or symlink; leakage positive controls are skipped.
`--repeat N`: run each question N times and report variance.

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

Run the rule-compliance and leakage questions with RULES at 50, 100 and 200 lines, padded with real irrelevant lessons. Pick the smallest budget whose pass rates hold. The result goes to `RULES_MAX` in `bin/feature/check.mjs`; the other budget constants in `bin/feature/context.mjs`.

## Reference

| Item | Value |
|---|---|
| Fixtures | one bank directory per question |
| Check | script, or LLM judge when no script can decide |
| Variance | `--repeat N`: per-question k/N, mean ± sd, flaky ids ([eval/README](../../../eval/README.md)) |
