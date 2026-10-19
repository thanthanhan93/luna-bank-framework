---
name: session-audit
description: Audit Claude Code session token use. Use when the user asks to audit or analyse session token use, context growth, cache rebuilds, subagent cost, or waste.
argument-hint: "[since YYYY-MM-DD] [until YYYY-MM-DD] [project substring]"
disable-model-invocation: true
---

Run the audit for the requested window (default today):

`node ${BANK_FRAMEWORK:-$HOME/workspace/luna-bank-framework}/bin/session-audit.mjs --since <date> [--until <date>] [--project <substr>] [--session <id prefix>] [--json]`

Interpret by token-turns, not bytes.
Token-turns = tokens x API calls resident before the next compaction; this is what cache read bills.

Separate four buckets before proposing anything:
1. **Fixed base**: first-call context (system, tools, CLAUDE.md, rules, hooks).
2. **Model output**: assistant text, thinking, tool_use args.
3. **Bg agent results**: task-notification and Agent result items.
4. **Tool output**: Bash, Read, other tool results.

Tie each lever to the source % it addresses.
A lever on a source under ~5% of token-turns is not worth doing.
Cache rebuilds and subagent turns are separate cost lines; do not fold them into the growth table.

Money: use the 9router USD per model when shown.
When the db is missing, compare raw tokens per model; never blend models into one unit.
Gemini reports cache hits as cache_read with cache_write 0; that is not missing cache.

Include "do nothing" as an option when the user is not hitting quota.
Run critics only when the user asks.
Report: totals, top sources with %, 3 levers max each with the % it addresses, then the do-nothing option.
