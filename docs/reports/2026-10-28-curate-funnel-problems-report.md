# Curate funnel problems (run 20261028-053924) - analysis; redesign DECIDED 2026-10-28

Date: 2026-10-28. Session: analysis on main, then the decisions below were made and the cleanup executed (A, D1, pipeline redesign, E3 lite, 1B). Feeds backlog item `curate-funnel-too-wide-189-claims-89-gate-drops-32-of-33-dra`. Companion log: `work/luna-bank-framework/log/2026-10-28-0956-curate-funnel-problems.md`; prior shallow pass: `log/2026-10-28-0731-curate-funnel-analysis.md`.

Headline: run cost $8.6377 (parent cost-state) produced 1 approved rule; 13 knowledge notes were written with no review. Problems grouped A-E below, each with the owning entity (bank protocol / curate workflow / curate agent).

## Data sources

- Staging: `/Users/than.an/bank/.cache/curate/20261028-053924-luna-bank-framework/` (batch-1..10.{json,prompt.md}, drops.json, dedup-{in-,}{fact,lesson,todo}.json, drafts.json, apply.json, units.json, writer/ 21 reports).
- Subagent transcripts: `~/.claude/projects/-Users-than-an-workspace-luna-bank-framework/e853f3cc.../` + `subagents/` (37 agents).
- Analysis scripts (temp, reusable): claim-sections.mjs, section-outcomes.mjs, trace-unit.mjs in `/private/var/folders/.../T/opencode/`.

## A. Gate-1 drops: 89/189 claims, root = whole-file loading, NOT wide-capture

Prep loads the ENTIRE log + stub, line-numbered (`unitText`, `bin/curate-lib.mjs:41-43`); the extractor must then label every point and drops state itself.

Claims and outcomes by source section (script over batch jsons):

| Section | Claims | Kept | Drop rate | Feeds |
|---|---|---|---|---|
| Lessons: | 39 | 36 | 8% | rules (92% kept - wide-capture, log.md `## Lessons`, works as designed) |
| Failures: | 24 | 21 | 12% | rules/notes (user corrections live here, log.md:7) |
| Facts: | 51 | 32 | 37% | notes (drops ~= in-repo filter working) |
| Open: | 21 | 4 | 81% | todos ONLY (4 legit groups: 3 merged, 1 new item) |
| Done: | 17 | 3 | 82% | nothing of value |
| Stub sections | 37 | 4 | 89% | 1 note + 2 false negatives |

- 72% of the 89 drops come from `Open:` + `Done:` + stub sections - sections the protocol itself marks transient (`protocol/log.md:6,10`).
- 2 false negatives: durable opencode model-ID behaviour (stub 2026-10-27-0746-stub-zgL2Ufd6.md, signals section) and a user-profile fact (stub 2026-10-27-1931-stub-42975ebb.md).
- Slicing data: drop `Done:` (zero loss), keep `Open:` todo-label-only, keep stub `signals:`-only, drop stub user-excerpts/counters (30 noise claims).

## B. Declines: 32/33 drafts, no learning signal

- 20/32 duplicate an existing rule/protocol/skill (e.g. `backlog-item-must-carry-intent` vs `protocol/backlog.md`); the dedup stage never compares drafts against existing rules/protocol/skills, and the drafter has no worth-gate.
- 5/32 weak evidence: drafter (`curate-drafter.md:31`) accepts log-line refs as source; user rejects.
- 1 false decline: `grilling-at-most-5-questions` (direct user quote, no existing rule; belongs in the grilling skill per load-at-use).
- `rules/declined.jsonl` records no reason field; no rationale anywhere in run artifacts -> the pipeline cannot learn from declines.
- Claim sources of declined drafts: >=12 spread legitimate logs (top: curate-todo-intent 7, overview-design 7, knowledge-pool-needs 5, overview-quality-impl 5). Lessons are valid in their own log; they duplicate only at draft time.

## C. Cost: $8.64, duplicate waste ~$3.5, writers ungated

| Role | n | Cost | Share | Output |
|---|---|---|---|---|
| writers (tier-3) | 22 | $3.16 | 37% | 13 notes written directly, 6 skip (wasted spawns) |
| lead (parent) | 1 | $2.53 | 29% | reviews 33 drafts, 32 declined |
| extractors (tier-2) | 11 | ~$1.25 | 14% | 189 claims / 30 logs |
| drafter (tier-2) | 1 | ~$0.88 | 10% | 33 drafts -> 32 declined |
| dedup (tier-2) | 3 | ~$0.82 | 10% | missed the 20 duplicates |

Input noise is cheap (~$1.25 all-in) - not the cost driver. The driver is drafting/reviewing/writing claims that should have been cut earlier or later.

## D. Context redundancy: 52% of subagent tool context

931KB tool-result context across 37 agents; ~485KB is re-reads of the same files (protocol.md, glossary.md, knowledge.md, terms.md). Cause: agent prompts mandate "First step: Read" (`curate-extractor.md:20`, `curate-writer.md:22`, `curate-dedup.md:20`, `curate-drafter.md:22`). Writers also read full `dedup-fact.json` (~54KB waste). Definitions are triple-layered: `protocol/glossary.md`, `agent-skills/curate/references/terms.md`, `protocol/protocol.md`.

## E. Facts path ungated

`apply --show` gates rules only. Writers (`curate-writer.md:30-34`) assign new/updated/dup/skip mechanically; notes enter the bank with no human or evidence gate; the knowledge test (`protocol/knowledge.md`) is session-facing only.

Audit (2026-10-28, read of the notes on disk from run 20261028-053924): 15 notes (12 new + 2 updated + 1 written-then-skipped); 7 keep / 1 fix / 7 invalidate (47%). Dominant defect: knowledge-test failure - 7 notes restate repo docs, protocol lines or existing notes: bank-search-storage-and-recall (docs/map.md + proposals/2026-10-21-bank-search.md), bank-search-work-docs-unindexed (protocol.md Read section), claude-code-bank-hooks-and-claims (docs/map.md + hooks.json), curate-overview-routing-limitations (agent files, one grep), curate-todo-pipeline-and-smoke (docs/map.md + proposals/2026-10-26-todo-gate.md; a second writer later flagged skip but the note was already written), eval-curate-roles-suite (eval/README.md), eval-tooling-harness-driver (thin, dup of global/opencode-v2). 1 fix: model-tier-bands summary 89 chars (>80). Kept: memory-frameworks-comparison, signet-memory-mechanics, opencode-v2 (updated), bank-context-sizes (updated), curate-declined-ledger, eval-live-2026-10-27, opencode-context-budget-self-set (updated). Structural finding: NO pipeline stage searches the repo - the extractor's in-repo drop is judgment without repo access and under-fired on all 7. Combined with the 6 skip spawns, more than half the 22-spawn writer wave ($3.16, 37% of run cost) produced nothing durable. E options presented 2026-10-28: E1 dedup fact-gate with mechanical repo grep, E2 writer self-check, E3 human review of new notes at apply.

## Entity attribution (updated after section analysis)

| Problem | Bank protocol | Curate workflow | Curate agent |
|---|---|---|---|
| A | low (wide-capture performs 92%) | **main** (whole-file load, `unitText`) | low (2 false negatives) |
| B | medium (specs unenforced) | **main** (no draft-vs-rules dedup, no decline reasons) | **main** (drafter evidence acceptance) |
| C | medium (test not extended to writers) | **main** (spawn strategy, no fact gate) | low |
| D | medium (triple definitions) | medium (full-file staging) | **main** (Read mandates) |
| E | medium (test session-only) | **main** (apply gates rules only) | medium (mechanical writer) |

## Worked example (full chain, log 2026-10-27-0648-curate-todo-intent.md)

log -> batch-1.prompt.md (whole file, numbered) -> batch-1.json (16 claims) -> drops.json (4+ not-durable: git state + Open lines 27,33,34,36) -> dedup-fact.json (23+26 -> note `curate-todo-pipeline-and-smoke`, written unreviewed) + dedup-lesson.json (4 rule targets) -> drafts.json (user quotes) -> apply.json all declined -> declined.jsonl (no reason). One log illustrates A (Open/Done noise), B (2 of the 20 duplicates), E (note written unreviewed).

## Fix options; A decided 2026-10-28, B/E deferred

DECIDED (user, 2026-10-28) - problem A redesign, decision-complete:
- Section-slicing at READ time, formats unchanged: log and stub keep all sections on disk (read chain, `bank recent`, backlog markers unaffected); `unitText`/prep slices when building the batch prompt via one tunable table in code (`EXTRACT_SECTIONS`). Slice into the prompt: log `Lessons`/`Failures`/`Facts`, stub `signals` only; `Done:`, `Open:` and other stub sections never reach the extractor. Old uncurated logs are covered by the same filter.
- Todo branch REMOVED from curate: no todo label, no intent, no `backlog add` from curate; `Open:` therefore cut entirely. Undone work enters the backlog live via `backlog add` by sessions (existing protocol). Pipeline deletions: extractor todo block (`curate-extractor.md:29-34`), validate intent rules, dedup-todo agent, `bin/curate-todos.mjs` + tests, SKILL.md todo step. Yield lost ~1 small backlog item per run.
- Extractor edits coming with A: remove `Open:`/`Done:`/stub-`user:` clauses, remove todo label, add tool-error durability rule (an error stating a stable tool rule in `signals:` = fact/tool behaviour; a circumstantial error = drop `not-durable`) - resolves the `curate-extractor.md:43` vs `:27` contradiction that caused the false negative.
- B/E fixes (1A worth-gate at drafter, 1B decline reasons in ledger, 2A evidence-format check, fact gate for writers) deferred at A-decision time: settle A first. SUPERSEDED 2026-10-28 by the PIPELINE REDESIGN below: 1A and 2A absorbed into the drafter, fact gate = writer judgment + E3 lite review, 1B = drafter-suggested + user confirm.
- Extractor-drops-1025 (dangling commits 4b71f1d/09b7050, N4 live eval ~$6 never run): FOLDED - user confirmed 2026-10-28; the redesign changes both input and rules, so N4 would measure a pipeline being replaced; drop precision already measured by hand (97.8% correct, 2 false negatives).

DECIDED (user, 2026-10-28) - problem D redesign (D1, rides the A worktree):
- Per-agent prompt BUILDING replaces Read mandates: a `ROLE_SECTIONS` table in code (same slicing helper as `EXTRACT_SECTIONS`) slices role-relevant sections from the protocol files and inlines them into the prompt at launch. Definitions keep a single home in the protocol files; agent .md keeps procedure + output schema + role-only operationalization - no copied definitions, nothing to drift. (User's drift concern was already live: agent files restate definitions inline, e.g. curate-extractor.md:25-28, while also mandating full-file Reads.)
- Coupling = the 2 tables anchor on protocol/glossary/knowledge headings; `bank check` validates every entry resolves to an existing heading (fails loud on rename). Known limit: content moved under a different heading is not caught.
- R2 folded: writers receive a per-target claim slice instead of reading full `dedup-fact.json` (~54KB waste gone).
- C CLOSED (user, 2026-10-28): after A, C decomposes into B (duplicate + review waste) + E (ungated writers); no separate C fix. D confirmed same day and implemented in the SAME worktree as A.

ROLE_SECTIONS draft (slice / keep / delete per agent; file:line from the section map) - NOTE: the dedup row is dead and the extractor/writer rows changed, superseded by the pipeline redesign block below:

| Agent | Slice into prompt (source) | Keep in agent .md | Delete |
|---|---|---|---|
| extractor | protocol/log.md##Lessons + ##Facts (line formats); glossary.md:11 Scope, :24 Lesson, :34 Pointer (in-repo exemption), :45 Fact | labeling tests :25-28 (todo removed), drop reasons :40-43 + new tool-error rule, procedure :48-52, output schema :57-64 | Read mandate :20; todo block :29-34; Open/Done/stub-user clauses (:38, :50) |
| dedup (2: fact+lesson) | glossary.md:29-36 (Knowledge rows), :11 Scope, :58 Slug | input/output schemas :23-33, kind table :44-48, fact semantics :50-56, lesson rules :58-62 | Read mandate :20; todo block :64-77 |
| drafter | protocol.md:8-12 Rules block (rule format + evidence); glossary.md:24 Lesson, :61 rule source | declined.jsonl record :18, input schema :19, skip gates :29-31, staging format :33-38, output schema :45-52 | Read mandate :22 |
| writer | knowledge.md:1-17 (note format, source ranking, invalidate); knowledge.md:19-53 Overview note - only when the target is an overview; glossary.md:58-59 Slug/summary | status decision :30-39, report schema :40-43, limits :47-50 | Read mandate :22; full dedup-fact.json read (per-target slice instead) |

Section-map findings that shape the implementation:
- No `protocol/rules.md` exists; the rule file format lives only in the protocol.md Rules block (L8-12) - that is the drafter's slice source.
- Stub format is defined in code (bin/stub.mjs:159-171); docs carry one line (glossary.md:46). The extractor keeps a one-line signals description in its procedure; no protocol slice needed.
- Agents receive run data via staging file paths read from disk (extractor `units=` SKILL.md:35, dedup `in=` SKILL.md:43, writer `facts=` curate-writer.md:26, drafter `lessons=` curate-drafter.md:26), never pasted - so D1 injects only protocol definitions; R2 claim slicing happens in the prompt builder.
- protocol.md Read/Write/Change (L30-53) is needed by NO curate agent; the 5.5KB file was read ~34 times per run (11 extractors + 22 writers + 1 drafter) for ~5 useful lines (drafter only).
- Duplication cleanup (groups mapped): scope rule in 5 places (canonical glossary.md:11 - slice it, drop agent one-liners); pointer/explaining-fact in 5 (canonical glossary.md:32,34; knowledge.md:20 stays as overview spec); claim id in 4 (keep in agent docs, code enforces curate-lib.mjs:48,84); slug in 3 (canonical glossary.md:58); summary<=80 in 2 (writer gets it via the knowledge.md slice); todo not-durable enum in 2 (both deleted by A); unitText shape doc (extractor.md:17) updates with A.
- CAUTION - not pure duplicates, do not merge: rule source never allows a URL (protocol.md:11; drafter slices this) while note source may be a URL (knowledge.md:15; writer slices this). Fact test has two legitimate levels: claim-level (extractor.md:27) vs note-level knowledge test (knowledge.md:3).
- declined.jsonl record format: drafter.md:18 (doc) vs curate-apply.mjs:122-129 (code) - doc describes, code enforces; acceptable, unchanged.

DECIDED (user, 2026-10-28) - PIPELINE REDESIGN: dedup removed, single judgment writer + drafter (amends the A extractor plan and the D1 ROLE_SECTIONS draft above):

- Dedup stage REMOVED (was 3 agents, 2 post-A, now 0). Its work redistributes: cross-batch reconciliation -> the single writer/drafter sessions see ALL claims (per-batch extractors structurally cannot); grouping + target assignment + explaining-fact rules -> writer (pointer->overview routing later CUT, see the repo-grep DECIDED block) (facts) / drafter (lessons); id invariant -> script verify over their reports; reference data (INDEX rows, rules list) -> attached input instead of agent self-reads. Rationale: dedup was ~90% routing judgment that writer/drafter re-judged immediately (writer skipped 6/15 fact targets in the run = double judgment), and it never grepped the repo.
- Extractor NARROWED (amends A): label `fact|lesson` + `not-durable` ONLY. The in-repo judgment is REMOVED from the extractor - it never had repo access (blind guess; all 7 trash notes passed it) - and moved to the writer, which receives real grep hits. Single drop reason: not-durable. The tool-error durability rule stays (needs signals context). Extractor = classifier + transient filter; its remaining value = parallel map + volume cut before the tier-2 judges; candidate to drop tier-2 -> tier-3, measure accuracy in the pilot before switching.
- Extractor output schema (new): per unit `[{line, section, claim, label, scope, keep}]`. Label/keep split (dropped lines still declare their kind); `section` free from the sliced input; no `reason` field (keep:false == not-durable, the only reason); ids still `<log>:<line>:<k>` from validate. Keep-rate by section becomes a free stat for EXTRACT_SECTIONS tuning. Context stays out of the schema: downstream opens the log at `line` (logs unchanged on disk).
- Writer: ONE session, tier-2. Input: all keep:true fact claims + repo-grep hits (script pre-attaches) + bank INDEX rows + D1 slices. Job: worth-judge each claim (in-repo via grep hits, dup-note via INDEX, thin), group across batches, write new notes, update existing, skip with reason. Statuses `new/updated/skip`; skip reasons `in-repo | dup-note | thin`. Writes files directly; notes review happens post-write at apply (E3 decided 2026-10-28: lite - the apply screen shows the writer manifest report: target, status, claims, summary; user reviews titles+summaries and can veto).
- Writer report (manifest): `[{target, status, claims:[id], summary, reason?, note?}]`. The id invariant lives here: script verify checks union(claims) == input ids, each id once. Verify also checks receipts (mtimes) and note format (frontmatter fields, summary <= 80) - the model-tier-bands case (89 chars) would be caught in-run.
- Drafter: ONE session, tier-2. Input: all lesson claims + rules list (path+summary) + protocol headings + skill names (D1 slices; absorbs fix 1A) + declined ledger. Job: group lessons, worth-judge vs rules+protocol+skills (kind=edit passes with fresh evidence; kind=new duplicate -> skip citing the covering path), evidence check (log-line source -> skip; absorbs fix 2A, script-enforced), read source logs at line for evidence (unchanged). Decline reasons (1B decided 2026-10-28: drafter-suggested + user confirm): the drafter attaches a `decline_hint` to every draft in drafts.json (nearest covering rule/protocol/skill path, or the near-skip rationale it weighed); when the user declines at apply, the screen shows the hint, the user confirms or edits it, and the result lands in a new `reason` field in rules/declined.jsonl so later runs worth-judge against why, not just what.
- Script layer: validate simplified (labels fact|lesson, no intent, no DROP_REASONS enum, keep:false sanity); repo-grep pre-step attaches hits to fact claims; verify = receipts + id invariant + format check; apply --show presents rules + notes list + decline reasons; note veto (E3, decided 2026-10-28): rm for `new` (untracked file), restore from the run-start commit for `updated` (prep records `startCommit` at run start) - no manifest old_summary needed, git history holds the pre-run content.
- Numbers: 37 agents -> 12 per run (10 extract + 1 writer + 1 drafter); estimated cost $8.64 -> ~$4.5-5.5 (writer ~$0.5-1, drafter ~$0.88, extractor unchanged at tier-2); quality up: no blind in-repo guess, one accountable judge per claim kind, cross-batch dedup by construction. All figures estimates until the next live run.

DECIDED (user, 2026-10-28, session log 2026-10-28-1327-curate-overview-repo-grep) - repo-grep (spec gap c) and pointer-routing cut:

- Repo-grep: a script pre-step greps the curated project's repo once before the writer (`rg`, .gitignore respected, + `git log --grep`), extracts distinctive identifiers per fact claim, attaches top-5 hits per claim (`file:line: matching-line` + total count), flags generic terms (50+ matches) without listing; claims carrying file:line sources skip grep. The extractor never reads the repo. The writer rejects `in-repo` only when a hit states the fact itself (word overlap is not enough); a fact contradicting repo docs is kept (repo doc stale).
- Repo path source: the repo-path pointer in `knowledge/<p>/overview.md` first, else stub `cwd:` lines (strip `.worktrees/<branch>`), else no grep: keep the claim, manifest flags `ungrepped`. Note: curate `repo=` is the framework checkout (curate-extractor.md:14), not the project repo - the pre-step needs its own path.
- Pointer-routing cut: the writer never writes overview.md; pointer-shaped claims are skipped with reason `pointer` (skip reasons become `in-repo | dup-note | thin | pointer`), visible in the E3 manifest. Overview = sessions (pointer lines, live) + /overview (rewrites). Curate reads overview only for the repo path (script, not an agent). Drops from the writer prompt: knowledge.md Overview note section and the pointer exemption (curate-extractor.md:42). Premise: run 20261028-053924 routed 2 overview targets, both skipped, 0 writes. Revisit if later runs show many `pointer` skips that sessions never wrote. This amends the approved proposal docs/proposals/2026-10-27-overview-quality.md (/curate row: pointer routing) and docs/spec/memory/README.md:152 (Overview row lists /curate as writer); the implementation PR updates both.

Updated ROLE_SECTIONS (supersedes the table above):

| Agent | Slice into prompt (source) | Keep in agent .md |
|---|---|---|
| extractor | protocol/log.md##Lessons + ##Facts (line formats); glossary.md:11 Scope, :24 Lesson, :45 Fact | 4-rule decision table (label tests, not-durable enumeration, tool-error rule), procedure, output schema |
| writer | knowledge.md:1-17; glossary.md:29-36 Knowledge rows, :34 Pointer (to recognise `pointer` skips only), :58-59 Slug/summary, :11 Scope; + runtime data: repo-grep hits, INDEX rows | status/skip rules, report schema, procedure, limits |
| drafter | protocol.md:8-12 Rules block; glossary.md:24 Lesson, :61 rule source; + runtime data: rules list (path+summary), protocol headings, skill names, declined ledger | skip gates, staging format, output schema |

Implementation note (2026-10-28): the line refs above are the current-state map; at implementation they become ## heading anchors after the protocol.md/glossary.md/knowledge.md restructure (user decision: these files update continuously, so line refs rot).

NOT decided (deferred): R3 consolidate definitions (deferred to rework-memory-philosophy); proposal timing/scope (proposal written when the user asks). Fixes 1A and 2A are absorbed into the drafter's job by the redesign; the notes audit completed 2026-10-28. Resolved since: cleanup DONE 2026-10-28 on user order (the 7 notes carry invalid_at: 2026-10-28 and left INDEX/search; model-tier-bands summary shortened to 69 chars; bank check clean); extractor stays tier-2, a cheaper tier measured in the pilot later; E3 notes review = lite (user 2026-10-28, apply shows the manifest report); 1B decline reason = drafter-suggested + user confirm into a new declined.jsonl reason field (user 2026-10-28).

## Open questions for the user

1. Implementation go-ahead for A+D1+redesign (one worktree).
2. Spec gaps found in the 2026-10-28 doc review: (a) RESOLVED (user 2026-10-28) E3 veto mechanics - rm for `new` (untracked), restore from the run-start commit for `updated` (prep records startCommit; no manifest old_summary needed); (b) RESOLVED (user 2026-10-28) 1B reason source - the drafter attaches a `decline_hint` per draft in drafts.json; apply shows it on decline; user confirms/edits into the declined.jsonl reason field; (c) RESOLVED (user 2026-10-28) repo-grep term derivation and repo path - see the repo-grep DECIDED block; (d) RESOLVED (user 2026-10-28) ROLE_SECTIONS anchors - restructure protocol.md/glossary.md/knowledge.md into ## heading sections first (content unchanged, same pattern as the protocol/log.md restructure); rationale: these files update continuously, line refs rot.

Resolved 2026-10-28: cleanup executed (7 notes invalidated with invalid_at, model-tier-bands summary fixed, bank check clean); extractor stays tier-2, a cheaper tier is measured in the pilot later.
