# Session cost analysis: where auto-mode money goes

Date: 2026-10-22.
Sessions: 14a6fda2 (bank-search), f19e3fb2 (log-curate), 690dd8f2 (memory-skill analysis), all in this repo.
Question: which model ran which function, and how cost distributes across orchestrate / implement / critic / explore.

## TL;DR

Main-thread Opus turns with never-reset context cost $2.75-$9.21 per session (52-82% of each session).
Cost is linear in main-thread turn count (~$0.06-0.07/call), not in work volume.
All subagent work combined stays at $1-2.5 per session.
The "sonnet" subagent label actually ran gemini-3.8-flash-n in 21/22 cases in 14a6fda2, and in most cases in the other two sessions.

## Method

- Main transcript: `~/.claude/projects/-Users-than-an-workspace-luna-bank-framework/<id>.jsonl`.
- Subagents: `<id>/subagents/agent-*.jsonl`; `agent-*.meta.json` has `agentType`, `model`, `description`.
- Usage: dedupe assistant records by `message.id` (one API response splits into one record per content block with repeated `usage`), then sum `input_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`, `output_tokens`.
- Actual model comes from `message.model`, not the meta label.
- `<synthetic>` records (1-3 per main file) excluded from sums.

Pricing (USD per MTok), Claude models from the Lumen catalog (tools.opencode.models 2026-10-22):

| Model | in | out | cache write | cache read |
|---|---|---|---|---|
| claude-opus-5-5 | 4 | 20 | 5 | 0.2 |
| claude-sonnet-5-5 | 2 | 10 | 2.5 | 0.1 |
| claude-haiku-5-5 | 0.1 | 0.5 | 0.125 | 0.01 |
| gemini-3.8-flash-n | ~0.3 est | ~2.5 est | ~0.3 est | ~0.075 est |

gemini-3.8-flash-n is not in any catalog; estimated with flash-class pricing.
Its share is small (~$1.5 max per session), so the error cannot flip any conclusion.

## Results

| | 14a6fda2 | f19e3fb2 | 690dd8f2 |
|---|---|---|---|
| Main orchestrate (opus) calls | 137 | 50 | 77 |
| Main cost | $9.21 | $2.75 | $5.08 |
| Implement agents (gp) | 16 gemini $1.56 + 2 haiku $0.01 | 7 gemini $1.54 + 1 haiku $0.01 | 9 gemini $0.57 + 4 haiku $0.02 |
| Critic agents | 5 opus $1.42 + 5 gemini $0.20 + 1 sonnet $0.18 | 3 opus $0.91 + 2 gemini $0.09 | 2 opus $0.36 + 2 gemini $0.06 + 1 sonnet $0.07 |
| Explore agents | 0 | 0 | 1 haiku $0.01 |
| Session total | ~$12.6 | ~$5.3 | ~$6.2 |
| Main share | 73% | 52% | 82% |

Main breakdown (cache write is the biggest line everywhere):

- 14a6fda2: cw $5.50 + cr $2.03 + out $1.60.
- f19e3fb2: cw $1.12 + cr $0.77 + out $0.86.
- 690dd8f2: cw $2.80 + cr $1.29 + out $0.98.

## Findings

- Cost tracks main turn count, not work volume: 50 -> 77 -> 137 turns gave $2.75 -> $5.08 -> $9.21 (~$0.06-0.07 per main call) across three different work types (implement-heavy, docs, research).
- Context grows the same way in every auto session: starts ~20k, no compacts (14a6fda2 had exactly 1), ends at 115-134k; average cache read 74-81k tokens per call.
- Auto-compact only fires at 116-220k (bank fact claude-code-hooks-plugin-facts), so an auto /goal session sits at 130k+ for most of its life.
- Hooks cannot trigger /compact (PreCompact only allows/blocks; Stop only injects context), so periodic compaction must be installed at the driver level.
- The "sonnet" label misroutes: meta says sonnet, message.model says gemini-3.8-flash-n in 21/22 cases (14a6fda2), 7/8 (f19e3fb2), 9/10 gp + 2/4 critic (690dd8f2).
- One real claude-sonnet-5-5 critic and one "sonnet" that ran haiku appear per session at most.
- If misrouting is unintended, check the router alias mapping; if intended (cheap implement), the loss is small since gemini flash did the work fine.
- Subagent output quality note: 690dd8f2 had one subagent with a meta file but zero assistant records (crashed/aborted).
- Main doing its own reads is a secondary leak: 57 Bash in main (14a6fda2), 42 (690dd8f2), 18 (f19e3fb2); tool results themselves are small (max 5.7k chars), so the cost is the extra turns, not the payloads.

## Improvement options

| Option | What it does | Gain | Cost/risk |
|---|---|---|---|
| 1A cheaper main model | orchestrate with sonnet | main -50% | plan quality drops in hard steps |
| 1B periodic compact at 60k | driver inserts /compact when context > 60k | cache r/w -40-50% | auto mode loses detail |
| 1C per-task sessions | fresh short session per task, handoff via bank log | kills accumulation tax | needs handoff discipline |
| 1D no Bash/Read in main | push all tool work to cheap subagents | ~10-15% | slower loops |

Driver-level 1B recipe (works only where a driver sends user messages):

- After each turn, read the last assistant `usage` from the transcript; if `input + cache_read + cache_creation > 60000`, send `/compact` as the next user message.
- Verify headless `/compact` via `claude -p` actually compacts (look for `subtype: compact_boundary` in the jsonl); this case is untested.
- /goal stop conditions survive compaction, and the luna-bank SessionStart hook (matcher `compact`) re-injects bank rules, so compacting does not break the goal loop.

## Orchestrator/lead architecture (user idea, 2026-10-22)

User proposal: an orchestrator that only breaks large tasks, a lead that executes each small task, and the lead calling sub-agents.

Assessment: supported by the data.
The expensive thing measured is "sitting long at the most expensive model", not the work itself.
A lead session per task starts at ~20k and ends below 60k, so the accumulation tax never grows.
Layered pricing then matches function: opus plans/dispatches, sonnet leads, gemini/haiku works.

Risks and open points:

- Claude Code subagents may not have the Agent tool by default, so a lead spawning sub-agents (2-level nesting) needs verification before designing around it.
- Fallback design if nesting is impossible: 2 tiers - orchestrator spawns per-task leads plus specialists (critic/explore) around each task.
- Handoff overhead is real but small (~1-2k tokens per brief/report vs 74k/call accumulation tax).
- Research-style sessions (690dd8f2) where decisions chain on decisions do not split cleanly; keep those as an explicit exception.
- Task unit candidates: 1 PR or 1 backlog-item milestone (recommended).

## Re-measure recipe

Cost per file (dedupe by message.id, then price with the table above):

```sh
jq -s -r '[.[]|select(.type=="assistant" and .message.model!="<synthetic>")] | unique_by(.message.id) | [length, (map(.message.usage.input_tokens)|add), (map(.message.usage.cache_creation_input_tokens//0)|add), (map(.message.usage.cache_read_input_tokens//0)|add), (map(.message.usage.output_tokens)|add)] | @tsv' <file>.jsonl
```

Aggregation script: `docs/reports/2026-10-22-session-cost.awk` (input: tsv rows `file, role, model, calls, in, cw, cr, out`).
