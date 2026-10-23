# Log capture audit: sessions, log/transcript pairs, open PRs (2026-10-22)

Source: audit session 2026-10-22 (~04:30-07:15), 9 background subagents (6 audits, 3 PR verifications), transcripts read with the jq flatten recipes in bank knowledge `claude-code-transcript-extract` and `opencode-session-extract`.
Backlog item: `log-capture-audit-false-stubs-stale-logs-unique-stub-content`.
Goal of the next session: pick up section 5 (gap list) in the given priority order.

## 1. Four large sessions audited

Question: does the log capture enough for knowledge, rules, work - so a curator never needs the transcript?

| session | work | log | knowledge | rules | work-log |
|---|---|---|---|---|---|
| f19e3fb2 | log-curate-quality, PR #77 | 0610-log-curate-quality.md | adequate | adequate | good |
| 14a6fda2 | bank search, PR #75 | 0500-bank-search.md | partial | NOT captured | partial |
| 690dd8f2 | memory triggers, PR #76 | 0609-memory-triggers.md | partial | adequate | partial |
| a65e05bf | episodic-memory build, PR #78 | 0730-episodic-memory-build.md | adequate | adequate | good |

Key findings per session:

- f19e3fb2: high quality by design (this session built the capture improvements itself). Minor gaps: Q1-Q7 decision table lives only in the unmerged proposal; 5 of 6 commit hashes absent (PR link mitigates); user approval quote not recorded.
- 14a6fda2: the log was written at 02:39Z, the session ran until 06:22Z and got trapped in a /goal stop-hook loop from 02:46Z; the tail (02:33-04:22Z) is missing entirely. Lost items:
  - user correction "tôi ko kêu chạy curate" (the agent self-ran curate from a goal condition; recorded nowhere - exactly rules material);
  - durable fact: `bank sync` skips dirty tracked files, so the bank must be pushed by direct git;
  - work events d45aa29 (in PR) and the 13-stub delete/restore (bank repo commit 35f4c07) are not in the log.
- 690dd8f2: log written at PR creation (04:09Z), session ended by double user interrupt at ~06:57Z; final 20 minutes missing. Lost items: final A/B numbers (25/30 -> 30/30 both models, write-1 0/10 -> 10/10); read triggers proven useless over 80 runs; haiku judge-with-tools bug. Critical: user ordered a revert, agent was interrupted mid-revert - see PR #76 below.
- a65e05bf: log written by a dedicated subagent (mtime 06:53) - good coverage. Gaps: 3 spec deviations unlogged (recent exit 2 on no bank; ~420 vs 400-char cap - since fixed in 07002bd; snapshot logs use commit date not `closed:` in the context line); first merge attempt rejected then re-approved "có" absent from Failures; filename says 0730 but was created 06:53 (filename=creation-time convention broken).

## 2. Named log <-> transcript mapping (11 logs)

All 11 transcripts found, none deleted. Self-sufficient for a curator: 1008, 1049, 1500, 2124, 0610, 0630. Need transcript re-read: 2021, 2050, 2310, 0500, 0609.

- 1008-backlog-cleanup-test-filter -> 1040355b (3 small gaps)
- 1049-git-guard-coauthor -> eb9a2dc7 (2 small gaps)
- 1500-context-budget -> 9ed5fe98 (filename time wrong: born 23:03)
- 2021-backlog-release -> 9284945e (log says 5 stale refs, transcript says 4)
- 2050-bank-check-stale-refs -> c0c33be5 (PR #72 missing; source-only change misattributed to PR #71)
- 2124-vc-memory-research -> a048a8ae (353-line claim unverifiable: 322 then 365)
- 2310-vc-memory-and-bank-search -> c861dd71 (context-budget + jet-vc-onboarding items, virtualcolleague note missing)
- 0500-bank-search -> 14a6fda2 (3 major gaps, see above)
- 0609-memory-triggers -> 690dd8f2 (5 gaps, see above)
- 0610-log-curate-quality -> f19e3fb2 (2 small gaps)
- 0630-episodic-memory -> 638339cd (ok when read together with 0730-episodic-memory-build / a65e05bf)

Ambiguity: 40c6bbdd is a dead fork copy of c861dd71 (identical first record) - the exact trap the bank-search handoff fell into. Pick by "continues past 21:53Z".

Common cause of the two big gaps (0500, 0609): log written mid-session, then the session continued 1.5-2h.
Cheap curator check: compare log birth time vs transcript last-record time.

## 3. Stub triage (16 stubs)

0 transcripts missing. 4 NOISE (deletable, nothing lost): 4e0ea35b, 765f5d87, d46c2bc9, 92aeec7d.
9 WORK already captured elsewhere (stub deletable): 9ed5fe98, 40c6bbdd, c861dd71, 599a7f2c, c0627fb3, 2ca6c26f, OvwE3jRG.
5 WORK with unique content recorded nowhere else - backfill before /curate deletes them:

- 91df744a: user decision "giữ archify skill + html, overview cho human" - no log/proposal anywhere.
- 1f2cb2d4: 5 ways to load opencode rules besides AGENTS.md - bank has only a fragment (opencode-v2.md:23).
- 76afde5f: engram verdict - don't switch, adopt 3 ideas; Go binary 4 layers, 1 SKILL.md ~1.9k tokens.
- 19ff7cec: claim release needed `--force` though the branch exists; tool docs say --force is for lost branches.
- 39dfcb49: the "drop" of improve-sweep-leftovers was a release only - the item file is still in the backlog dir.

PR #77's new stub format covers 39dfcb49 + 19ff7cec (bank writes lines) but not the other three (it quotes only turn 1 and post-interrupt prompts, never assistant text).

## 4. Open PR verification (2026-10-22 ~07:00 refs)

PR #75 (bank-search, origin head d45aa29, 11 commits):
- Abstention (sem-only hits when no answer in bank): documented-accepted in proposal (~line 32).
- Syllable-drop tradeoff: documented-accepted (proposal ~line 73; search.mjs:39,44 unchanged).
- rules/ not indexed: OPEN (search.mjs:59-60, knowledge/ only).
- serve.mjs symlink test for the new inside-root walk(): NOT resolved (serve.test.mjs untouched in range).
- d45aa29 in PR: resolved. 35f4c07 is a bank-repo commit, correctly absent from the PR.

PR #76 (memory-triggers, origin head 669bff2, 5 commits - NOTHING pushed since the audit):
- Remote protocol.md line 5 still ships the expanded read triggers the user ordered reverted.
- Revert b328860, read-3/4 commit 1c6f4e6, judge fix ca69a9a (eval/run.mjs:107 `--tools ''`) all sit unpushed in .worktrees/community-memory-skills.
- PR body and bank log 0609 still carry stale A/B numbers and "kept because they are cheap".
- Stale Open item (INDEX-wording mismatch) was answered post-log with "no effect".
This is the most urgent item: merging as-is ships a change its author proved worthless over 80 runs.

PR #77 (log-curate-quality, origin 3660e55):
- Its own claims verified live: stub body fields, late/old-format rescan, closed stubs never "fresh", bank check warns.
- FOUR audit gaps NOT covered (details in section 5 items 1-4).

PR #78 (episodic-memory, origin 07002bd):
- 400-char cap: fixed in code (recentLine headroom, per-project 5-slug limit) and logged.
- exit 2 on no bank and commit-date-vs-`closed:` in the context line: kept in code (bank.mjs ~:990, :463-466, rationale only a code comment at :438) - deserve one line each in proposal/log.
- Stale handoff file: ~/bank/work/luna-bank-framework/handoff/episodic-memory.md (mtime 06:30) still pre-build state; refresh or remove.

## 5. Feature gaps and priorities (the pickup list)

Group 1 - log capture pipeline:

1. False-stub bug (fix inside PR #77 branch before merge): the SessionEnd stub writer's heading fallback takes the first non-empty line and requires length >= 8 (branch bin/bank.mjs:615-616), so a subagent-written log starting with `---` frontmatter is invisible; Agent/Task calls are not scanned (:583-586). Reproduced live on a65e05bf's real transcript + real 0730 log: the branch still writes a "session left no log" stub.
2. Stale-log detection: no mechanism compares log birth vs transcript last record; the rescan in PR #77 (bank.mjs:192-198) fires only on stubs. Root cause of the 0500/0609 tails being lost.
3. Log update on abnormal end: stop-hook /goal loops and user interrupts block the final log update, and the stub logic cannot fire because a log exists.
4. Fork-transcript guard: no disambiguation for dead fork copies (40c6bbdd vs c861dd71).

Group 2 - content loss:

5. Stub content: new format never captures assistant text or mid-session user turns, so 3 of the 5 unique stubs (91df744a, 1f2cb2d4, 76afde5f) still lose their content at /curate.
6. Backfill-before-delete: /curate deletes stubs by noise rules with no "this content exists nowhere else" protection.

Group 3 - tooling:

7. `bank sync` skips dirty tracked files (manual git push workaround) - 14a6fda2.
8. `bank search` does not index rules/ - search.mjs:59-60; plus serve.mjs walk() symlink test.

Recommended order: item 1 (smallest, proven repro, lands with PR #77) -> PR #76 push + body fix (hygiene, prevents a wrong merge) -> items 5+6 (time-boxed: /curate will delete the 5 stubs) -> item 2 (highest-value feature) -> items 3, 4, 7, 8 (later).

Sequencing warning: do NOT run /curate on luna-bank-framework until items 5+6 (backfill) are done - 5 stubs hold unique content.

## 6. Evidence locations

- Transcripts persist under /Users/than.an/.claude/projects/-Users-than-an-workspace-luna-bank-framework/<session>.jsonl (+ <session>/subagents/).
- Bank logs/stubs: /Users/than.an/bank/work/luna-bank-framework/log/.
- Subagent audit reports (TEMP, may be cleaned): /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/opencode/audit-{f19e3fb2,690dd8f2,14a6fda2,a65e05bf}.md, audit-named-logs.md, audit-stubs.md, verify-pr76.md, verify-pr77.md, verify-pr75-pr78.md. All durable facts from them are inlined above.
