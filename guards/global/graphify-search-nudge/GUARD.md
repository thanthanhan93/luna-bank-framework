---
id: graphify-search-nudge
behaviour: use graphify affected, explain or path before rg, grep or Grep searches a code identifier that is a node of the repo's graphify-out/graph.json
fact: search pattern is a code node label in the repo graphify-out/graph.json, target path is a code file there, and no graphify affected, explain or path ran for that name this session
source: user order: 2026-11-27 "ok tạo ticket cho 6A 6C" (user: "tại sao phiên này bạn vẫn dùng grep/rg hơn graphify?")
created: 2026-11-27
event: before-tool
effect: block
match-tool:
  - Bash
  - Grep
---
This name is a node in the code graph (graphify-out/graph.json). Run `graphify affected "<name>"` or `graphify explain <path>::<name>` first; the next search for it passes (see docs/policies/graphify.md).
