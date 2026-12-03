---
id: session-project-edit
behaviour: block edits outside the session's registered projects, exempting the bank dir and ~/.orca/bots
fact: tool_input.file_path resolved against event.cwd compared with registered project paths in <bank>/.cache/session-projects/<key>.json
source: user order: 2026-12-03 "guard blocks edits outside it and suggests the add command"
created: 2026-12-03
event: before-tool
effect: block
match-tool:
  - Edit
  - Write
  - MultiEdit
  - NotebookEdit
---
Blocked: target path is outside this session's registered projects.
Fix: ask the user for approval to work in that project, then run `bank project add <bank-project>` (see `bank project list`).
