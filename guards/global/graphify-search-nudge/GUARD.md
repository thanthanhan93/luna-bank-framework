---
id: graphify-search-nudge
behaviour: nudge the agent to use graphify affected when rg, grep or Grep searches a code identifier in a repo that has graphify-out/graph.json
fact: search pattern and target path against code files in the repo graphify-out/graph.json
source: user order: 2026-11-27 "ok tạo ticket cho 6A 6C" (user: "tại sao phiên này bạn vẫn dùng grep/rg hơn graphify?")
created: 2026-11-27
event: after-tool
effect: inject
match-tool:
  - Bash
  - Grep
---
This repo has a code graph (graphify-out/graph.json). Use `graphify affected "<name>"` or `graphify explain <path>::<name>` instead of grepping code identifiers (see docs/policies/graphify.md).
