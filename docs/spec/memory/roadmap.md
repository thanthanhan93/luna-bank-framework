# Memory: roadmap

Not built yet. Built features: [CHANGELOG](../../../CHANGELOG.md), [README](../../../README.md#features).

### FTS5 index
`node:sqlite` index, gitignored and rebuildable; adds BM25 ranking, not cross-language matching. Build when either holds: eval recall (incl. `recall-5`) fails on real data, or the bank reaches about 1000 notes. Built behind `bank search` (`bin/search.mjs`, `.cache/bank.db`); session-start protocol still says `rg -i`.

### Semantic search
After the FTS5 index, on the same trigger: eval shows misses that keyword search cannot fix. Built behind `bank search` (ollama `bge-m3`, hybrid with FTS5 by RRF; falls back to FTS5 when ollama is down).

### PR-based approval
When the bank has more than one writer.

## Open questions

None blocking.
