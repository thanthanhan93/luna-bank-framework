# Curate role split

- **Status:** accepted 2026-10-24, pilot done (sonnet N=3), spec edits pending
- **Date:** 2026-10-24
- **Source:** audit of 20 logs and 35 curate commits; grilling with user 2026-10-24; critics (sonnet, opus) on PR #96 2026-10-24

## Problem

Curate currently runs as a single LLM agent executing eight procedural steps in one context window (`agent-skills/curate/SKILL.md:50-105`).
This single agent evaluates four distinct kinds of outcomes (knowledge fact, rule proposal, backlog item, or drop) without bounded write boundaries or mechanical validation.
The design conflates data ingestion, triage, rule drafting, filesystem writes, log deletion, git commit ledger generation, and sync into one prompt.

Evidence from past commits and audit logs demonstrates severe failure modes across three dimensions:

1. **Data loss via false receipts**:
In commit `87814eb`, the curate ledger claims 24 `knowledge:` additions.
Around 14 of those 24 entries point to paths that were completely unchanged in the git diff (`git show --stat 87814eb`).
The source logs containing the original facts were deleted in that exact same commit (`SKILL.md:100`), permanently dropping recorded knowledge.

2. **Writes in unintended locations**:
Across 35 historical curate commits, 55 modified paths landed outside legitimate bank target areas (`knowledge/`, `rules/`, `work/*/log/`, `work/*/backlog/`).
Commits touched `state.md`, `state/*`, `handoff/*`, `.gitignore`, and `bin/*`.
14 of the 35 commits touched more than one project simultaneously.
Commit `87814eb` touched 28 backlog files while recording zero backlog entries in its commit ledger.

3. **Unbounded LLM write permissions in skill prompt**:
`agent-skills/curate/SKILL.md` grants ambiguous and unbounded write permissions to the agent.
Step 6 instructs "fix the file it names" (`SKILL.md:98`), causing agents to rewrite arbitrary project files when `bank check` warns.
Step 5 instructs the agent to demote, merge, or remove rules during check resolution (`SKILL.md:69,92-96`).
Step 4 instructs handling `CORRECTS` notes directly (`SKILL.md:57`).
Step 7 directs log deletion without specifying a mechanical or verified method (`SKILL.md:100`).

4. **Severe triage misses**:
The audit of 20 logs in `~/bank/docs/luna-bank-framework/reports/2026-10-23-curate-evidence-layer2-judgment-audit.md` revealed ~44 completely missed points and ~18 partial points.
Durable engineering facts and user pushback quotes were dropped as `dropped:one-off` or `dropped:routine-rule`.

5. **Lack of test coverage and format drift**:
The only automated evaluation for curate is `eval/questions.mjs:240-254` (`curate-1`), which validates only prompt markdown formatting.
Existing CLI commands in `bin/bank.mjs` mix manual and automated boundaries: prep (`curatePrepProject`, `bin/bank.mjs:139-251`), stub creation (`logStub` and `stubRun`, `bin/bank.mjs:587-736`), backlog clean (`bin/bank.mjs:298-334`), check (`check()`, `bin/bank.mjs:846-893`), and sync (`syncBank`, `bin/bank.mjs:929-1027`).

## Options Considered

| Option | What it does | Gain | Cost / Risk |
|---|---|---|---|
| 5A: Per-log full curate | Spawn subagent per log, each runs steps 1-8 | Isolation per log | High token cost; duplicate cross-log writes; write conflicts |
| 5B: Per-target agents reading all logs | One agent for facts, one for rules, reading all logs | Single write domain | High context per agent; misses scale with log count |
| 5C: Classify then write (chosen) | Extractor outputs JSON candidate; dedicated single-file writers | No data loss; bounded writes; mechanically verified diff | Multiple subagent steps orchestrated by script |
| 5D: Single agent + tighter prompt | Keep 1 agent; refine prompt definitions | Zero architecture change | Critic consensus: prompt splits alone showed no effect in layer2 |

## Decisions

### 1. Goal and Core Invariant
Curate becomes reliable because each agent does exactly one job with one input, one kind of decision, and one bounded write area.
Priority ordering:
`no data loss` > `no writes in wrong place` > `no missed points`.

### 2. Out of Scope
The following areas are explicitly excluded from this proposal:
- Knowledge staleness and lifecycle decay (curate-layer3).
- Session log formatting definitions (governed by session protocol work; see PR #95, `protocol/log.md:5-10` for headings and labels, and `protocol/protocol.md:34-35` for `CORRECTS` and session-edit rules; PR #95 is merged).
- Standalone post-hoc verification track.

### 3. Single Responsibility
Curate does exactly one thing: convert session logs and stubs into:
- `fact` (candidate for `knowledge/`),
- `lesson` (candidate proposal for `rules/`),
- `todo` (candidate `- [ ]` line in an existing backlog item or a new backlog item),
- `drop` (requires an explicit non-empty reason).

Whole-log outcome `none` is eliminated.
Empty logs and noise stubs are filtered out beforehand during prep.

### 4. Relocated Out of Curate
Functions removed from curate execution:
- `backlog clean`: Runs as an independent CLI command (`bank backlog clean`); removed from the curate loop.
- Auto-fix on check failure: Eliminated. If `bank check` fails, curate halts immediately and reports the failure without editing files.
- Transcript re-scans and log frontmatter stamping: Managed purely by the prep script.
- `bank sync`: Separated into an explicit command invoked only after a curate commit succeeds.

### 5. Label Definitions and Log Reference Mapping
Label definitions map directly from the session protocol log headings defined in `protocol/log.md:5-10` (`CORRECTS` and session-edit rules: `protocol/protocol.md:34-35`):
- `Facts:` maps to `fact`.
- `Lessons:` maps to `lesson`.
- `Open:` maps to `todo`.
- `Done:` and `Failures:` serve as context and evidence sources only; they never generate separate candidates directly.

Curate adds only target placement, deduplication, and drop criteria.
Each subagent loads only the specific definitions required for its assigned label.

Extractor rules for notes the session already touched:
- A point the session already wrote to the bank (`(bank: <path>)` on its `Done:` line) gets label `drop` with reason `already-in-bank`.
- A `CORRECTS` line stays `fact`, with target = the note to invalidate.

### 6. Roles Table

| Role | Input | Decisions | Writes | Output |
|---|---|---|---|---|
| **Extractor** | ≤N units of one project (unit = log + stub matched by `session:`, or orphan stub) | Assigns label (`fact`, `lesson`, `todo`, `drop`) per point; runs `bank search` to suggest target slug; reads transcript only at stub `L<n>` pointers (≤10 lines per unit) | Writes nothing to bank | `$MEMORY_BANK/.cache/curate/<run>/batch-<k>.json` (one file per batch of ≤3 units) |
| **Knowledge Writer** | Extracted `fact` candidates grouped by proposed slug | Decides `new`, `updated`, `dup`, or `invalid_at`; re-runs `bank search` before creating; reports `retarget: <slug>` | Writes exactly one target file `knowledge/<project\|global>/<slug>.md` | Write status report |
| **Rule Drafter** | Extracted `lesson` candidates | Drafts rule change (`NEW`, `EDIT`) citing source, or outputs no-op; wider scope requires user quote | Writes nothing | Formatted rule prompt diffs |
| **Script** | Candidate JSON files, staged diff, rule prompt responses | Deterministic operations: aggregates diff, formats commit message, appends backlog Todo lines, stamps `curated` markers, executes git commit | `work/<project>/backlog/*`, log/stub frontmatter, git commit | Staged commit and verification |
| **Main Orchestrator** | Orchestration commands and subagent results | Sequences stages; presents rule prompts to user for y/n confirmation; writes `rules/` on `y` | Approved rule files on disk | Final summary report |

Knowledge Writer skip rule: before writing, if the target note already has `invalid_at`, or the source log's `Done:` line ends `(bank: <path>)` naming that note, the writer skips and reports `already-in-bank`.
Reason: after PR #95 a session may edit or invalidate a note itself on explicit user order (`protocol/protocol.md:34`).

Extractor output JSON schema example:
```json
{
  "log": "work/luna-bank-framework/log/2026-10-24-1200-curate.md",
  "line": 7,
  "claim": "bank check fails if rules file exceeds 100 lines",
  "label": "fact",
  "target": "luna-bank-framework/backlog-tool-facts",
  "match": "existing"
}
```

### 7. Host Environment and Execution Model
`SKILL.md` instructs generic subagent spawning ("spawn subagent").
Under Claude Code, execution uses the `Agent` tool (`subagent_type: "general-purpose"`).
Under opencode, execution uses `task`.
Single-context fallback is strictly forbidden because it constitutes the primary failure mode of curate today.

### 8. Project Isolation
Curate operates strictly on one project per run and one project per git commit.
Running `curate --all` iterates over projects sequentially, creating independent commits per project.

### 9. Retention and Log Deletion Safety
Session logs and stubs are never deleted by a curate run, and nothing else deletes them.
Processed logs and stubs get `curated: <run-id>` in their frontmatter.
The stamp is written in the same single curate commit, whose body carries a `run: <id>` line.
There is no `archive/` move and no age-based deletion command for now (no gc).
The stub text at `bin/bank.mjs:732` ("then delete this stub") is updated to reflect this policy.

`curate restore <commit|--since date> [--project p] [--apply]` is dry by default.
It finds deletions via `git log --diff-filter=D` on `work/*/log/*.md`, restores `git show <c>^:<path>`, strips `curated:`, and never commits.
The first application targets the 20 audited logs and the logs deleted in `87814eb`.

Prep no longer makes a snapshot commit and no longer makes a `logs: drop no-log` commit.
Logs enter git for the first time in the curate commit (Q4).
`check` halts the curate commit only for failures in paths this run touched; failures elsewhere are warnings (Q6).
A per-project commit may include `knowledge/global` and `rules/global` (Q3).

### 10. Mechanical Ledger and Summary Generation
Commit ledgers are generated deterministically by script from extractor JSON files and the real `git diff --cached` output, never written by an LLM.
Before presenting rule y/n prompts to the user, the script prints a knowledge change summary derived from the actual staged diff.
The summary prints one line per note containing:
`<status: new|updated|invalidated|dup> <slug>: <summary <=12 words> (src: <log>)`.
This identical summary forms the body of the curate git commit.
All rule approval prompts are batched at the very end of the run.

### 11. Model Selection
The model tier is `sonnet` for the Extractor, Knowledge Writer, and Rule Drafter roles.
Extractor: `sonnet`, batch size N=3 (chosen by the pilot, see Pilot Results).
Model selection remains configurable via CLI flags.

### 12. Pilot Validation Plan
A controlled pilot runs before implementing production skill and script changes.
The 20 audited logs restored from snapshots (the existing `logs: snapshot` commits) serve as ground truth, scored by an automated judge agent against audit findings.
Pilot runs execute entirely within `$MEMORY_BANK/.cache/` and make zero git commits to the bank.
Label definitions for the pilot are copied from the PR #95 wording into `agent-skills/curate/labels.md` (moved from `eval/curate-pilot/`) so runs are reproducible.

Pilot test arms:
- **P0**: Baseline (current curate skill, 20 logs in one context window).
- **P1**: Model `haiku`, batch size `N=3`.
- **P2**: Model `sonnet`, batch size `N=3`.
- **P3**: Model `sonnet`, batch size `N=1`.
- If P2 scores significantly worse than P3, evaluate `sonnet` with `N=2`.

Metrics collected:
- Missed points against ground truth.
- Misclassified labels.
- Token consumption and total API cost.

Decision rules:
- If P1 scores within acceptable parity of P2, adopt `haiku`.
- If P2 scores within acceptable parity of P3, adopt `N=3`.
- If no experimental arm demonstrates clear superiority over P0, halt the role split and fix label definitions directly.

### Pilot Results (2026-10-24)
P0 was dropped by the user to fit a $20-30 budget; the audit of 20 logs is the baseline.
The user assumed the role split goes ahead, so the "halt the split" rule was not tested against P0.
All 20 logs per arm; P3s on 15 logs.
Source: `/tmp/curate-pilot/report.md`; harness in `eval/curate-pilot/`; method in `docs/reference/eval-pilot-design.md`.

| arm | M+P missed | M+P partial | M+P covered | COVERED lost | wrong labels | extras | arm cost |
|---|---|---|---|---|---|---|---|
| P1 haiku N=3 | 21/63 (1 unparsed) | 3 | 39 | 6/10 | 4 | 57 | $5.44 |
| P2 sonnet N=3 | 22/66 | 4 | 40 | 6/10 | 4 | 45 | $4.32 |
| P2b sonnet N=3 fixed labels | 10/66 | 4 | 52 | 3/10 | 5 | 63 | $4.32 |
| P3s sonnet N=1 fixed labels, 15 logs | 13/62 | 2 | 47 | 1/4 | 4 | 58 | $4.45 |
| P5 sonnet N=5 fixed labels, 20 logs | 14/66 | 3 | 49 | 5/10 | 2 | 55 | $5.27 |

Common 14 logs, missed: P5 12/59, P2b 9/59, P3s 13/59, P1 20/59, P2 20/59.
Common 14 logs, COVERED lost: P5 3/4, P2b 1/4, P3s 1/4.
P5 (sonnet N=5): worse than N=3 (14 vs 10 missed of 66; COVERED lost 5/10 vs 3/10), costs more ($5.27 vs $4.32), and is slower (1064s). N=3 stays.
Judge cost is about $0.45-0.54 per arm.
Total pilot spend is about $26 including about $0.90 smoke.
The real bank was untouched (git status 40 lines before and after).

Fixes in P2b (`agent-skills/curate/labels.md`, `extractor.md`):
- `in-repo` drop needs a confirmed path.
- `Done:` lines with numbers or findings become candidates.
- Duplicate-in-batch only within one log.
- `not-durable` must say why.

Conclusions:
- The label definition fix halved misses (22 -> 10 of 66).
- The model barely matters (haiku ~ sonnet; haiku costs more because of 2x output tokens), so the extractor is `sonnet`.
- N=3 beats N=1 on common logs (9 vs 13 missed) at the same cost, so N=3.

Decision: extractor = `sonnet`, N=3.
The label fixes move into the curate spec, because the extractor uses those labels (see Pending Spec and Code Edits).

Caveats:
- One run per arm, no repeats; a difference of a few points is noise.
- Extras rose to 63; the writer and dedupe step must absorb them; not yet measured whether extras are noise.
- 57 of 66 expected labels are inferred, so wrong-label counts are secondary.
- The label fixes were tuned on the P2 judge output of the same 20 logs and the same ground truth, with no held-out set, so 10/66 is optimistic.

### 13. Acceptance and Evaluation Criteria
Future curate evaluation cases must enforce:
1. Zero false receipts: Every ledger line claiming a write matches an actual staged diff entry.
2. Zero unauthorized write paths: No files modified outside designated project areas.
3. Triage miss reduction: Total missed points reduced by at least 50% compared to the ~44 points missed in the audit baseline (provisional until a run on fresh logs).

### 14. Execution Sequencing
Implementation proceeds in strict linear order:
1. Formal design proposal acceptance.
2. Pilot execution on extractor and judge agents across arms P0-P3.
3. Selection of model and batch size N from pilot data.
4. Script implementation for candidate aggregation, mechanical ledger generation, writer constraints, and `curated` status stamping.
5. Restoration and re-curation of historically lost logs.

PR #95 is merged; this proposal is PR #96, rebased on origin/main.

### 15. Backlog Consolidation
This design proposal supersedes:
- `curate-layer1-write-verify` (`~/bank/work/luna-bank-framework/backlog/curate-layer1-write-verify.md`),
- `curate-layer2-judgment` (`~/bank/work/luna-bank-framework/backlog/curate-layer2-judgment.md`).

Outstanding action items from layer 1 (the historical false-receipt replay script and the backfill of 4 known false-receipt targets) are carried forward into this execution plan.

### 16. Structural Skill Text Split Findings
Prior analysis considered splitting `agent-skills/curate/SKILL.md` into multiple prose documents while maintaining a single agent context.
Critics (`sonnet-5-5` and `glm-5.3`) reviewed this approach in the layer 2 audit and concluded that restructuring prompt text alone produces no measurable quality improvement.
Physical separation of agent contexts and mechanical enforcement are required.

### 17. Open Questions
- Log heading protocol reference path: resolved by PR #95, which added the dedicated reference `protocol/log.md`.
- Architectural Decision Record: This proposal amends [ADR 0033](../adr/0033-curate-trace-and-signals.md), replacing its two-commit structure (snapshot + curate) with one curate commit, and its log deletion with the `curated: <run-id>` marker. The "amended by" Status line is added in PR-D.

### 18. Pending Spec and Code Edits
Following pilot validation, the following files will be modified:
- `agent-skills/curate/SKILL.md`: Full rewrite to delegate tasks to extractor, writer, and drafter subagents.
- `docs/spec/memory/curator.md`: Update curator architecture specification, role boundaries, and ledger mechanics.
- `curator.md` / labels: `in-repo` needs a confirmed path; `Done:` lines with measurements are candidates; duplicate only within a log; `not-durable` states why.
- `bin/curate.mjs` (new): script commands `prep --units`, `validate`, `stage`, `commit`, `restore`, dispatched from `bin/bank.mjs`.
- `bin/bank.mjs`: dispatch to `bin/curate.mjs`; prep stops making the snapshot and `logs: drop no-log` commits; stub text no longer says delete.
- `eval/questions.mjs`: Add test cases for false receipts, wrong-path writes, and candidate triage verification.
- `docs/map.md`: Update data flow and component descriptions.
- `docs/spec/memory/README.md`: writer-contract table and Curator row (delete and invalidate semantics).
- `drafter.md` carries the memory-layers D2/D8/D15 items: D8 the drafter re-checks user-ordered `rules/` edits with outcome `kept`; D15 the safety-net diff base is the last `curate:` commit (`git -C <bank> log --grep='^curate:' -1 --format=%H`), skipped when none.
- `protocol/protocol.md:8-9` wording ("only /curate marks them `curated:`; nothing deletes them") is done by the memory-layers branch, not here.

The last two spec files (`docs/map.md`, `docs/spec/memory/README.md`) are edited in PR-D after the code lands, not pushed into PR #95.

### 19. PR Plan
- **PR-A** (this): proposal, labels, pilot harness.
- **PR-B1**: `checkData`, `curated:` read-side handling, `prep --units`, `validate`.
- **PR-B2**: `stage`, `commit`, `restore`; freezes the writer report schema.
- **PR-C** (atomic flip): `SKILL.md`, `writer.md`, `drafter.md`, prep snapshot and no-log removal, stub text, `eval/questions.mjs` `curate-1`, tests, `curator.md` labels.
- **PR-D** (docs only): `docs/spec/memory/README.md`, `docs/map.md`, ADR 0033 "amended by".
- Restore of the 20 logs is an operation after PR-C, not a PR.
- Before merging PR-C: sandbox smoke test of `writer.md` on the pilot P2b candidates run through `stage`.
