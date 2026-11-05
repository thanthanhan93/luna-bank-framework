# Subagent context sources

| Source | Seen by subagent | Evidence | Tag |
|---|---|---|---|
| User global `~/.claude/CLAUDE.md` | Yes | ~/.claude/projects/-Users-than-an-workspace-luna-bank-framework/d84f29ae-3a81-417b-9aa7-d50c8dc64205/subagents/agent-a3ad5b5472860a9ca.jsonl:6 | measured |
| Project `CLAUDE.md` | Yes | ~/.claude/projects/-Users-than-an-workspace-luna-bank-framework/d84f29ae-3a81-417b-9aa7-d50c8dc64205/subagents/agent-a3ad5b5472860a9ca.jsonl:6 | measured |
| Bank rules (`# Bank rules` SessionStart block) | No | ~/.claude/projects/-Users-than-an-workspace-luna-bank-framework/d84f29ae-3a81-417b-9aa7-d50c8dc64205/subagents/agent-a3ad5b5472860a9ca.jsonl:1-62 | measured |
| Bank protocol / INDEX / SessionStart context | No | ~/.claude/projects/-Users-than-an-workspace-luna-bank-framework/d84f29ae-3a81-417b-9aa7-d50c8dc64205/subagents/agent-a3ad5b5472860a9ca.jsonl:1-62 | measured |
| User global bank rules (`~/bank/rules/global/*.md`) | Yes | ~/.claude/projects/-Users-than-an-workspace-luna-bank-framework/d84f29ae-3a81-417b-9aa7-d50c8dc64205/subagents/agent-a3ad5b5472860a9ca.jsonl:6 | measured |
| Agent definition file (`agents/<name>.md`) | Yes | ~/.claude/projects/-Users-than-an-workspace-luna-bank-framework/dc651521-59f6-45ee-8ced-1b3b82316f99/subagents/agent-a42416746d2da27a8.jsonl:9 | measured |
| Agent task brief (caller prompt) | Yes | ~/.claude/projects/-Users-than-an-workspace-luna-bank-framework/d84f29ae-3a81-417b-9aa7-d50c8dc64205/subagents/agent-a311f7844788a9525.jsonl:1 | measured |

## CLI status

- Claude Code: subagent sees instructions attachments (global CLAUDE.md, repo CLAUDE.md, rules/global/*.md), its own agent prompt_snapshot, and the task brief, but no hook-injected SessionStart context (no bank protocol, no INDEX, no # Bank rules block).
- opencode: subagent sessions hook into context (bank glossary, protocol, rules, works, index, skills) unless filtered out, while log stubs explicitly skip child sessions (`docs/spec/memory/adapters.md:76`, `adapters/opencode/bank.js:52-67`).
- pi: subagents get no bank adapter context and write no stubs (`docs/spec/memory/adapters.md:93`).

## Implication

Implication: where the report standard must live: the report standard must live in global or project CLAUDE.md (or the agent definition / brief), never in bank protocol or SessionStart hook output.
