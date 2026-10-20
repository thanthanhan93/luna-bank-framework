---
name: session-audit
description: Audit Claude Code session token use - context growth, cache rebuilds, subagent cost.
argument-hint: "[since YYYY-MM-DD] [until YYYY-MM-DD] [project substring]"
disable-model-invocation: true
---

Measure in token-turns: tokens x API calls resident before the next compaction, which is what cache read bills.

1. **Run** for the requested window (`--since` defaults to today):
   `node ${BANK_FRAMEWORK:-$HOME/workspace/luna-bank-framework}/bin/session-audit.mjs [--since <date>] [--until <date>] [--project <substr>] [--session <id prefix>] [--json]`
   Done when the output shows totals for the window.
2. **Bucket** token-turns into four sources before proposing anything.
   Done when each source has its %:
   1. **Fixed base**: first-call context (system, tools, CLAUDE.md, rules, hooks).
   2. **Model output**: assistant text, thinking, tool_use args.
   3. **Bg agent results**: task-notification and Agent result items.
   4. **Tool output**: Bash, Read, other tool results.
   Cache rebuilds and subagent turns are their own cost lines, kept apart from the growth table.
3. **Cost.** Price per model with the 9router USD when shown; with the db missing, compare raw tokens per model, each model in its own unit.
   Gemini reports cache hits as cache_read with cache_write 0: that is a working cache.
4. **Levers.** Propose at most 3, each on a source of ~5% of token-turns or more and tied to the % it addresses.
   When the user is not hitting quota, add "do nothing" as an option.
   Run critics only when the user asks.
5. **Report**: totals, top sources with %, the levers with their %, then the do-nothing option.
