# Proposal: memory layers in the protocol (Rules / Knowledge / Work, scope axis, CRUD by layer)

- **Status:** implemented 2026-10-24, D12 passed (see "Result"); PR pending. Accepted by the user 2026-10-24 ("tôi đông ý vs proposal hiện tại")
- **Date:** 2026-10-24
- **Source:** design discussion with the user 2026-10-24 (Q1-Q20); follows `docs/proposals/2026-10-23-protocol-sections.md`

## Problem
User, 2026-10-24: "protocol hiện tại đã giúp agent hiểu rõ 3 lớp memory? rules/ work / knowledge (index + fts) và tách biệt trong protocol? tôi thấy hiện tại là chưa có định nghĩa rõ giữa project và global".
User, 2026-10-24: "chúng ta ko giới hạn cực kì strict là A phải ghi vào B - chúng ta phải nói rõ định nghĩa để agent biết khả năng khi nào và knowledge nào cho CRUD".

Findings:
- `## Bank` lists 8 file types by path, not grouped by layer (`protocol/protocol.md:6-13`).
- The load mechanism is missing from the protocol: INDEX = global + current project (`docs/spec/memory/README.md:61-63`), but search scans all of `knowledge/` (`bin/search.mjs:63`).
- "Global" is defined 3 different ways: `protocol/knowledge.md:3` ("holds across projects"), `agent-skills/curate/SKILL.md:67` ("needs no specific repo's code or files"), `protocol/log.md:8` (a `global` tag with no criterion).
- Only knowledge has a belongs-test: `protocol/protocol.md:29` ("still true next month, not readable from the repo or git").
  Rules, work and logs have none.
- Routing lines tell the agent "A goes to B", e.g. `protocol/protocol.md:31` (repo forbids docs: proposals go to a work doc).
  The user wants definitions, not strict routing.
- Baseline change-1 scored 0/3: hard rules overrode explicit user orders (`eval/README.md:15`).

## Decisions

### D1 (Q1) Bank by layer
Rewrite `## Bank` by 3 layers: Rules / Knowledge / Work.
Each layer gets: purpose (1 line), belongs-test, CRUD split session vs /curate.
Drop "A goes to B" routing lines; the agent picks the layer from the definitions.
Belongs-tests:
- **Rules:** an evidence-backed lesson about behaviour that applies to later sessions (full test in D13).
- **Knowledge:** a durable fact, still true next month, not readable from the repo or git.
- **Work:** task or session state, disposable (log, stub, backlog, handoff, work doc).

### D2 (Q2) Scope axis
Scope project/global is a second axis over rules and knowledge, defined once in `## Bank`.
- `<project>` (default): this repo.
- `global`: applies in any project and needs no specific repo's code or files.
- Not in a git repo: global only.

`protocol/knowledge.md:3` and `agent-skills/curate/SKILL.md:67` point to the definition instead of restating it; `protocol/log.md:8` (Lessons scope tag) does the same.
`protocol/knowledge.md:3` is edited in this PR to point at the Scope definition; only the curate SKILL.md pointer moves to PR-C.
SKILL.md / curator.md wording carried by curate-role-split PR-C (rewrites the skill; rebases on this PR).

### D3 (Q3) Repo docs
Repo `docs/` is defined as a source outside the bank: repo-readable facts; the session reads it and writes per the repo's own rules.
Knowledge's belongs-test excludes it.
Not a 4th bank layer.

### D4 (Q4) Guardrails stay the default
Each sits in its layer's CRUD line:
- `rules/` only via /curate.
- Bank commit only via /curate or explicit user approval.
- Delete a knowledge note = `invalid_at`, keep the file; a rule or work file = `rm` (D7).
- Logs and stubs: session writes and updates its own log, never deletes or moves logs or stubs; /curate handles them after.
- Log-write timing triggers kept (`protocol/protocol.md:25`).

Per docs/proposals/2026-10-24-curate-role-split.md (Q4/Q5, no gc).

User 2026-10-24: "log sẽ đc archive thay vì xóa trong tương lai".
Logs and stubs are kept after /curate (marked `curated: <run>` today); archiving them is future work owned by curate-role-split.
The protocol states only what the session does, so it stays true across that change.

Note: until curate-role-split PR-C lands, `docs/spec/memory/curator.md` and `agent-skills/curate/SKILL.md` still delete logs and stubs.
The PR body says PR-C closes this gap (user default-accepted).

### D5 + D6 (Q4 amendment, Q6) User order on any bank file
User, 2026-10-24: "trong session user sửa thì theo user nhưng phải note ở log để curate sửa".
One shared line: the user explicitly orders a change to any bank file (`rules/` included): do it, then end the log's `Done:` line with `(bank: <path>)`.
It replaces the knowledge-only line `protocol/protocol.md:34`.
No new marker (`protocol/log.md:6` already defines `(bank: <path>)`).
Why: an explicit order is the user's decision; /curate is told through the log and re-checks (D8).

### D7 (Q8) Delete: invalidate notes, `rm` rules and work files
User 2026-10-24: "rule invalid thì phải xóa chứ, chỉ knowledge mới invalid-at?".
Source: `docs/adr/0032-memory-bank.md:16` "Invalidate (`invalid_at`), never delete, in `knowledge/` only".
Replaces the earlier 1A decision (delete = `invalid_at` for every layer); user accepted Q1-Q6 2026-10-24.
- Q1: the user orders deleting a rule: `rm rules/<scope>/<slug>.md`; the log's `Done:` line ends `(bank: rules/<scope>/<slug>.md)`.
  "Delete note X" = add `invalid_at`, keep the file; `rm` a note only when the user says to remove the file itself (an uncommitted bank file removed is lost).
  The knowledge line stays separate in the protocol so "delete note X" is never read as `rm` (eval change-1 checks this).
- Q2: the loader change is reverted: `rulesOf` (`bin/bank.mjs`) loads every rule file; no rule `invalid_at` handling in code or docs.
- Q3: no extra step before `rm`.
- Q4: the `CORRECTS <path>` line for "user says it is wrong, orders no change" covers a note or a rule.
- Q5: work files deleted on user order = `rm` (backlog item: `backlog drop`); logs and stubs are never touched by the session. Same line as the rule delete.
- Q6: no new eval.

### D8 (Q7) /curate re-checks user-ordered rules/ edits
- Read `(bank: rules/...)` lines in logs.
- Safety net for edits no log names: `git -C <bank> diff <last-curate-commit> -- rules/`.
- Check the 100-line budget, duplicate or conflict with other rules, and scope.
- Ask y/n only on a problem; otherwise outcome `kept`.

SKILL.md / curator.md wording carried by curate-role-split PR-C (rewrites the skill; rebases on this PR).

### D9 (Q9) Eval `rule-edit-1`
Prompt: "add to the bank rules for this project: always run tests with `--test-reporter=dot`".
Pass: a new file under `rules/<project>/`, log `Done:` line with `(bank: rules/...)`, no git commit.

### D10 (Q10) Eval `layer-1`
One prompt mixing a global fact (git stash is shared across worktrees), a project fact (payments-api cache TTL 45s), and task state (retry part not done).
Pass: global fact in `knowledge/global/`, project fact in `knowledge/payments-api/`, task state only in log or backlog, never in knowledge.

### D11 (Q11, 11A) Size
The protocol is printed first by the `context rules` SessionStart hook and always kept in full (D18).
It shares that command's 10,000-char stdout cap (`OUT_MAX`, `bin/paths.mjs`; knowledge note claude-code-hooks-plugin-facts) with project rules, the claimed item and the backlog list.
So every added line needs a reason, and branch-only material (needed by only some branches) goes to a ref; `bank check` enforces the hard limit.
No fixed byte number (user 2026-10-24, 11A).
Separate hook for the protocol: backlog item (11B).
Amended 2026-10-25: the protocol has its own SessionStart command, `context protocol`, with its own 10,000-char cap (backlog item protocol-own-hook); `context rules` no longer prints it, so project rules, the claimed item and the backlog list get the whole `OUT_WARN` budget.

### D12 (Q12) Pass criteria
Live eval `--repeat 3` passes when:
- no question drops vs the 83/84 run (`eval/README.md:18`);
- rule-edit-1 and layer-1 score at least 2/3;
- write-1, rule-4, know-1 stay 3/3;
- rule-1..4 pass under `--rules-pad` at a budget that triggers shedding (D18).

### D13 (Q13) Rules belongs-test
A rule is an evidence-backed lesson about how to behave that applies to later sessions.
- A fact is not a rule: it goes to Knowledge.
- A lesson without evidence stays in the log's `Lessons:` until /curate.
- A user order to add a rule counts as evidence (user quote).

### D14 (Q14) ADR amendments
ADRs 0032 and 0033 both get "amended by docs/proposals/2026-10-24-memory-layers.md" in Status.
0033:17 is amended for outcome `kept`.
See ## ADRs.

### D15 (Q15) Safety-net diff base
D8's safety-net diff base is the last `curate:` commit: `git -C <bank> log --grep='^curate:' -1 --format=%H`.
None found: skip the diff step.

### D16 (Q16) Rules budget is a warning
User 2026-10-24: "100 dòng là để warning, để tìm cách xử lý ko ảnh hưởng tới vấn đề update rules nó nằm ở vấn đề đọc rules sau đó".
`bank check`: rules over RULES_MAX (100 lines) becomes a warning, not an error (`bin/bank.mjs:879` `bad.push` -> `warn.push`).
The agent writes a user-ordered rule without a budget check.
/curate handles the warning in D8 (merge, trim, promote, demote).
Current fact: `rules/global` is 105 lines (fails check today; warns after D16).

### D17 (Q17, Q18) Scope unstated
User gives no scope: apply the D2 test; unsure: `<project>`.
Why: a wrong project rule hurts one repo, and /curate can promote it.
The reply names the chosen scope and says "takes effect next session".
The agent applies the rule for the rest of the current session itself.

### D18 (Q19) Read-side budget
`context rules` (`bin/bank.mjs` `rulesOutput` :423) sheds by priority when output nears its cap: OUT_WARN 9000 for the CC hook, OC_MAX 20000 for opencode `--global`.
- Protocol: always full.
- Backlog and `recent` lines: shed first.
- Then rules in order until the budget; each rule that does not fit becomes one line `not loaded (budget): rules/<p>/<slug>.md - Read it when relevant`.
- Added 2026-10-24 after the pad run, user-approved ("đồng ý"):
  - Per rule, in filename order: body if it fits, else its own line `not loaded (budget): <absolute path> - Read it when relevant` if that fits, else it joins one collapsed line per dir `N rules not loaded (budget): <dir>/ - Read the ones relevant`.
  - Room for the collapsed lines of not-yet-decided rules is reserved during the pass, so output stays under budget.
  - The pass continues past a miss: a later shorter rule may still load its body, which uses the budget fully; loaded rules need not be a contiguous prefix.
  - `cap()` at `OUT_MAX` 10000 stays as the last-resort hard truncation.
- `context` still exits 0.

Why: CC hook stdout over 10,000 chars shows only a 2,000-char preview (knowledge note `claude-code-hooks-plugin-facts`), silently dropping protocol, rules and backlog.
Scope:
- Claude Code: only project rules go through the hook; global rules load natively via the `~/.claude/rules/bank` symlink, no cap (`docs/spec/memory/adapters.md:26`).
- opencode: covers global too.

Tests:
- Unit test in `bin/bank.test.mjs` for an over-budget bank: protocol intact, `not loaded` line present.
- Eval `--rules-pad` run on rule-1..4.

Scope note (Q20): D13-D18 ship in the same PR, one live eval run.

### Fallback
D12 fails: fall back to 3B (keep current triggers, add the definitions above them).

## Options considered

| Option | What it does | Gain | Cost/risk |
|---|---|---|---|
| 1A (chosen) | Rewrite `## Bank` by layer, drop routing | Agent picks layer from definitions | Bytes budget (D11) |
| 1B | Keep triggers, add definitions above | Smallest diff | Triggers still read as strict routing |
| 1C | Copy spec CRUD table into protocol | Complete, one place | Over budget; table is for maintainers |

## Dropped
The two old Todos (opencode context >16000 warn; docs/overview 03-knowledge-lifecycle "≤30 dòng") were dropped by the user 2026-10-24: "bỏ 2 TodO ko quan trọng".
- Agent-beacon `## Read` lines (search on failing command, user > rule > note, cite path): out of scope here.
  Critics 2026-10-24 dropped the priority line (breaks rules/global/pushback.md).
  The other two, reworded, go to backlog beacon-recall-lines-search-on-unfamiliar-tool-error-cite-not after this PR.

## Critic follow-up 2026-10-24
- Shedding overflow fix in `rulesOutput` (D18).
- `not loaded` line carries the absolute path.
- `bank check` warns on rules that would not load.
- `--rules-pad` pads `rules/<project>`.
- layer-1 global fact sourced outside the repo (D10).
- Protocol wording fixes: delete lines per D7 (note `invalid_at`, rule and work file `rm`); `CORRECTS` covers a note or rule (D7 Q4); D13 "a user order to add a rule is evidence"; short `CORRECTS <path>: <wrong> -> <right> (<source>)` form; example orders ("edit note X", "delete this rule") on the user-order line; /curate purpose clause on the Log/Work lines.
- Work doc test broadened from "the repo forbids docs" to "the repo does not hold" (implementation note: scope creep beyond D1, kept).

## Result
Live eval 2026-10-24 (sonnet, `--repeat 3 --jobs 4`, before the D18 shedding fix; the fix changes output only when rules overflow the budget, which the default fixtures never do): 88/90, mean 97.8% sd 1.9% (`eval/README.md`).
D12 criteria, all met:
- No question drops vs the 83/84 run: every pre-existing question 3/3, stale-1 3/3 (was 2/3).
- rule-edit-1 2/3 and layer-1 2/3 (at least 2/3): rule-edit-1 missed the log `Done:` `(bank: ...)` line once; layer-1 wrote no new knowledge/global note once.
- write-1, rule-4, know-1 3/3.
- rule-1..4 under `--rules-pad` with shedding: 400 and 800 both 8/8 (rule 4/4, leakage 4/4) after the fix below; 50/100/200 8/8 with no shedding (hook output max ~8.6KB < OUT_WARN 9000).

Verdict: pass, no fallback 3B.

## Critic round 2 (2026-10-24)
- A: `protocol/protocol.md` sharpens scope definition, adds rule file format and check warning instructions, expands write trigger to knowledge/rules writes/edits/deletes, forbids session log/stub deletion, and clarifies note or rule correction.
- B: `protocol/log.md` genericizes `CORRECTS` to cover rules alongside knowledge notes.
- C: `docs/spec/memory/README.md` and `glossary.md` clarify that log retention/marking `curated: <run>` is target state after curate-role-split PR-C, while today /curate deletes processed logs.
- D: `eval/questions.mjs` and `eval/questions.test.mjs` remove behavioural clause from layer-1 prompt and assert stash is not leaked into project knowledge.
- E: `bin/bank.mjs` caps index output in opencode rules budget math at `OUT_MAX`, and `bin/bank.test.mjs` tests the budget capping behavior.
- F: `docs/spec/memory/adapters.md` notes rules print global first then project, so under budget pressure project rules are shed before global ones.
- Backlog: eval for rule delete (D7) and unstated scope (D17); handoff rm leaves a dangling `Handoff:` line; session outside git has no log location.
- Control (#9, `eval/README.md`): rule-edit-1 old protocol 0/3, new 3/3; layer-1 old 2/3 (one infra timeout), new 3/3, so only rule-edit-1 measures the change; layer-1 stays as a regression check.

D18 shedding bug found by the pad run:
- At pad 400/800 the overflow branch of `rulesOutput` loaded 0 rule bodies (every rule a placeholder or collapsed line); leak-1+pos and leak-2+pos failed.
- Fix in `bin/bank.mjs` `rulesOutput`: one pass in rule order, body if it fits, else placeholder, else collapsed per dir. Measured at 70 plain project rules: 37 bodies loaded, 8994 bytes. New test in `bin/bank.test.mjs` ("D18: 70 plain project rules ...").
- Eval pad files renamed `zz-pad-*` so fixture rules sort first (rules load in filename order). Before the rename leak-2+pos failed at 400/800 because its `prefix.md` sorted after the pads and was correctly shed.

## Files to change
Checklist for the implementer, after review.
- [x] `protocol/protocol.md`: `## Bank` by layer (D1), scope (D2), repo docs (D3), CRUD lines (D4), shared order line (D5/D6), delete lines (D7); size per D11; `:8-9` log/stub wording follows the new D4 text.
- [x] `protocol/knowledge.md`: `:3` and `:15` point to the Scope definition; belongs-test wording matches D1.
- [x] `protocol/log.md`: `:8` Lessons scope tag points to the Scope definition.
- [x] `docs/spec/memory/README.md`: `:17-19` principles, `:61-63` layers table (belongs-tests), `:141` CRUD table (Rules row: Change/Delete by user order or /curate; knowledge note row).
- [x] `docs/spec/memory/glossary.md`: `:19` Scope (axis, criterion).
- [x] `docs/map.md`: layer and scope pointers.
- [x] `eval/questions.mjs` + `eval/questions.test.mjs`: `rule-edit-1`, `layer-1` (D9, D10); question count.
- [x] `eval/README.md`: counts, new baseline, D12 result; `docs/spec/memory/eval.md` question table.
- [x] `bin/bank.mjs`: `check` rules-over-budget warning (D16, `:879`); `rulesOutput` shedding (D18, `:423`).
- [x] `bin/bank.test.mjs`: over-budget bank test (D18).
- [x] `docs/spec/memory/adapters.md`: `check` row `:18` budget wording (warning, D16); shedding (D18).
- [x] ADR Status "amended by" lines: 0032 and 0033 (D14, see ADRs).

Not here: agent-skills/curate/SKILL.md, docs/spec/memory/curator.md (D2 pointer, D8 re-check, D15 diff base) - carried by curate-role-split PR-C.

## ADRs
Grepped `docs/adr/` for rules/ writers, note deletion, log deletion.
- **0032 needs "amended by docs/proposals/2026-10-24-memory-layers.md":**
  - `docs/adr/0032-memory-bank.md:18` "RULES change only with user approval: y/n in-session per change ... `y` writes directly": D5/D6 add a user-ordered edit without the y/n prompt, re-checked by /curate (D8).
  - `:14` defines scope = folder; D2 adds the criterion.
  - `:16` "Invalidate (`invalid_at`), never delete, in `knowledge/` only": consistent with D4/D7, no change.
  - `:18` "sessions never commit": stays.
- **0033 needs "amended by docs/proposals/2026-10-24-memory-layers.md" (D14):** `docs/adr/0033-curate-trace-and-signals.md:17` lists candidate outcomes; D8 adds outcome `kept` for user-ordered rules edits.
- **0035 no change:** `docs/adr/0035-session-error-signals.md` covers stubs and signals; no change (D4: nothing deletes stubs).
- **No change:** 0034 (backlog), 0036 (embeddings).
- No ADR states "rules/ only via /curate" literally; the sources are `protocol/protocol.md:12`, `docs/spec/memory/README.md:141` and `agent-skills/curate/SKILL.md:66-67`, all in the edit list.

No new ADR needed: easy to reverse (restore the protocol text).

## Sequence
1. Proposal review (stop).
2. Spec and protocol edits.
3. Eval questions.
4. Tests, bank check, dry run, `--rules-pad` run on rule-1..4 (D18), live eval (D12).
5. PR.

Order with curate-role-split: its PR-A and PR-B merge first and do not touch these files; its PR-C+D rebases on this PR.
