# Orchestrate and subagent cost audit, 2026-11-02 to 2026-11-04

Type: audit.
Scope: transcripts of luna-bank-framework and yenpham-store-management, sessions that started 2026-11-02 to 2026-11-04.
Small sessions are in the totals but were not read deeply.
No fixes are proposed here.
Open questions for the discussion are at the end.

## How to read the numbers

**Source.**
`~/.claude/projects/<project>/<session>.jsonl` plus `<session>/subagents/agent-*.jsonl` and `*.meta.json`.
Evidence files next to this doc: `docs/reports/2026-11-04-orchestrate-audit-measure.mjs.txt` (script), `2026-11-04-orchestrate-audit-raw.json` (metrics), `2026-11-04-orchestrate-subagent-cost-audit/2026-11-04-orchestrate-audit-findings-report.md` (five reading agents' raw reports, which hold errors: see "Corrections to the reading agents").

**Cost unit.**
`eq` = input + 1.25 x cache-create + 0.1 x cache-read + 5 x output tokens, over de-duplicated API requests.
It is a relative weight, not money.
Cache-read tokens are the context re-read on every request (about 10 percent of input price).

**Tags.**
- **[V]** I opened the transcript line myself.
- **[M]** The script computed it over all files.
- **[A]** A reading agent reported it; I did not re-check it. A lead, not a fact.

**Caveat on models.**
Main asked for `sonnet`, `haiku` or `opus`, but 3,447 of 4,110 subagent requests (84 percent) were served as `gemini-3.8-flash-n`; 661 show a `claude-*` model [M].
For the two loop agents `requestedModel` is `tier-2` while the meta file says `sonnet` [V].
Cause unknown.
No finding about "model X too weak" can be settled from these transcripts.

## 1. Totals

| Item | Value |
|---|---|
| Sessions | 39 (26 luna, 13 yenpham), 156 subagent transcripts |
| Total eq | 83.8M |
| Main threads / subagents | 43 percent / 57 percent |
| yenpham `ba30ff51` | 34.9M eq, 41.6 percent (454 min, 61 subagents, 2,473 requests) |
| luna `dc651521` | 17.4 percent |
| luna `5bf178d3` (memory research, 40 min) | 8.0M eq, 9.5 percent; 6.3M of it in 12 subagents |
| Top 3 sessions | 68.5 percent |

[M] for all rows.

Subagent types [M]:

| Type | Runs | Avg tool calls | eq | Repeated identical calls | Test runs |
|---|---|---|---|---|---|
| implementer | 44 | 35 | 18.0M | 229 | 112 |
| general-purpose | 49 | 26 | 14.1M | 3 | 5 |
| luna-bank:critic | 33 | 22 | 7.7M | 2 | 26 |
| curate-drafter | 8 | 39 | 4.1M | 70 | 0 |
| Explore | 14 | 18 | 2.8M | 0 | 0 |
| other (5 types) | 8 | under 12 | 0.8M | 0 | 1 |

There is no planner or review agent type in the data.
Planning ran as `general-purpose` ("Plan B order core RPCs", "Revise plan C round 2").
Review ran as `luna-bank:critic`, `code-reviewer`, or `general-purpose` ("Standards review of diff").

## 2. Heavy re-reading inside subagents

Three subagents spent most of their calls re-reading before acting. All three finished and returned a result [V].

| Agent | Session | Requests | Cache-read tokens | Repeated calls | Shape [V] |
|---|---|---|---|---|---|
| implementer `ad0c1b24` "Plan C Task 3 vtpClient raw NLP" | yenpham `ba30ff51` | 264 | 24.1M | 169 | 8 edits at calls 3-40, then 217 calls re-reading `vtpClient.ts` (119 times) and its test (118 times), last edit at call 257, final report "Task 3 completed". 9 test runs. |
| implementer `a938f641` "Add d-quote and d-recur eval cases" | luna `dc651521` | 213 | 20.3M | 48 | 168 calls before the first edit (call 169); `cases.mjs` read 135 times; 8 edits in the last 17 calls; ends with a commit. |
| curate-drafter `aac4ce7b` "Sonnet redraft run 20261101-120228" | luna `dc651521` | 151 | 15.0M | 68 | 147 Reads, then a Write of `drafts.json`. One log file read 74 times; five other files read 3-6 times. |

Together 9.8M eq, 11.7 percent of the window [M].
What the transcripts do not show: why the agent re-read (the script counts identical arguments, so slightly different offsets are not counted).
The idea that the agent was "trapped" or "had no exit" is not supported: each exited by finishing the task.
[A] The reading agent says the `ad0c1b24` re-reads followed failing vitest runs and a denied `git reset --hard`; not re-checked.

Wider pattern [M]: 30 of 156 subagents read one file more than 5 times; they account for 24.0M eq, 28.6 percent of the window (the three above are inside this).
Read, Grep and Glob are 44 to 78 percent of all tool calls in every worker type (curate-drafter 78, implementer 60, Explore 57).

## 3. Critics and reviews

Critic-type subagents (`luna-bank:critic`, `code-reviewer`): 35 runs, 8.0M eq, 9.5 percent.
Adding subagents with "review" in the description: 41 runs, 8.9M, 10.6 percent [M].

**What the orchestrate skill requires [V, `agent-skills/orchestrate/SKILL.md`].**
- Line 37: a plan gets a `critic` (L, stance reviewer); its `[high]` findings go to one revise call.
- Line 55: review of `origin/main...HEAD` is a step: `code-review` skill for a code diff, `critic` (M) for docs and specs.
- Line 56: "Max 2 rounds, then ask user."
- Line 34: for a decision between options, 2 critics (M + L) only if the user asks.

So the Standards/Spec review pair in `223db982`, `e7984ee4`, `b3faa061` and the plan critic in `dc651521:193` and `5e365a1e:950` follow the skill.
Two reading agents called them "unrequested, violating discussion-mode"; the skill, which is the active flow, requires them.
Whether the skill should override the "critics only on user request" rule is a design question, not a spawn error.
Their cost is small: review-ish subagents were 0.1M of 0.6M in `223db982`, 0.2M of 0.7M in `e7984ee4`, 0.5M of 3.1M in `b3faa061`.

**yenpham `ba30ff51` [V, M].**
- 25 critic-type spawns: 24 `luna-bank:critic` plus 1 `code-reviewer`, 6.3M eq.
- They came in 6 bursts: lines 204-232, 432-444, 608-620, 2106-2118, 2283-2287, 2503-2507.
- The user ordered review twice: `/auto-mode ... review ko còn high thì thực hiện` (line 97) and `chạy review nhiều vòng tới khi ko có high/medium` (line 1947).
  The skill's 2-round cap was overridden by the user's order.
- Eight critics were `opus` (lines 208-232, 432-444), 1.9M eq. At line 510 the user said `sau run này ko dùng opus critic chỉ dùng để review sau khi code xong`; no opus critic was spawned after it. One reading agent called this "ignored the constraint": the constraint came after the opus spawns.
- Plan drafting and revising: 12 `general-purpose` agents named "Plan A..D" and "Revise plan A..D (round 2)", 5.2M eq. Each read its plan file 1 to 4 times (rereadFiles).
- Whether each revise round was caused by a critic finding was not checked.

## 4. Spawns, nesting and duplicated work

**Depth [M].** 143 subagents at depth 1, 11 at depth 2, 2 at depth 3, in 5 sessions: `32c91979`, `5bf178d3`, `dc651521`, `29d278f2`, plus the depth-3 pair in `5bf178d3`.

**Parent to child chains [M, from tool_use ids].**
- `5bf178d3`: `a6506570` -> `a20e92f5` -> (`a581ec24`, `aa33b632`); `a343f5b4` -> `a858cc23`; `a6aac6af` -> `a7906421`; `ac05a3b3` -> `add4e841`. Six of the 12 subagents in that session are children.
- `29d278f2`: `a80aea26` -> (`a7142f78`, `ae4989cd`, `af6ac91a`); `aa175246` -> `ab7a993c`.
- `32c91979`: `a4cf4495` -> (`a49b9dea`, `af54d4a7`).
- `dc651521`: `a22f9924` (curate-drafter) -> `a86a4ccd` (curate-drafter).

**Cost of nesting [M].** The `a80aea26` tree is 0.41M eq in total (children 0.04-0.06M each). One reading agent put it at "~3M tokens"; that is wrong.
**[A]** `a343f5b4` and `ac05a3b3` did 2 and 4 tool calls and delegated their questions; the children's reports were 15-17k characters and mostly condensed by the parent. In `29d278f2` the main thread said the builder's questions were answerable from the repo (`29d278f2.jsonl:1812` [V] shows that text) and the parent re-read the same migrations.

**Research session `5bf178d3`.**
- 12 subagents, 504 tool calls (58 in main), 6.3M of 8.0M eq in subagents [M].
- [A] 23 files were read by more than one agent; Hindsight had 5 agents and 293 tool calls; two batches (lines 111-119 and 725-733) covered the same three repos with different questions ("mechanics" then "derive entities and read paths").
- [A] The session read existing bank notes (lines 61-96) and the sessions `32c91979`, `602431d6`, `28f8f9e7` had researched the same three systems the day before.
  The user's task was a new comparison question (luna's 5 layers against those systems), so some new reading was expected; how much was avoidable was not measured.

**Spawns that did one command [M].**
`ae9d4904` (Explore haiku, 1 tool call, 0.02M eq) and `af749e78` (explore haiku, 1 tool call, 0.04M eq).
The cost is negligible.
`a43db475` (general-purpose, "Assess READY backlog items for dropping") used 20 tool calls, 0.11M eq.

**Curate drafter reruns [V, M].**
At `dc651521:1647-1655` three drafter runs were spawned with no model (default); after the user asked `do model drafter dùng là haiku?` (line 1816) and agreed (`đồng y chạy lại vs sonnet`, line 1825), three Sonnet runs followed (lines 1846-1854).
The three default runs cost 0.5M eq and the comparison agent `ae72c72c` 0.26M, about 0.8M; one reading agent said 3.5M, which is wrong.

## 5. Main-thread behaviour

**Context [M].**
Main-thread context at 25/50/75 percent of requests and max:
- `dc651521`: 101k / 63k / 100k, max 154k.
- `29d278f2`: 89k / 72k / 141k, max 186k.
- `ba30ff51`: 195k / 103k / 135k, max 195k; main cache-read there 54.6M tokens.

`ba30ff51` had 4 `/compact` calls, all typed by the user (lines 983, 1917, 3306, 6117 [V]).
[A] Ballooning causes: raw task-notification payloads, a `cat` of notes and 7 base64 screenshots in `5bf178d3:528-668`, `/loop` poll output in `29d278f2`.
[A] After compaction the user re-asked whether backlog items were closed; the "90 minutes" figure from the reading agent has no basis I could check.

**User corrections [V unless marked].**
- `b3faa061:86` the assistant posted an English table (`Fresh split of the 7-task plan ...`) in a Vietnamese project; the user wrote `bạn nói gì vậy` at line 92; line 98 apologises.
- `ba30ff51:2947` `tôi thấy các chức năng tạo đơn vận vẫn còn?` and `:3279` `tôi thấy ko lỗi gì chỉ có bạn kêu là dead code hay sao?`: the assistant had called code dead that the user saw working.
- `29d278f2:1016` `viettelpost đang chứa thông tin đúng nhất,, bạn cân supabase làm gì ?`: the user rejected a Supabase cache layer main had proposed.
- `213ad7e9`: the same question was sent at lines 13, 97 and 136 (the first in capitals). Why (failed answers, interrupts, resend) was not read.
- `5bf178d3:876` and `:885`: `tại sao context bạn bị phình nhanh? ...` sent twice 23 seconds apart; the second is a rephrase, likely an interrupt and resend. This is the user's own question, not a repeated failure.
- `b599d882:305` a tool result `No such tool available: Grep`: main called a tool that does not exist in this setup.

**Errors dropped after checking.**
- Reading agent said `dc651521:868-869` were Agent spawns with an empty prompt; line 868 is a `TaskStop` with only `task_id` [V].
- Reading agent said the Opus critic `a7feaa00` had "18 duplicate executions via a replay bug"; its 18 tool_use ids are all unique and the script counts 0 repeats [V].

**Thinking.**
Thinking tokens are 381k of 1.71M output tokens, 22 percent [M].
The transcript field `thinkingDurationMs` is zero for almost every session (sums: `da950211` 51 s, `5bf178d3` 17 s) while `ba30ff51` has 80k thinking tokens, so it cannot be used as a duration [M].
No conclusion on "thinks too long" is possible from this data.

## 6. Waiting and stuck time

- `32c91979`, `602431d6`, `28f8f9e7`: about 400 minutes each with 10 to 27 requests; one gap of 335-397 minutes each, then `lưu note` typed in all three at the same minute [A]. User absence, no agent hung.
- `29d278f2`: one 114-minute gap between lines 1812 and 1817 [V]: the assistant reports the builder done, the next event is a user message. User absence.
- One real stall [A, partly V]: `5e365a1e` investigated session `4c787df7`, which died after about 2 hours with 6 background subagents. The text of its diagnosis exists in the transcript (lines 229-233: the Mac cycling Idle Sleep on battery, TCPKeepAlive active). I did not re-run the `pmset` check.

## 7. Patterns that repeat

1. **Re-reading before acting.** 135, 119 and 74 reads of one file in three runs, two projects, two agent types, and 30 of 156 subagents read one file more than 5 times [M]. No brief checked asks for a read limit [not checked: briefs were not read].
2. **Review volume on `ba30ff51`.** 6 bursts, 25 critics, 12 plan agents before the PR; the user ordered "many rounds until no high/medium"; the skill caps at 2 [V].
3. **Parallel agents on the same sources.** `5bf178d3` [M for counts, A for overlap].
4. **Main-thread context from payloads** and `/compact` by the user 4 times in one session [V, A].
5. **User re-asks** after the assistant gave an unreadable or wrong answer: `b3faa061:92`, `ba30ff51:2947/3279`, `29d278f2:1016` [V].

## 8. Not measured

- Wall-clock per subagent (first to last timestamp only).
- Whether main used each subagent's result (sampled by agents).
- Money cost; the weight is relative.
- Quality of the final work (bugs shipped, PR rework).
- Briefs given to the subagents (not read in this audit).
- Why `requestedModel` and served model differ.

## Corrections to the reading agents

The raw reports are in the findings file. Checked and wrong:
- "24 critics spawned without user request" (`ba30ff51`): the user ordered review (lines 97, 1947).
- "Ignored the no-Opus constraint": it came at line 510 after the eight opus spawns; none followed.
- "Critic swarm ~25M tokens": 6.3M eq (25 critics); plan agents 5.2M.
- "Haiku drafter reruns ~3.5M": about 0.8M.
- "Nested tree ~3M": 0.41M.
- "Orchestrator violates discussion-mode by spawning review pairs": the orchestrate skill requires them (lines 37, 55).
- "Empty-prompt Agent spawns at `dc651521:868-869`" and "Opus critic replay bug": see section 5.
- "Loop with no exit": all three finished.
- "51 s think before a Bash call at `da950211:111`": the 51 s is the session sum of a field that is zero elsewhere; line 111 is an attachment.
- "Seven screenshots drove 170k tokens" and "~90 min lost to backlog amnesia": not checked.

## Open questions for the discussion

1. The three heavy re-readers finished the task. Is the cost (11.7 percent of the window) a brief problem (no read limit), a model problem (the served model was not the requested one), or accepted overhead?
2. The orchestrate skill caps review at 2 rounds then asks the user; the user ordered "until no high/medium" and got 6 bursts. Is the order meant to override the cap, and should the cost of a round (about 1M eq per burst here) be shown before another round?
3. Should the critic rounds in plan stage use one model, given the first two bursts ran sonnet and opus on every plan?
4. For research: should a session that read the bank notes set a limit on subagents per source, or is a second batch with a new question acceptable?
5. Do you want nested spawns (agents spawning agents, 13 of 156) prevented, or left as is? In `5bf178d3` half of the subagents were children.
6. Context from notification payloads and the 4 manual `/compact` calls: guard, skill line, or habit?
7. Is `requestedModel: tier-2` served as `gemini-3.8-flash-n` expected on your setup?
8. Which cost matters most: tokens, wall-clock, or your attention (re-asks)?
