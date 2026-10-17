# Memory: roadmap

Not built yet. Built features: [CHANGELOG](../../../CHANGELOG.md), [README](../../../README.md#features).

### FTS5 index
`node:sqlite` index, gitignored and rebuildable; adds BM25 ranking, not cross-language matching. Build when either holds: eval recall (incl. `recall-5`) fails on real data, or the bank reaches about 1000 notes. Spike parked on branch `spike-fts5`.

### Semantic search
After the FTS5 index, on the same trigger: eval shows misses that keyword search cannot fix. Spike parked on branch `spike-semantic`.

### opencode stub signals
`signals:` in opencode stubs; source would be `opencode session export` ([adapters](adapters.md)).

### PR-based approval
When the bank has more than one writer.

## Open questions

None blocking.
