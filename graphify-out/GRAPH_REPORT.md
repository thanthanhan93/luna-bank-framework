# Graph Report - lbf-231-pr-screenshots-tmp  (2026-12-12)

## Corpus Check
- 0 files · ~0 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 1 file(s) not represented in the graph (top: (none) 1)

## Summary
- 3 nodes · 0 edges · 3 communities (0 shown, 3 thin omitted)
- Extraction: 0% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS
- Token cost: 216,811 input · 275,628 output

## Graph Freshness
- Built from commit: `4a583bfe`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- ../../bin/y.mjs
- ../../tools/a/a.mjs
- ../../bin/bank.mjs

## God Nodes (most connected - your core abstractions)
1. `../../bin/bank.mjs` - 0 edges
2. `../../bin/y.mjs` - 0 edges
3. `../../tools/a/a.mjs` - 0 edges

## Surprising Connections (you probably didn't know these)
- None detected - all connections are within the same source files.

## Import Cycles
- None detected.

## Communities (3 total, 3 thin omitted)

## Knowledge Gaps
- **3 isolated node(s):** `../../bin/bank.mjs`, `../../bin/y.mjs`, `../../tools/a/a.mjs`
  These have ≤1 connection - possible missing edges. (Counts symbols only; 3 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **3 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **What connects `../../bin/bank.mjs`, `../../bin/y.mjs`, `../../tools/a/a.mjs` to the rest of the system?**
  _3 weakly-connected nodes found - possible missing edges._