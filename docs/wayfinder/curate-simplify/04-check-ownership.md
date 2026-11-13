---
label: wayfinder:grilling
priority: 4
blocked-by: [01-log-item-eligibility, 02-independent-stub-selection, 03-staged-target-conflicts]
---
# Assign each integrity check one owner

## Question

Given the selected log/stub boundary and staged target conflict policy, which checks belong at gate, prep, validate, verify, apply and commit, and which duplicate checks or `repair`/`blame` retry paths can be removed?
State what proves a log's durable outcomes are present before it is stamped and what bounds background spending.
Do not assume checks for claim provenance and false receipts are redundant with target-change checks.

## Resolution (closed 2026-11-13)

Each check has one owner; source files stay in `log/` during a run, and changes made during the run may be missed.

### Lifecycle of a source file
- Waiting: a log or stub sits in `log/` until 4 hours after its own last write (ticket 01).
- Curating: selected files remain in `log/` during the run; updates made during the run may be missed.
- Commit: each file moves directly from `log/` to `log/archive/` (read-only) or remains in `log/` per the archive proof below.
- Collision safety: moving a file uses a suffix on a name clash (e.g. `<slug>-1.md`), never overwriting an existing file.
- Readers (`bank recent`, file history) read `log/` and `log/archive/`.
- Temporary directory: if implementation uses `log/curating/`, gitignore `work/*/log/curating/` so another session's sync cannot commit in-flight files.

### Role output: repair, verify, one retry
1. Repair (code, no model): fixes only pure mechanical syntax that needs zero semantic judgement - trailing text after the JSON value or a code fence in role output, a note missing `created:` (run date via `today()`), and orphan staged notes.
   (Note: `mergeDraftTargets` is removed from repair; duplicate draft targets are rejected by verify and fixed by the drafter's retry).
2. Verify per role: writer part and drafter part are checked separately, so the failing role is known without a regex.
3. One retry: each role with errors re-runs once with its error lines appended. Duplicate draft targets are cleanly resolved by the drafter on this single retry.
4. Repair and verify again; still failing fails the run, and background curate starts a fresh run later.
- A role that wrote no output or a stale one (`bin/feature/curate/runner.mjs:134-141`) goes straight to its one retry.

### What verify still rejects (`bin/feature/curate/verify.mjs`)
- Shape: manifest and draft entries, note frontmatter `source`/`summary`, `drafts.json` an array, `decline_hint`, layer, skip reason, `declined_before`, safe `from`, skill shape.
- Claim coverage: an invented, duplicate or missing claim id on the writer or drafter side (`verify.mjs:99-113,203-210,289`).
- Evidence: a draft quote missing, citing the claim's own line, citing a line without `(source: …)` or not evidence; a note whose `source` is a log path (`verify.mjs:148,235-264`).

### Removed or downgraded
- Summary over 80 chars no longer fails verify (`verify.mjs:156`, `bin/feature/curate/schema.mjs:69-70`); clean-rules shortens later.
- False receipt (`verify.mjs:135,164`) and staged file missing become warnings in the run's `summary.txt` for a later audit, not failures.
- `unitProblems` at verify, apply and commit (`bin/feature/curate/reports.mjs:119-132`, `verify.mjs:117`, `apply.mjs:31-37`, `commit.mjs:106-110`), the prep hash in `units.json` and `bin/feature/curate/stale.mjs`: updates during a run may be missed.
- The whole-role retry after verify and `blame` (`bin/feature/curate/driver.mjs:30-34,180-200`), the separate output-format retry `runOne` (`driver.mjs:159-166`) and `receiptMissing` (`driver.mjs:209-216`): replaced by the single retry above.
- Verify checks already made dead by repair (`verify.mjs:169-176,198-200`).
- From tickets 01-03: the `isCuratedText` and `held` prep filters, `liveTr`, `READY_CAP` (now any ready run blocks), `keepSrc`, the stub branch in `schema.mjs:33-34`.

### Archive proof
- Commit moves a file to `log/archive/` when every outcome sourced by its claims has a result in `apply.json`: applied, declined or skipped; a file with a dropped outcome goes back to `log/`. A file that yielded no claim (noise stub, blank unit) is archived.
- An outcome is a note (writer manifest) or a rule or skill draft (`drafts.json`); its claim ids `<file>:<line>:<k>` name the source files. Verify already requires every claim in some entry, skip included.
- Apply (code, copies the reviewed staged file) and commit run back to back in the user's `/curate review` session (`agent-skills/user-invoked/curate/SKILL.md:46-60`); apply records results only and no longer edits `R.units`, so `dropUnits` goes.
- Archive moves and bank writes land in one bank commit; a failed sync leaves the run uncommitted and `bank curate commit` re-runs.

### Run bounds

- Gate: retain the infra breaker, one running run and its lock, the single-ready-run rule in ticket 03, and preflight.
Remove the daily spend cap.
- Role calls: retain the per-call budget and one retry per role per run.
Set the extractor timeout to 600 seconds and the writer and drafter timeouts to 900 seconds each, with environment overrides.
- Source: user 2026-11-13 "bỏ daily spend cap, timeout tăng lên 600 900 cho các role"; "600 extract và 900 cho 2 roles còn lại".

Evidence (bank `.cache/curate/*/roles.jsonl`, 28 runs, 2026-11-13): verify failed first in 6 runs and the whole-role retry rescued 1 (`20261110-114328`); errors were summary length (8 lines), claim missing (9) and orphan note (7) - the last two follow from an invalid entry because verify counts only valid ones (`verify.mjs:91-105`) - plus one malformed manifest, one false receipt, two duplicate draft targets and one edited unit file. A duplicate target in `20261113-055127`, after repair landed in `1d6e9120`, suggests a repair bug to check at implementation.
Source: user 2026-11-13 "nên chuyển log về tmp để đảm bảo ko ai sửa lúc curate, nên later update là nằm ở file mới, khi duyệt thì chuyển qua archieve"; "summary 80 chỉ là tương đối có thể rút trong khi rule-clean sau, ko dùng code cắt chữ"; "tạm bỏ qua case vậy nhưng lưu lại để mai mốt audit phát hiện"; "format repair code đc ko > verify > 1 retry > verify > vẫn fail là fail"; "đúng. nó xảy ra trong session cùng user duyet pk".
Independent evaluation: two thinkers (opus, sonnet) both picked no model retry after verify plus code repair; they differed on keeping `blame` for the failure status (opus) or deleting it (sonnet). The user chose one retry after code repair, which needs no `blame`.
Rejected: keep the log-change check at three stages, or at commit only (the user accepts missed updates during the run); drop retry entirely (a model-fixable shape error would restart the whole run); retry editing only the named entries (new merge logic); re-read bank targets before archiving (repeats what apply's copy already proves).
