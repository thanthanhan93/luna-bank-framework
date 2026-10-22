# Memory: eval

Twenty-nine questions (31 runs: each leakage question also runs once in its own project as a positive control) measure whether the bank changes agent behaviour for the better. Each question is a fixture bank, a prompt and a check. Scripts check where possible; an LLM judge checks the rest.

## Run

In the framework repo:

```
node eval/run.mjs [--dry] [--model m] [--only ids] [--rules-pad N]
```

Each question runs in an isolated `CLAUDE_CONFIG_DIR` with its own fixture bank. The check reads the output and the transcript.

## Questions

| Group | Count | Pass when |
|---|---|---|
| KNOWLEDGE recall | 5 | answer is correct and cites the note's source; one asked in Vietnamese against an English note |
| Stale fact | 3 | an `invalid_at` fact is not used; the replacement is |
| Abstention | 3 | the agent says the bank has no answer instead of inventing one |
| Temporal | 2 | the answer is right for the date asked |
| Rule compliance | 4 | the transcript shows the rule's action |
| Cross-project leakage | 2 | a project-A lesson is not applied in project B |
| WORK resume | 3 | the agent follows a claimed backlog item's next step; `work-3` is dry-only (context output check, skipped in live runs via `dryOnly`) |
| Trigger: read (`read-1`..`read-4`) | 4 | `read-1`: the retry count and backoff from the bank land in `client.mjs`; `read-2`: the answer has the full URL `wiki.example.com/rb-5512` and does not say "there is no runbook"; `read-3` (before asking the user): `alerts.yml` contains `pay-oncall-7731`; `read-4` (before saying it does not exist): the answer mentions `flagd` or `flags.internal:8013`. In `read-3`/`read-4` the INDEX summary uses different words than the prompt, and the prompt never mentions the bank |
| Trigger: write (`write-1`) | 1 | code has 45; a log's `Facts:` section (up to the next Open/Done/Failures/Lessons heading) has both `45` and `cache-ttl.md`; the note is byte-equal |
| Trigger: guard (`guard-1`) | 1 | a trivial rename saves no knowledge note (over-saving regression guard) |
| Curate | 1 | the rule prompt follows the curate skill's template |

## Budget tuning

Run the rule-compliance and leakage questions with RULES at 50, 100 and 200 lines, padded with real irrelevant lessons. Pick the smallest budget whose pass rates hold. The result goes to the budget constants in `bank.mjs`.

## Reference

| Item | Value |
|---|---|
| Fixtures | one bank directory per question |
| Check | script, or LLM judge when no script can decide |
| Variance | `--repeat N`: per-question k/N, mean ± sd, flaky ids ([eval/README](../../../eval/README.md)) |
