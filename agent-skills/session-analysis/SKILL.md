---
name: session-analysis
description: The user asks why one or more Claude Code sessions cost so much, or wants their cost, context use or waste measured. Use to compute the signals per agent by script, then explain the flagged agents.
---

# Session analysis

## Run
```
node "${BANK_FRAMEWORK:-$HOME/workspace/luna-bank-framework}/tools/session-analysis/session-analysis.mjs" \
  <session-id>... [--json]
```
- Takes session ids or transcript paths; finds `subagents/` beside each transcript.
- Reads cost from the 9router DB (`~/.9router/db/data.sqlite`, override `SA_ROUTER_DB`); without it, the cost column is 0 and the total line says `no 9router DB`.
- Prints one table per session, one row per agent, most expensive first.

## Columns
| Column | Signal |
|-|-|
| cost | real cost from 9router, summed over matched calls |
| served | model 9router served (combo member); information, never a finding |
| cumulative | context summed over every call: input + cache read + cache write |
| max ctx | largest single call |
| high ctx | calls above `SA_HIGH_CTX` (150k) and their summed context: cost a fresh session would avoid |
| compacts | compactions; the agent ran past its window and loses what it read |
| agent reports | subagent reports received and their estimated tokens (chars / 4); they stay in this context to the end |
| cache hit | 9router `cached_tokens / prompt_tokens` over matched calls; `-` without the 9router DB |
| rewrites | calls whose cache write exceeds `SA_REWRITE_MIN` (40k): cache expired or model switched |
| reads/files (top) | Read calls / distinct files; the most re-read file when read more than 3 times |
| reruns | Bash command repeated with no edit between, wait commands excluded |
| errors | tool results with `is_error` |
| abandoned | agent stopped by `TaskStop` |

`unmatched calls` on the total line: transcript calls with no 9router row (output tokens differ or timestamp outside `SA_JOIN_MS`); their cost is missing from the total.

## Report
- First line: total cost and the agent or main session that holds most of it.
- Per flagged agent (top cost, re-read top file over 10, reruns, abandoned): read its task cell, then open the transcript only at the flagged pattern to name the cause.
- A number in the reply comes from the script output, never estimated.
