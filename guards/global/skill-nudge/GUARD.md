---
id: skill-nudge
behaviour: nudge the agent to load an in-scope learned skill when a Bash command matches its match-command and the skill was not loaded in the session
fact: Bash command against in-scope learned skill match-command patterns and per-session loaded skills
source: user order: 2026-11-27 "ok tạo ticket cho 6A 6C" (user: "tại sao phiên này bạn vẫn dùng grep/rg hơn graphify?")
created: 2026-11-27
event: after-tool
effect: inject
match-tool:
  - Bash
  - Read
  - Skill
---
A learned skill matches this command and was not loaded in this session. Read its SKILL.md before continuing or re-running the workflow.
