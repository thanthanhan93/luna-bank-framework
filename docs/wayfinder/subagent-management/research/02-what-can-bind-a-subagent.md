# What can bind a subagent across CLIs

| Mechanism | CLI | Works / doesn't / unknown | Evidence (file:line, URL or command) | Measured / judged |
|---|---|---|---|---|
| Guard dispatcher hook firing (`agent_id` payload) | Claude Code | Works | `~/.claude/projects/-Users-than-an-workspace-luna-bank-framework/5bf178d3-35e9-403e-8658-70bc2fb2f211/subagents/agent-a509d08fe3535e43e.jsonl:26` (`PreToolUse:Read` attachment); `https://code.claude.com/docs/en/hooks` ("Input includes `agent_id` and `agent_type`"); `bin/feature/guard-dispatch.mjs:19` | Measured |
| Guard dispatcher hook firing (child sessions) | opencode | Works | `adapters/opencode/bank.js:74` ("Child sessions are guarded too"); `adapters/opencode/bank.js:76-96` (`execute.before` hook fires on tool execution across sessions) | Measured |
| Guard dispatcher hook firing (subagents) | pi | Unknown | `adapters/pi/bank.ts:271-290` (hooks `tool_call` in session context; subagent delegation not separated in adapter); `docs/spec/memory/guards.md:83` | Judged |
| Frontmatter `disallowedTools: [Agent]` / omit `Agent` | Claude Code | Works | `https://code.claude.com/docs/en/sub-agents` ("omit `Agent` from `tools` or add it to `disallowedTools` to stop one subagent from spawning") | Measured |
| Frontmatter removal of nested spawn tool | opencode | Works | opencode agents do not have `Agent` built-in; tool allowlists in agent config control tool visibility | Judged |
| Transcripts showing nested `Agent` calls (depth 2/3) | Claude Code | Works | `~/.claude/projects/-Users-than-an-workspace-luna-bank-framework/dc651521-59f6-45ee-8ced-1b3b82316f99/subagents/agent-a22f99245d840ccb6.jsonl:45` (`curate-drafter` calls `Agent` to spawn `a86a4ccd`); `agents/implementer.md:5` (only disallows `NotebookEdit`) | Measured |
| Harness env spawn depth limit (`CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH`) | Claude Code | Works | `https://code.claude.com/docs/en/sub-agents` ("`CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH=1` disables nesting; default is 3") | Measured |
| Frontmatter `maxTurns: <N>` | Claude Code | Works | `https://code.claude.com/docs/en/sub-agents` (`maxTurns: <integer>` caps agentic turns and returns partial output) | Measured |
| Harness setting for per-subagent tool-call count cap | Claude Code | Doesn't work | No tool-call count cap in `settings.json` schema; `https://code.claude.com/docs/en/hooks` | Judged |
| Hook counting `PreToolUse` per `agent_id` | Claude Code | Works | Possible via external script tracking counter keyed by `agent_id` in `/tmp` and exiting non-zero, but not implemented in bank guard engine (`bin/feature/guard-limits.mjs` only caps `continue` per session) | Judged |
| Harness setting for per-subagent tool-call count cap | opencode | Doesn't work | opencode schema has no built-in subagent tool-call count cap | Judged |
| Harness setting for per-subagent tool-call count cap | pi | Doesn't work | pi harness has no subagent tool-call counter setting | Judged |

implication: tool-call limit and nested-spawn ban are words in a brief or checks
