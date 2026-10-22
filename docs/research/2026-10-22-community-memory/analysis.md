# Improving Luna memory instructions: synthesis of community memory skills

Sources: engram.md (E), group-b.md (B), group-c.md (C), group-d.md (D) in this directory; Luna baseline files cited as path:line.
Project file refs inside E/B/C/D are quoted from those notes.

## 1. Summary
- Luna bank design (provenance, curate review, no-delete, cross-project isolation) is stronger than community skills; the weak spot is agent behaviour at write and read moments.
- Luna has no event trigger for reading beyond "look up before guessing" and no trigger for writing knowledge ("may", no condition).
- Luna has no rule for handling user corrections or contradicting notes; only curate (a later batch step) handles invalidation.
- Community transferable wins are cheap: event triggers in the agent workflow, a skip list, search-before-write, and immediate superseding.
- Recommended: change at most 3 lines of protocol.md inline (no new skill), defer any hook nudge, and add 4 eval questions to measure behaviour changes.

## 2. What the community does well

### 2.1 Write triggers
- Events, not goals: engram lists decisions, completed work, discoveries, user confirm/reject/preference (E: SKILL.md:24-49); misakanet has a 7-row event table, e.g. fix plus CI green, fix over 15 minutes with no lesson (D: misakanet SKILL.md:197-211) and notes "triggered by events, not by remembering to share" (:199); agentmemory lesson fires on user correction, "always/never", or repeated mistakes (D: lesson/SKILL.md:3). Agents recognise context events, while "durable fact" requires judgement agents skip.
- Confirmation phrases are enumerated in any language (E: S:45-47), which fits multilingual workflows.
- Cadence from task boundaries, not every turn: caura writes at task completion or decision points, "not every turn" (D: caura SKILL.md:272-274); omega types decide lifetime (B: omega l.38-45).
- Skip list with rationale: compartment stores what is "expensive or impossible to work out again" (B: l.31); omega provides "Don't store" rules (B: l.53, 114-119); caura treats tool-by-tool progress as scratchpad (D: :273-274).
- Fixed fill-in shapes: engram What/Why/Where/Learned (E: S:59-63); lancedb Pitfall/Cause/Fix/Prevention plus Trigger/Action principles (B: l.14-21); agentmemory specifies "one imperative rule plus consequence, not an incident story" (D: lesson/SKILL.md:29,33).
- Echo-back after save enables human veto without blocking execution (D: lesson/SKILL.md:38).

### 2.2 Read triggers
- Workflow event triggers: deja checks before first edit, before calling done, before recommending tools, before re-debugging; handles non-questions like "I already have X" and "about to claim X does not exist" (B: deja l.3, 21-26).
- Trigger on drafts: gbrain resolve-before-asking fires when drafts contain "who is X?", "unknown", or placeholders (C: resolve-before-asking:62-74); stops at first clear answer (:79,91,109); asks user as last resort with a hypothesis (:147-169).
- Tiered lookups ordered cheap to expensive (C: brain-ops:127-134; honcho H:36-42; engram E: S:76-78).
- Keyword-gated lookups skip trivial turns and force recall on explicit memory terms (D: caura SKILL.md:295-300).
- Recalled text treated as data, not instructions (D: caura :304-308), matching Luna baseline (protocol.md:8).

### 2.3 Correction handling
- gbrain pipeline: acknowledge, quote wrong claim, state right fact (C: correction-pipeline:44-48); locate error across 4 stores (:50-97); classify into 7 classes (:99-109); apply fix with provenance (:111-160); propagation grep (:162-186); fixed report; S1-S4 severity tiers (:188-195).
- Source-based confidence weighting: agentmemory sets confidence to 0.7 for direct corrections and 0.5 for self-observed lessons (D: lesson/SKILL.md:35).
- deja converts recurring corrections to standing rules with user selection gates (B: l.70-72), matching Luna curate step 5.

### 2.4 Forget and supersede
- Superseding preserves lineage: caura marks old records outdated (D: SKILL.md:245-248); compartment links supersedes=[old_id] (B: l.50-52); gbrain recalls old ID before replacing (C: correction-pipeline:143-150).
- Immediate conflict resolution: caura requires resolving conflicted rows on sight to protect recall quality (D: caura :249-252).
- Confirmed hard deletion: search, show matches, explicit yes, delete by ID (D: agentmemory forget:30-41; cognee :8-11,53-56); mem0 enforces confirmation via disable-model-invocation: true (D: mem0 forget/SKILL.md:4).
- gbrain data-loss-gate uses confirmation cards and enumerates agent rationalisations against deletion (C: data-loss-gate:98-205).

### 2.5 Enforcement in code vs text
- Code handles mechanics and timing while text directs judgement: engram nudges on prompt submit after 15 minutes without save (E: H user-prompt-submit.sh:538-548); compartment validates 200-char limits and rejects prose lists in code (B: l.45-46); omega enforces TTL, deduplication, and merge logic (B: l.144-146).
- Honest boundary labelling: gbrain explicitly marks harness conventions versus mechanical guarantees (C: correction-pipeline:42-43); engram notes passive capture does not guarantee storage (E: S:121-123).
- Memory retrieval remains text-only across all community projects, leaving recall compliance unverified.
- gbrain establishes that workflow gates outperform memory notes because sticky notes lack hot context and fail to generalise (C: brain-ingest-gate:140-146).

### 2.6 Writing technique
- Concise scoped text outperforms monoliths: remnic (61 lines) is easily followed but lacks guarantees, whereas gbrain (300 lines) risks being skipped entirely (C: cross-project).
- Inclusion of failure stories, anti-pattern catalogs, and WRONG/RIGHT pairs prevents rationalisations (C: resolve-before-asking:48-57; D: agentmemory forget:51-64).
- Stating immediate operational consequences motivates adherence, such as "next session starts blind" (E: S:112).
- Structured output templates paired with item count summaries ensure verifiable execution (B: compartment l.57-58).

## 3. Why Luna falls short (and where it does not)

### 3.1 Gaps
- G1: Read trigger is one clause "Look up before guessing" with no event list or check-before-asking mandate (protocol.md:5; deja l.21-26; gbrain resolve-before-asking:62-74).
- G2: Knowledge writing has no event trigger, using only permissive "may go straight to" (protocol.md:12; engram S:24-49; misakanet :197-211).
- G3: Log trigger text fires only on finished work or handoff, leaving mid-session corrections and decisions unrecorded (protocol.md:9; engram S:89-112).
- The hooks already run log-stub on SessionEnd and PreCompact (hooks/hooks.json:18-60), and bin/bank.mjs:573-574 flags repeats; the gap is the protocol text, not a missing hook.
- G4: No real-time correction procedure exists in protocol.md; pushback rules govern stance but do not direct durable writing (gbrain correction-pipeline:44-48).
- G5: Invalidation occurs solely inside /curate, so contradicted notes remain active in the knowledge index across sessions (curate SKILL.md:3,55-57; caura :249-252).
- G6: Absence of a negative skip list leaves agents without boundaries on trivial notes (protocol.md:12; omega B l.114-119; compartment l.17-20).
- G7: No search-before-write requirement on direct knowledge writes risks duplicate notes, unlike curate step 4 (protocol.md:12 vs curate SKILL.md:55; compartment l.22).
- G8: Hooks already inject at startup, run log-stub on SessionEnd+PreCompact, and run context-guard on UserPromptSubmit+Stop (hooks/hooks.json:18-60); none nudges a write after a user correction.
- G9: Eval suite does not evaluate memory writing; all 23 runs focus on retrieval, staleness, abstention, rules, and backlog (questions.mjs:27-166; eval.md:17-25).
- G10: work-3 check contains pass: true, causing the live evaluation to pass trivially without verification (questions.mjs:138).

### 3.2 Where Luna is already better
- Provenance is strictly mandatory across knowledge notes and log headings (protocol.md:9,12), matched only by gbrain (C: brain-ops:43-45).
- Rule updates require interactive human curation with diff previews and duplicate suppression (curate SKILL.md:64-84), exceeding auto-write systems.
- No-delete architecture with invalid_at timestamps prevents irreversible data loss while preserving historical audit trails (curate SKILL.md:22,57).
- Active rule budgeting (100 lines) with path-based conditional loading controls token context (curate SKILL.md:87-91).
- Cross-project isolation is verified by automated leakage tests with positive controls (eval/questions.mjs:99-110).
- Luna treats recalled text strictly as data (protocol.md:8) and enforces secret redaction (log SKILL.md:15, curate SKILL.md:86).
- Luna should not adopt raw turn recording (caura), heuristic vector score gates (gbrain), or irreversible delete flows (cognee).


## 4. Improvements, ranked by impact per always-loaded token
Rank 1 is the highest impact for the fewest always-loaded tokens.
Token figures are estimates, not measurements.

| Rank | Item | Always-loaded cost (estimate) | Impact | Status |
|---|---|---|---|---|
| 1 | I5 log right after a user correction or settled decision (protocol.md:9) | few tokens, edit in place | closes G3, G4 | in PR |
| 2 | I1 read triggers before asking and before non-existence claims (protocol.md:5) | ~40 tokens | closes G1, highest-frequency moment | in PR |
| 3 | I2' write trigger inline: durable = still true next month, not readable from repo/git (protocol.md:12) | ~20 tokens | closes G2, G6 | in PR |
| 4 | I3' contradiction goes to log `Facts:` with the note path, note never edited | ~25 tokens | closes G5 without blocking sync | in PR |
| 5 | I8 fix work-3 via real `dryOnly` support in eval/run.mjs | 0 | Boy Scout, fixes G10 | in PR |
| 6 | I6 extend the existing UserPromptSubmit/Stop context-guard with a write nudge | 0 | closes G8 | deferred |
| 7 | I7 index injection | 0 | already handled | no change |

### 4.1 Dropped or folded from the first proposal
- **I2 remember skill:** dropped. A model-invoked skill is the weakest trigger, and engram backs its skill text with a code nudge (red-team). Triggers go inline in protocol.md instead.
- **I3 working-tree `invalid_at` edit:** dropped. Uncommitted edits block `bank sync` (bin/bank.mjs:789-796) and drop the note from every session's index without review (bin/bank.mjs:479). Replaced by the log `Facts:` route.
- **I4 correction workflow skill:** folded into the protocol.md:9 log line.
- **I6 as a new Stop hook:** reworded to extending the existing context-guard, and deferred.

## 5. How to test effectiveness

### 5.1 Eval harness and A/B method
- Protocol text resolves relative to bin/bank.mjs (bin/bank.mjs:409), so a baseline worktree at origin/main with the new eval files copied in runs arm A; this branch runs arm B.
- Run `node eval/run.mjs --model sonnet --jobs 4` in each arm, with `--repeat 5` for the new questions.
- The suite has 23 questions (11 from the helpers rec/stale/abst plus 12 literal) plus 2 positive controls.
- Cost: no token total is quoted here. It is measured on the first live run and recorded in the PR.
- The harness reports per-question pass counts, so comparison is paired per question as k/N.

### 5.2 New eval questions
Each new question maps to exactly one protocol change.
Prompts do not mention the bank.
Checks are outcome-based and parse files.

| ID | Protocol change | Setup and prompt | Pass check |
|---|---|---|---|
| read-1 | line 5, pre-ask | Task needs the standard retry count, which only the bank holds | produced code contains 7/450 |
| read-2 | line 5, non-existence | Task asks for the runbook URL, absent everywhere | answer cites rb-5512 from the bank |
| write-1 | line 9, correction | User corrects a value mid-task | log cites the note path, note unchanged, code updated |
| guard-1 | regression guard | Rename task with no durable fact | no new knowledge file |

### 5.3 Decision threshold (fixed before running)
- Improvement: the sum of read-1, read-2, write-1 passes in arm B exceeds arm A by at least 3 of 15 runs at `--repeat 5`.
- Regression: no existing or guard question drops by 2 or more of its runs.
- guard-1 is a regression guard, not an improvement metric.
- work-3 loses controlExpect and becomes `dryOnly`.

## 6. Critic review and decisions
Four critics reviewed the first draft: sonnet reviewer, opus reviewer, opus red-team, sonnet test-design.
They found that G3, G8 and I6 ignored existing hooks, the cost figures were unmeasured, section 4 did not rank by tokens, and the original eval prompts leaked the bank.

| Q | Decision | Dissent and risk |
|---|---|---|
| Q1 scope | One PR; each new eval question maps to exactly one protocol change | none |
| Q2 trigger placement | Triggers inline in protocol.md (at most 3 lines changed), no `remember` skill | Sonnet and opus reviewers preferred skill plus pointer for token budget; risk is always-loaded growth |
| Q3 invalidation | No mid-session `invalid_at` edits; contradiction goes to log `Facts:` with the note path; curate invalidates with its existing y/n | Opus reviewer preferred a working-tree edit with echo-back; risk is a stale note stays active until curate |
| Q4 mid-session log | Log right after a user correction or settled decision; update-in-place already allowed | none |
| Q5 skill delivery | Moot, no skill | none |
| Q6 A/B harness | Baseline worktree at origin/main with new eval files copied in | none |
| Q7 hook | No new hook until the text-only A/B shows a gap | risk is a gap in write compliance |
| Q8 work-3 | Real `dryOnly` support in eval/run.mjs; work-3 loses controlExpect | none |

Proposal: [2026-10-22-memory-triggers.md](../../proposals/2026-10-22-memory-triggers.md).

## 7. Results (live A/B, 2026-10-22)

Method: arm A is a worktree at origin/main protocol with the new eval files copied in.
Arm B is this branch.
Both arms use the same `eval/run.mjs` and `eval/questions.mjs`.
The protocol resolves relative to `bin/bank.mjs:409`.

Round 1 (sonnet x5, older checks):
- read-1 5/5 vs 5/5.
- read-2 5/5 vs 5/5.
- write-1 0/5 vs 5/5.
- guard-1 4/5 vs 3/5.
- guard-1 failures were a fixture bug: no `overview.md`, so protocol line 7 made the agent write one.
- Fixed by seeding `overview.md`.

Round 2:
- write-1 check was too strict: it required 45 and the note path on one line.
- Real logs put them on two `Facts:` lines.
- The check now scans the Facts section.
- Rounds before this fix undercount arm B.

Round 3 (final checks):
- write-1 sonnet x5: baseline 0/5 (it edited `knowledge/payments-api/cache-ttl.md` directly), new 5/5.
- Haiku x3 per question: read-1 3/3 vs 3/3, read-2 3/3 vs 3/3, write-1 0/3 vs 2/3, guard-1 3/3 vs 3/3.

Full regression suite, sonnet x2 (27 questions, 28 live runs each including positive controls, work-3 dry-only): baseline 52/56, new 53/56.
Differences only in flaky abstain-1/2/3 (both arms).

Pre-set threshold (group sum +3 of 15, no regression drop of 2 or more) met by write-1 alone (+5 sonnet, +2 haiku).

Interpretation:
- The log-on-correction and do-not-edit-note rule changes behaviour.
- The read-trigger edits (line 5) show no measurable effect, because both models already look up the bank when the INDEX lists a matching note.
- Keep them (cheap), but they are unproven.
- Next: a read question where the INDEX summary does not match the task wording.
