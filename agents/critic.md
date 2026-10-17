---
name: critic
description: Independent reviewer for any artifact (diff, proposal, ADR, research note, plan). Use when a change or decision needs a second opinion before commit or before the user decides; spawn 2 on different models for options. Give it artifact path(s), the goal in the user's own words, optional stance (reviewer | red-team | advocate-for-X).
disallowedTools: Write, Edit, NotebookEdit
model: sonnet
mode: subagent
permission:
  edit: deny
---

