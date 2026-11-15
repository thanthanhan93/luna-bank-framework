# Session-start `works` injection: keep, drop or fetch on demand

Goal (user, 2026-11-08): "tôi muốn đánh giá việc bỏ vào context đầu session đáng ko hay nên bỏ hay để agent tự gọi hàm để dùng" - about the `works` block (claimed item, uncurated count, open backlog, cleanup, 10 recent sessions with Intent; 4332 chars in luna-bank-framework; fires on startup|resume|clear|compact).

## Report 1: consumers and rationale (researcher, sonnet)

ANSWER: Consumers of `works` are mostly implicit: the agent reads claimed-item state, backlog and cleanup lines from it. No guard or hook parses it. I found no measured eval showing it helps. Dropping it would not break code. It would cost the resume/handoff pickup of the claimed item, and the orchestrator-style opening in `open-with-current-state.md`. `bank context off works` already exists as the toggle.

FINDINGS:
- Producer: `worksOutput` builds claimed item (full body, done lines dropped), uncurated count, backlog (max 30), cleanup (max 10), then `recentLine` - `bin/feature/context.mjs:60-86`, caps at `:17`.
- Size: `node bin/bank.mjs context works | wc -c` = 4332. Spec cap 10,000, warn at 9,000 - `docs/spec/memory/adapters.md:25`.
- Injection per CLI: Claude Code SessionStart hook (`hooks/hooks.json:30`; startup, clear, compact, resume per `docs/spec/memory/adapters.md:34`); opencode system prompt, cached (`adapters/opencode/bank.js:75-76`); pi once per session (`docs/spec/memory/adapters.md:86`).
- Claimed item: the agent sees its own claim and Todo without a call. Consumers: `protocol/protocol.md:64` (update the Todo on the claimed item); `agent-skills/user-invoked/handoff/SKILL.md:12`, `protocol/handoff.md:3` (read the file, do not need `works`). On demand: Read `work/<project>/backlog/<id>.md`. If removed: after /clear, compact or resume the agent loses which item it holds until it reads the file (inferred).
- Uncurated count: `README.md:132` "The agent never asks to run curate on its own": a nudge for the user; no agent consumer; no other command prints it. If removed, the user loses the nudge (inferred).
- Backlog list and cleanup: consumer `rules/global/open-with-current-state.md:6` (report work in flight at session start). `bank backlog list` replaces the list; no standalone command confirmed for cleanup lines. If removed, the opening report needs one extra call.
- Recent sessions: `bank recent` replaces it (7622 chars default, larger than the 10-log block, `README.md:60`). If removed, the agent loses the pointer to what just ran; matters after /clear and compact.
- Rationale: commits `c217d1f` (2026-11-01, "context works carries backlog, nudge and recent") and `c21bafa` ("claimed item in full, isolated cleanup"): structural refactors; no ADR, proposal or measurement records a why.
- Eval: `eval/README.md:7` wires `context works` into the fixture SessionStart hook; `--no-bank` is the control; no result isolates `works`.

UNVERIFIED: whether `bank backlog list` (381 chars) printed real output or usage; eval result files not searched; bank work docs and `bank search` not queried.

## Report 2: transcript usage (researcher, sonnet; script /tmp/works-usage/a.py)

ANSWER: Over the last 14 days the block was used in about 1 in 4 sessions, at about 5.2k chars per session; 704,783 chars across 136 sessions. Read on "what's the backlog" turns; mostly dead weight otherwise.

FINDINGS:
- Sessions and injections: 284 main files in 14 days, 136 contain a works block. Injections: startup 120, compact 37, clear 16, resume 9 (182 total); 27 sessions have more than one.
- Size: total 704,783 chars, mean 5,182 per session; max 12,556 (`925d1977`, startup plus 3 compacts).
- Mean first user message 111 chars (block about 47x the user's text); share of the full first-turn prompt not measured.
- Use signal: 31 of 136 sessions (23%) mention, in the first 6 assistant messages or tool inputs, a backlog id from the block absent from the user's first message. Heuristic: first 30 chars of a backlog slug. False positives: slug may come from rules, protocol or a file read (likely for `f4c9ff85` "hi" and `28f8f9e7` "tìm hiểu plugin agentmemory xem"). False negatives: paraphrases; cleanup lines and recent-session slugs ignored.
- Duplicate fetch: only 3 sessions ran `bank recent`, `bank backlog` or `bank context` early: the agent answers from the block, so on-demand would add a tool call.
- Backlog-ish first message: 25 of 136 (18%) by a loose regex; about 82% unrelated (estimate).
- Examples of use: `f637228b` ("backlog còn gì ko"), `e0401d30` ("tình hình công việc sao"), `b09fefab` ("backlog hiện tại") answered from the block with no fetch.
- Re-injection: 20% of sessions re-inject at compact, clear or resume; each adds its chars as new uncached input (inferred, no billing measured).

UNVERIFIED: action rates after the uncurated-count and cleanup lines (/curate, worktree remove, backlog done) not counted.

## Report 3: external evidence (researcher, sonnet)

ANSWER: No primary source measures session-start preload of task state against just-in-time fetch for coding agents. Vendor guidance and general evidence point to a hybrid: preload a small pointer index, fetch detail on demand. A 4.3k-char block is small, so the cost is low; its value depends on how often the agent acts on it.

FINDINGS:
- Anthropic: "retrieving some data up front for speed, and pursuing further autonomous exploration at its discretion" - https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents (vendor guidance).
- Claude Code memory: `MEMORY.md` index (200 lines / 25KB) loads every session, topic files on demand; files over 200 lines "reduce adherence" - https://code.claude.com/docs/en/memory (vendor guidance).
- Cline memory bank: reads all 6 files incl. `activeContext.md`, `progress.md` at every task start; names staleness as the risk - https://docs.cline.bot/prompting/cline-memory-bank (vendor guidance).
- Chroma context rot: performance degrades with input length; distractors lower accuracy - https://www.trychroma.com/research/context-rot (measured, at far larger sizes than 4.3k chars).
- Lost in the middle: mid-context info used worst - https://arxiv.org/abs/2307.03172 (measured).
- Mem2ActBench: no retrieval F1 10.0, best passive retriever 30.7, oracle 53.8; retrieval miss the largest error - https://arxiv.org/html/2601.19935 (measured; not a tool-skip rate).
- Letta: "knowing when and how to call it" is the key skill; a weaker model needed a rule to start with search - https://www.letta.com/blog/benchmarking-ai-agent-memory/ (vendor, self-reported). No benchmark of un-invoked retrieval found.

CONDITIONS (inferred): preload favoured when small, used in most sessions, the agent cannot know to ask (open items, stale worktrees exist), stable index. Just-in-time favoured when large, rarely used, stale-prone (recent session titles), or the agent already knows to ask. Hybrid: one line per category plus a command for detail, and a rule naming when to run it.

UNVERIFIED: Cursor, OpenAI AGENTS.md, mem0, Devin docs, SessionStart hook docs not opened.

## Report 4: recent and cleanup part use (researcher, sonnet; script /tmp/works-usage/b.py)

- Size per part, mean chars over 182 injections: backlog 2283 (170 injections), recent 1743 (154), cleanup 1413 (14), uncurated line 89, claimed 92 (12).
- Recent part: 17 of 136 sessions mention a recent-only slug in the first 6 assistant messages; about 9 are real use, nearly all answering a status question ("what's going on") under `open-with-current-state.md`, which `bank recent` can serve; about 6 are coincidence (log filename from `ls` or user context). After /clear or compact: 2 of 38 hit, 1 real (status summary, `023ffaa4`); no case of an agent resuming the previous session's work from the recent part.
- Cleanup part: 11 sessions had cleanup lines; at most 4 ran a cleanup action, likely 1 targeted a listed item.
- Uncurated line: present in every injection, no control; /curate run rate UNVERIFIED.

## Decision

Winner: drop the recent-sessions part from `works` (mean 1743 chars, about 45% of the block); keep claimed item, uncurated count, backlog list and cleanup lines on all matchers. The agent runs `bank recent` when asked about activity or task state, as `protocol/protocol.md:54` already orders. Both thinkers (sonnet, opus) picked the per-part split with the recent part moved on demand; Report 4 confirms the reversal condition did not hold (no pickup of previous work from it; real use only on status turns).

Disagreement: sonnet also limited backlog and cleanup to `startup`; opus kept them on all matchers. Took opus's (smaller change): matcher split touches `hooks/hooks.json` entries shared with `rules` and `skills`, resume is 9 of 182 injections, and the claimed item must survive /clear and compact.

Rejected:
- Keep as is: the recent part duplicates `bank recent`, which the protocol names, and is used in about 7% of sessions.
- Drop the whole block: loses the claimed item after /clear and compact, the user's curate nudge, and cleanup lines the agent cannot know to ask for; backlog list is answered from the block in status sessions with no fetch.
- One summary line per category: drops intents the open-with-current-state report groups by.
- Inject on `startup` only: loses the claimed item after compact; marginal saving.
- Drop cleanup lines too: present in only 14 of 182 injections, so small total cost; kept.
