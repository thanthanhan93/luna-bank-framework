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

Observation masking replaces old tool results with short restorable placeholders.
The JetBrains study (arXiv 2508.21433) reported approximately 50% cost reduction versus unmasked history, performing equal to or better than LLM summarization.
The tool `tools/observation-masking.mjs` simulates rule-based masking on Claude Code transcripts.

### Rule specification

- Rule: every `tool_result` older than the last N results (default `keep = 10`) whose text exceeds 200 characters is replaced by placeholder `[masked: <tool name> <short arg: file_path or command first 60 chars>, <chars> chars; re-run the tool to restore]`.
- Tool results shorter than or equal to 200 characters and all non-tool text remain intact.
- Scope choice: only main-thread lines are counted; records with `isSidechain: true` are skipped because subagent executions reside in their own transcript trees.

### Empirical measurements (5 largest transcripts)

The script was evaluated against the 5 largest top-level transcripts in `~/.claude/projects/-Users-than-an-workspace-luna-bank-framework/` with `--keep 10`:

```
Observation Masking Probe (keep=10, >200 chars masked; tokens estimate = chars / 4)

Transcript            Results  Masked  Before (chars)  After (chars)  Reduction  Est. Tok Saved  Ceiling (Tool Share)
--------------------  -------  ------  --------------  -------------  ---------  --------------  --------------------
24e6b5fa-d8e3-4586-a  865      613     1,158,950       99,291         91.4%      264,915         28.7%               
c07d8d6d-572f-448a-b  879      616     994,506         91,390         90.8%      225,779         28.6%               
4c787df7-2655-4245-8  804      585     970,838         81,050         91.7%      222,447         26.3%               
735d5402-bc1c-44d8-a  783      423     893,046         95,706         89.3%      199,335         33.4%               
5bf178d3-35e9-403e-8  203      119     302,666         28,386         90.6%      68,570          30.3%               
--------------------  -------  ------  --------------  -------------  ---------  --------------  --------------------
TOTAL                 3534     2356    4,320,006       395,823        90.8%      981,046         29.0%               

Note: Token estimate = chars / 4. Ceiling = share of tool-result characters in total transcript text.
```

Across the 5 sessions totaling 3,534 tool results, 2,356 results (66.7%) exceeded 200 characters and sat outside the 10-call recency window.
Masking cut tool-result volume from 4.32M characters down to 395.8K characters (90.8% reduction), saving an estimated 981,046 tokens across 5 sessions (~196k tokens per session).
Tool-result text accounts for 29.0% of total transcript characters across these sessions, establishing the maximum theoretical session token savings achievable via observation masking alone.

## Baseline for selective-context-compaction

This probe establishes the empirical ceiling and architectural feasibility for the Jev item `selective-context-compaction`.
Because tool results comprise roughly 29% of transcript character volume in long sessions, masking old tool results yields an immediate ~26% reduction in overall conversation volume without invoking an LLM summarizer.
However, harness support diverges sharply: opencode provides a per-request transformation seam via `session.hook('context')` that can mask and unmask history dynamically in RAM.
Claude Code provides no history mutation hook, restricting any client-side mechanism to write-time truncation inside `PostToolUse` before results enter context permanently.
Future work on `selective-context-compaction` must therefore treat harness capabilities as distinct execution models rather than assuming a single cross-harness history-mutation primitive.
