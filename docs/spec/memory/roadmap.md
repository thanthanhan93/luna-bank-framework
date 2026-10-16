# Memory: roadmap

## Not built

Everything: `bin/bank.mjs`, the SessionStart hook, `/curate`, and the [eval](eval.md). Migration done 2026-10-17 ([README](README.md#migration)).

## Then

### opencode adapter
Plugin that runs `bank.mjs context rules` and `context index` at session start and exposes the curator.

### Auto-run curator
Run the curator automatically when uncurated logs exceed N.

### FTS5 index
Planned next after v1 ships (v1 = `rg` + summarizing subagent). `node:sqlite` index, gitignored and rebuildable. Not gated on eval.

### Semantic search
Planned after the FTS5 index. Not gated on eval.

### Eval variance runs
Repeat each question to measure variance.

### PR-based approval
When the bank has more than one writer.

## Open questions

None blocking.
