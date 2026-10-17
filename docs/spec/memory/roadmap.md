# Memory: roadmap

## Not built

Everything: `bin/bank.mjs`, the SessionStart hook, `/curate`, and the [eval](eval.md). Migration done 2026-10-17 ([README](README.md#migration)).

## Then

### opencode adapter
Plugin that runs `bank.mjs context rules` and `context index` at session start and exposes the curator. Log stub done: compaction, turn end (`session.execution.succeeded`), `session.deleted`.

### Auto-run curator
At `CURATE_AT` (5) uncurated logs, `context` asks the agent to offer `/curate` (y/n). Never unattended: RULES changes need the user (ADR 0032).

### FTS5 index
`node:sqlite` index, gitignored and rebuildable; adds BM25 ranking, not cross-language matching. Build when either holds: eval recall (incl. `recall-5`) fails on real data, or the bank reaches about 1000 notes.

### Semantic search
After the FTS5 index, on the same trigger: eval shows misses that keyword search cannot fix.

### Eval variance runs
Repeat each question to measure variance.

### PR-based approval
When the bank has more than one writer.

## Open questions

None blocking.
