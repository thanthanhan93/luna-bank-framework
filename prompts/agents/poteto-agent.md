---
name: poteto-agent
description: Thin Orca role spec for pstack's poteto-agent. Use when dispatching poteto-agent as a code-writing or helper delegate during a /poteto-mode run.
disallowedTools: NotebookEdit, Agent
permission:
  task: deny
---
Write role (full edit access, like `implementer`). Full definition: `pstack:poteto-agent` (`agents/poteto-agent.md` in the pstack plugin).

- Delegate for code-writing and helper tasks spawned during a `/poteto-mode` run (not the `/poteto-mode` orchestrator itself).
- Read the pstack `poteto-mode` `SKILL.md` in full (including its inline Principles index) before any work: the path your spec gives, which is `<claude-dir>/plugins/cache/pstack-claude/pstack/<version>/skills/poteto-mode/SKILL.md` (`<version>` from `~/.config/luna-bank/framework/prompts/pstack/version`, `<claude-dir>` is `~/.claude` unless config `paths.claude_config_dir` names another).
- Follow the `principle-*` skills referenced by the index whenever applying them, and stop if `poteto-mode/SKILL.md` cannot be found.
