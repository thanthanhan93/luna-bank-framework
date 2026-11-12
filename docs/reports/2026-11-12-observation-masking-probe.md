# Observation Masking Probe & Token Reduction Baseline

Probe report on hook capabilities for history mutation in Claude Code and opencode, plus rule-based observation masking measurements on real session transcripts.

Status: probe findings and empirical baseline; nothing here is marked as adopted.

## Probe findings

The following probe findings record what Claude Code and opencode permit a hook to inspect or mutate in tool history:

- Claude Code PostToolUse `updatedToolOutput`/`updatedMCPToolOutput` replaces only the CURRENT tool result and persists in context; source https://code.claude.com/docs/en/hooks#posttooluse.
- Claude Code PreCompact can only add guidance for the compaction summary or block compaction; no hook event or field reads or mutates past messages in history; source https://code.claude.com/docs/en/hooks.
- opencode `tool.hook('execute.after')` mutates `result.content`/`result.output` of the current call and persists to session storage; source /opt/homebrew/bin/opencode (`trigger("tool","execute.after",M)`).
- opencode `session.hook('context')` receives `e.messages` (full history incl. past tool results); the mutated array goes to the model request per request, not persisted; source /opt/homebrew/bin/opencode (`SessionModelRequest.prepare`); v1 name `experimental.chat.messages.transform` (/Users/than.an/bank/knowledge/global/harness-plugin-landscape.md:34).
- Consequence: history masking is feasible on opencode via `session.hook('context')`; on Claude Code only the current result (at write time) is mutable, so rule-based masking there means trimming each result when it arrives, not later.

## Rule-based observation masking

Observation masking replaces old tool observations with a short placeholder.
The JetBrains study (arXiv 2508.21433, "The Complexity Trap", full text read 2026-11-12) finds Observation Masking has the lowest cost per instance in 4 of 5 experimental setups and solves as many instances as LLM summarization.
The "about 50% cost cut" figure from an earlier researcher summary was not found in the passages read and is not cited here.
The tool `tools/observation-masking.mjs` simulates rule-based masking on Claude Code transcripts.

### Rule specification

- Rule: every `tool_result` older than the last N results (default `keep = 10`) whose text exceeds 200 characters is replaced by placeholder `[masked: <tool name> <short arg: file_path or command first 60 chars>, <chars> chars]`.
- Tool results shorter than or equal to 200 characters and all non-tool text remain intact.
### What comes from the paper and what is the agent's choice

| Parameter | Paper (arXiv 2508.21433) | This script |
|---|---|---|
| Placeholder text | Example only: "Previous 8 lines omitted for brevity."; not an experimental variable | Agent's choice, not user-approved; kept short: tool name, short arg, size; no "restore" hint because a re-run may not return the same output |
| Window | Rolling window of M turns (a turn = reasoning, action, observation); M = 10 peaks, M = 20 is lower, a pilot used M = 5 | N = 10 tool results: number borrowed, unit differs |
| Length threshold | None: every observation outside the window is masked | 200 chars: agent's choice |
| What is masked | Observations only; reasoning and actions stay | Same |

- Scope choice: only main-thread lines are counted; records with `isSidechain: true` are skipped because subagent executions reside in their own transcript trees.

### Empirical measurements (5 largest transcripts)

The script was evaluated against the 5 largest top-level transcripts in `~/.claude/projects/-Users-than-an-workspace-luna-bank-framework/` with `--keep 10`:

```
Observation Masking Probe (keep=10, >200 chars masked; tokens estimate = chars / 4)

Transcript            Results  Masked  Before (chars)  After (chars)  Reduction  Est. Tok Saved  Ceiling (Tool Share)
--------------------  -------  ------  --------------  -------------  ---------  --------------  --------------------
24e6b5fa-d8e3-4586-a  865      613     1,158,950       82,127         92.9%      269,206         28.7%
c07d8d6d-572f-448a-b  879      616     994,506         74,142         92.5%      230,091         28.6%
4c787df7-2655-4245-8  804      585     970,838         64,670         93.3%      226,542         26.3%
735d5402-bc1c-44d8-a  783      423     893,046         83,862         90.6%      202,296         33.4%
5bf178d3-35e9-403e-8  203      119     302,666         25,054         91.7%      69,403          30.3%
--------------------  -------  ------  --------------  -------------  ---------  --------------  --------------------
TOTAL                 3534     2356    4,320,006       329,855        92.4%      997,538         29.0%

Note: Token estimate = chars / 4. Ceiling = share of tool-result characters in total transcript text.
```

Across the 5 sessions totaling 3,534 tool results, 2,356 results (66.7%) exceeded 200 characters and sat outside the 10-call recency window.
Masking cut tool-result volume from 4.32M characters down to 329.9K characters (92.4% reduction), saving an estimated 997,538 tokens across 5 sessions (~200k tokens per session); the token figure is a chars/4 estimate.
Tool-result text accounts for 29.0% of total transcript characters across these sessions, establishing the maximum theoretical session token savings achievable via observation masking alone.

## Baseline for selective-context-compaction

This probe establishes the empirical ceiling and architectural feasibility for the Jev item `selective-context-compaction`.
Because tool results comprise roughly 29% of transcript character volume in long sessions, masking old tool results yields an immediate ~26% reduction in overall conversation volume without invoking an LLM summarizer.
However, harness support diverges sharply: opencode provides a per-request transformation seam via `session.hook('context')` that can mask and unmask history dynamically in RAM.
Claude Code provides no history mutation hook, restricting any client-side mechanism to write-time truncation inside `PostToolUse` before results enter context permanently.
Future work on `selective-context-compaction` must therefore treat harness capabilities as distinct execution models rather than assuming a single cross-harness history-mutation primitive.
