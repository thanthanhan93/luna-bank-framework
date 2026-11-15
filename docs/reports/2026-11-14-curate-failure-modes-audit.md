# Curate failure modes audit (main at d8ea4fbb)

Audit of every curate phase on `main` d8ea4fbb: each row below is a potential failure tied to a `path:line` opened in this run.
The concurrent `curated:` stamp worktree was not read, so rows C1 to C3 describe main only.

Evidence classes: "observed" = run history in `~/bank/.cache/curate/` (ledger `runs.jsonl`, 35 run dirs with `status.json`, 87 role calls in `roles.jsonl`); "probe" = reproduced on a temp bank or temp dir in this run; "code" = code reading only.
Consequence classes: data loss, wrong data, stuck run, wasted cost, cosmetic.
Every figure from the run history or the bank comes from a node script that reads the files in this run.

## 1. Gate and background chain (`bg.mjs`, `run-state.mjs`, `lock.mjs`)

| finding | trigger | consequence | evidence | confirm by |
|---|---|---|---|---|
| G1 Same oldest batch fails again and again. User sees a `failed` notice every 6 h and no notes. | A deterministic failure (timeout, oversize unit, bad content). Only class `infra` trips the breaker (`run-state.mjs:130-133`); other classes get a 6 h cooldown (`run-state.mjs:11,99`), then `prep` takes the same oldest units again (`prep.mjs:105-111`). | wasted cost | observed: runs 20261113-032006, 20261113-103824, 20261113-165225 all failed `extract` `timeout` 6 h apart on 24, 34, 40 units (same units plus new ones). | Read the three `status.json` and `units.json`: unit lists nest (24 in 34 in 40, counted by script). |
| G2 One ready run pauses background curate of every project for any time. User sees only the notice. | A ready run nobody reviews (`bg.mjs:46`, SKILL.md "No expiry"). | stuck run | code | Plant a ready `status.json` in a temp cache and call `gate()`. |
| G3 Breaker is global and counts manual runs: the last 2 ledger lines, any project (`run-state.mjs:130-133`). `preflight:` errors are class infra (`run-state.mjs:18`), so two slow-router starts silence background curate until a manual `drive` succeeds. | Router slower than the 30 s preflight cap twice in a row. | stuck run | observed once: 20261114-005205-prepfail `preflight: haiku (role-fast) timeout`, class infra (breaker needs 2). | Append two failed infra lines to a temp `runs.jsonl`, call `gate()`: refuses `breaker`. |
| G4 `writeStatus` and `writeJson` are not atomic (`util.mjs:9-12`). A reader that hits the truncated file gets `null`. `status` then prints `run <id> null` and returns exit 0, which the skill reads as ready (`drive.mjs:155-168`). | `status --wait` poll lands while the driver rewrites `status.json`. | wrong data | probe: a tight write loop and a read loop gave 1978 null `runState` of 34653 reads. Real poll rate is 5 s, so the real odds are far lower. | Rerun the probe loop; or make `writeJson` write tmp plus rename and see the null count go to 0. |
| G5 A driver whose lock went stale and was reclaimed later runs `releaseLock`, which removes the new owner's lock without an owner check (`lock.mjs:26`). A running run reads `failed` after 3 h of wall clock (`run-state.mjs:40`, `lock.mjs:6`). | Laptop asleep over 3 h in the middle of a run. | stuck run | code | Fake the lock mtime 4 h back, take the lock, call `releaseLock` from the first holder: the second is unlocked. |
| G6 `takeLock` creates the lock dir and then writes `owner`; a write error returns false and leaves the dir (`lock.mjs:13`), so the lock stays 3 h. | ENOSPC or a read-only cache at lock time. | stuck run | code | Make `owner` unwritable in a temp dir (dir mode) and call `takeLock`. |
| G7 `TEXT.budget` still names the removed spend cap (`bg.mjs:83`). `pruneRuns` keeps dirs without `status.json` forever (`run-state.mjs:105`). | After PR #427, and for old run dirs. | cosmetic | observed: 77 of 112 run dirs have no `status.json`. | `ls` the cache. |
| G8 Background curate takes only the oldest batch per review cycle (`prep.mjs:105-111`, `bg.mjs:46`), so uncurated logs pile up while a run waits for review. | More than one batch of logs and a slow reviewer. | cosmetic | observed: latest run holds 39 units in one batch; the gate counts 5 settled logs as the start threshold (`log-list.mjs:37`). | `bank curate prep --project p` on a bank with 100 logs. |
| G9 `drive` reports "driver exited 1 before creating a run; see bg.log" after a preflight failure, but `bg.log` is empty and the reason sits only in the `-prepfail` run dir (`drive.mjs:103-104`, `driver.mjs:51-55`). | Router down or bad model alias at `drive` time. | cosmetic | probe: `drive` against `http://127.0.0.1:9`: message points to an empty `bg.log`; `status.json` of the prepfail dir holds `preflight: haiku (role-fast) fetch failed`. | Repeat the probe. |

## 2. Preflight (`preflight.mjs`)

| finding | trigger | consequence | evidence | confirm by |
|---|---|---|---|---|
| P1 Preflight proves only a 16-token streamed call per alias within 30 s (`preflight.mjs:15-19`, config `curate_preflight_ms` 30000). It cannot see mid-run faults such as a 200 reply that is not a Message, which cost a drafter retry. | Router healthy at start, faulty during a long call. | wasted cost | observed: run 20261112-125343 drafter#2 `API returned an empty or malformed response (HTTP 200)`. | Read `roles.jsonl` of that run. |

## 3. Prep (`prep.mjs`, `sections.mjs`, `log-list.mjs`)

| finding | trigger | consequence | evidence | confirm by |
|---|---|---|---|---|
| R1 A live session idle more than 45 min with no `closed:` is not fresh (`log-list.mjs:34`, `log_fresh_ms` 2700000) and is curated and archived while the user is still in it (`prep.mjs:66`). | A long think or a meeting pause, then the background gate runs. | data loss | probe: an open log idle 50 min entered the run as a unit. Consequences in C1 to C3. | Repeat the probe with `utimes` on the log. |
| R2 `##`-style headings are invisible: `sliceSections` needs `Lessons:` plain (`sections.mjs:17`, protocol `protocol/log.md:10`), so a log with `## Lessons` has no curatable lines. `prep` routes it to noise (`prep.mjs:77-85`) and `commit` archives noise (`archive.mjs:36-41,176`). The extractor never sees those bullets. | An agent writes the log with `##` headings. | data loss | probe: scan of `~/bank/work` found 13 logs holding 80 bullets under `##` Lessons/Facts/Failures only; 2 still in `log/` (da-etl-catalogue-discovery 2026-11-12, vector-search 2026-11-12), 11 already in `archive/`. Whether stub signals still gave those sessions a claim was not checked. | Run `prep` on a temp bank with one `## Lessons` log: `1 noise, 0 units`. |
| R3 Any line of the form `Word:` ends the current section (`sections.mjs:17-20`). A heading-like line inside Lessons or Facts hides the lines after it. | A bullet continuation such as `Because: ...` at line start, or a free heading such as `Decisions:`. | data loss | probe: `Because:` line dropped lines 3 and 4 of the sample; the real bank has 1 hidden bullet under `Decisions:` (luna-bank-framework 2026-10-27-1738-overview-design.md). | Rerun the probe script. |
| R4 One unit larger than the batch budget forms a batch alone (`prep.mjs:98-102`, `BATCH_BUDGET` 40000 chars). Oldest-first order (`prep.mjs:89`) puts it at the head of every `--one-batch` run, so one poison unit can block all newer logs. | A log with a very large Lessons or Facts block. | stuck run | code | `prep --budget 100` on a temp bank with a 5 kB unit: batch of 1 repeats. |
| R5 `--skip-session` keeps only the last value when repeated (`index.mjs:36`). | `--skip-session a --skip-session b`. | cosmetic | probe: with `aaaaaaaa` then `bbbbbbbb`, only `bbbbbbbb` was skipped (`skip session bbbbbbbb: 3 files`); the `aaaaaaaa` log stayed in the run. | Repeat the probe. |
| R6 Two logs of one session both carry the session's stub, so the stub signals enter the batch twice (`sections.mjs:104-113` pairs by `session:` per log). | A session that wrote two logs. | wasted cost | probe: both units carried the same stub in `units.json`; duplicate claims are code-only. | Run `prep` on the probe bank, count `=== UNIT` blocks that include the stub text. |

## 4. Extract (`runner.mjs`, extractor prompt) and validate (`validate.mjs`, `schema.mjs`)

| finding | trigger | consequence | evidence | confirm by |
|---|---|---|---|---|
| E1 Extractor timeout is not retried (`driver.mjs:105` retries only output errors) and loses its cost (`runner.mjs:129` returns no `costUsd`, `driver.mjs:250` counts 0). The run fails at `extract`. User sees `failed extract timeout` and a ledger cost of $0. | Batch of about 20 kB or more under the old 300 s cap; cap now 600 s (config `curate_extractor_ms`). | wasted cost | observed: 13 failed extractor calls, 8 `timeout`, all at 300 s; 8 timeout calls have no `costUsd`; ledger shows $9.18 of $10.54 total spent on failed runs. After PR #428 one run succeeded in 257 s on 38.7 kB; no 600 s datapoint. | Time a full 40 kB batch; read `role-extractor-*.json` sizes (the timeout stdout is 0 bytes). |
| E2 Validate does not check coverage: it needs a candidate array per unit and valid fields only (`schema.mjs:23-26`). A skipped line is silent. | Haiku skips lines. | data loss | observed by script: 168 of 1785 bullet lines (9%) across 53 validated batches have no candidate; in the latest run, the first 9 of 19 uncovered lines are stub `- tool errors: N` count lines, the other 10 not read. My counter treats every `- ` line as a claim line, so the true rate is lower. | Diff bullet lines against `batch-k.json` lines for one run and read every miss. |
| E3 Per-call budget stops a call and the run: `--max-budget-usd 5` (`runner.mjs:17-19`), class infra by name (`run-state.mjs:18`). | A very large batch. | wasted cost | observed once: run 20261108-192815 `error_max_budget_usd` after 183 s. | Read that run's `roles.jsonl`. |
| E4 Typo or not-yet-onboarded scope is dropped silently as `unknown-project:<s>` (`schema.mjs:47-51`); the user sees only a DROPS count. | Extractor writes `luna-bank-fw` or a new project name. | data loss | probe: `luna-bank-fw` became a drop with 0 errors; observed: 9 such drops (`syzon-system` 7, `customer-data-science` 2), neither project has a `work/` or `knowledge/` dir. | Repeat the probe. |

## 5. Grep (`repo-grep.mjs`) and inputs (`inputs.mjs`)

| finding | trigger | consequence | evidence | confirm by |
|---|---|---|---|---|
| X1 A keyword that starts with `-` is passed to `rg` as a flag (`repo-grep.mjs:171,193`). `rg` exits 2 and the code reads that as zero hits (`repo-grep.mjs:175,197`), so the writer sees no repo evidence and can write a note that the repo already holds. | A claim naming a flag in backticks, such as `--effort` or `--bare`. | wrong data | probe: `extractKeywords` returned `--effort`, and `rg --fixed-strings --effort dir` printed `rg: unrecognized flag --effort`, status 2. | Run the probe, then `rg --fixed-strings -e --effort dir`. |
| X2 Repo root falls back to the raw cwd or listed path when it is not a git repo (`repo-grep.mjs:65-68,88-91`). `rg` then scans that tree up to 10 s per call (`grep_ms`), about 3 calls per keyword; a timed-out `rg` also reads as zero hits (`repo-grep.mjs:175,197-204`). The CLI cap is 300 s (`driver.mjs:18`). | A stub whose `cwd:` is `~` or `/`. | stuck run | code. Timing on this repo: estimated 67 s for 104 claims (57 ms per keyword for 2 of the 3 calls, 3519 spawns), so about 0.65 s per claim and the cap needs about 460 claims. | Plant a stub with `cwd: $HOME` in a temp bank and run `grep`. |
| X3 A truncated or invalid line in `curate/decisions.jsonl` fails `inputs` (`inputs.mjs:19`) and `commit` (`commit.mjs:112`, after apply wrote rules), for every project. The ledger write is not atomic and has no lock (`ledger.mjs:69-73,118-122`). | Kill during a ledger write, or two sessions writing the ledger. | stuck run | probe: a one-line file `{"layer":"rule"` gave `bank: curate inputs: curate/decisions.jsonl:1: invalid JSON`. Trigger is code only. | Repeat the probe through `drive` and watch it loop on the 6 h cooldown (G1). |

## 6. Writer and drafter (`driver.mjs`, prompts)

| finding | trigger | consequence | evidence | confirm by |
|---|---|---|---|---|
| W1 Drafter and writer timeouts end the run at `write` or `draft` and the killed call logs no cost. | Drafter over its cap (600 s at the time, now 900 s). | wasted cost | observed: 5 failed drafter calls of 23, all at 600 s; runs 20261113-035317 ($2.08) and 20261113-042304 ($1.17) failed `draft timeout`. | Read both `status.json`. |
| W2 A retry whose output file already exists can fail as "stale": the model says it wrote, but the file mtime is older than the call start (`runner.mjs:140`). Cause not confirmed; the runner note says Edit with empty `old_string` creates a file (`runner.mjs:25-26`), which may not overwrite an existing file. | Writer or drafter retry after a first attempt left a valid-but-rejected file. | wasted cost | observed: run 20261113-055127 writer#2 `stale`, 123 turns, $2.44, run total $5.94. | One live retry call on a run dir that already holds the output. |
| W3 Verify accepts a quote of the right shape without checking it exists (`verify.mjs:229-230`): `user <date> "<any text>"` and `commit <hex>` pass. | A drafter that invents a user quote. | wrong data | probe: draft with `user 2020-01-01 "I never said this at all"`: `verify` exit 0. The reviewer sees `quote:` in `apply --show` and is the only check. | Repeat the probe; add a log-text check. |
| W4 Summary over 80 chars is only a warning (known), so long summaries reach committed notes. | Writer summary of 81 chars or more. | cosmetic | observed: 6 `note frontmatter summary over 80 c` warnings in 63 `summary.txt` files. | Count warnings in `summary.txt`. |

## 7. Repair and verify (`repair.mjs`, `verify.mjs`)

| finding | trigger | consequence | evidence | confirm by |
|---|---|---|---|---|
| V1 Repair deletes staged notes that no manifest entry names or whose entry is a skip (`repair.mjs:38-50,64-67`). A manifest that lost an entry loses its staged note; verify then reports the missing claim and the role retries once. | Writer manifest with a dropped entry. | wasted cost | code; observed verify#1 of run 20261112-174106 `orphan staged note`. | Remove one manifest entry in a temp run dir, run `repair`. |
| V2 Verify lists a failing role's error lines only once more (`driver.mjs:180-196`); two failures end the run. | A role that fails the same check twice. | stuck run | observed: 2 runs ended on `verify#2`, (20261109-092947 trailing JSON text, 20261110-050009 summary and missing claim), both causes now repaired or warn-only. | `bank curate status <run> --why` on current failed runs. |

## 8. Apply (`apply.mjs`)

| finding | trigger | consequence | evidence | confirm by |
|---|---|---|---|---|
| A1 A declined draft counts as resolved, so `commit` archives its source (`archive.mjs:132-134`). The decline is recorded (`apply.mjs:414`) but the lesson cannot be extracted again once the source is archived (known, confirmed). | The user answers `n` with a reason. | data loss | code | Decline a draft in a temp run, commit, look for the source in `log/`. |

## 9. Commit and archive (`commit.mjs`, `archive.mjs`, `publish.mjs`, `sync.mjs`)

This section answers the user question "what if the log or stub is updated during curate, does curate fail".
Answer: no failure and no warning; main at d8ea4fbb has no check between prep and archive.

| finding | trigger | consequence | evidence | confirm by |
|---|---|---|---|---|
| C1 New lines in a unit log or stub after `prep` are archived unread. `prep` copies the text into `batch-k.prompt.md` (`prep.mjs:94,116`); `commit` archives every file of the run whose outcomes are resolved (`archive.mjs:176`), with no content check. User sees `committed <sha>: ... 2 logs` and nothing else. The archived file is never scanned again, so the new lines are never curated. | A session adds a Fact or Lesson between `prep` and `commit` (a run takes 1 to 25 min plus review time); same for a stub rewritten by `log-stub`; same for `drive --resume`, which reuses the old batch output (`driver.mjs:101`, SKILL.md:37). | data loss | probe: appended `- fact TWO added after prep` after `prep`; validate, verify, apply and commit all succeeded; `archive/<log>` holds the line; the prompt had 0 mentions. History: the guard `unit file edited during run` fired once (run 20261113-055127 verify#1) and PR #429 removed it (commit 1fbd4566). | Repeat the probe; compare `batch-k.prompt.md` with the archived file. |
| C2 After archive the session continues. The agent appends by path and the old file is gone, so the new text lands in a new headerless partial log (see C3 probe). A stub is rebuilt from the whole transcript and looked up only in `log/` (`log-stub.mjs:216`), so it is written again under a new or same name; signals come from the whole session (`log-stub.mjs:221`, `ERROR_AT` 1 at `log-stub.mjs:30`). The next run extracts those signals again. | Session resumed after its run committed. | wasted cost | probe: archived stub, then `log-stub` SessionEnd: a fresh stub appeared in `log/` (14 lines); `prep` took it as noise because that stub had no tool errors. With signals it would be curated again (code). Same-name collision: `archiveOne` picked `<name>-1.md` and kept both (probe, `archive.mjs:13,205-208`), so no overwrite. | Probe with a transcript that has a tool error; count repeated claims. |
| C3 A write racing `archiveOne`'s rename (`archive.mjs:200`). An open file handle follows the inode into `archive/`; a write by path creates a new `log/<name>` with only the new text; the instant between rename and link has no file at the path (`log-stub.mjs:224` skips closing a missing file). | A session writes at the moment `commit` archives it. | data loss | probe: open-handle write `NEW-by-open-fd` landed in `archive/a.md` and the receipt named `a.md`; by-name write created `log/a.md` holding only `NEW-by-name-after-rename`. Window is microseconds, so odds are low. | Repeat the probe (it uses the `afterPriv` hook). |
| C4 No hard links: `archiveOne` has no fallback for `EPERM`, `ENOTSUP` or `EXDEV` (`archive.mjs:204-214`) while `publishNew` has one (`publish.mjs:33-38`). `commit` fails on every rerun, the file stays hidden as `.<run>.<file>.moving` in `archive/`, and the ledger and rules are already written (`commit.mjs:112,118`). | A bank on exFAT or a network volume. | stuck run | probe with `fs.linkSync` mocked to `EPERM`: `archive cannot safely publish b.md: operation not permitted`; `log/` lost `b.md`, `archive/` holds `.r1.b.md.moving`. Not tried on a real volume (APFS here has links). | Mount a FAT image and run `commit`. |
| C5 Sync swallows failure: a failed rebase or push returns 0 (`sync.mjs:153,156,163,175`), so `committed.txt` is written for an unpushed commit. A file held back by the secret scan stays out of the commit while its sources are archived (`sync.mjs:67-73`, `commit.mjs:118`); if every file is held, no commit has the `run:` line and `commit` fails on each rerun (`commit.mjs:146-149`). | Remote ahead with a conflict; a note that matches a secret pattern. | wrong data | code | In a temp bank plant a note with a token-shaped string and run `commit`. |
| C6 Sync stages the whole bank (`sync.mjs:61`), so one curate commit also carries other sessions' uncommitted files under the curate message. | Another session editing the bank during commit. | cosmetic | code | `git show --stat` of a curate commit. |

## 10. Resume, lock, status and wait, decisions ledger

Resume: `drive --resume` reuses finished roles and parsing batch outputs (`driver.mjs:81-86,101`); it does not look at the log again (C1).
Lock and status rows are in section 1 (G4 to G6).
Ledger rows are in section 5 (X3).

## Guarded (checked, code already handles it)

- **Model alias or key errors** (observed 3 calls `claude-haiku-5-5`, 1 call 401): the streamed preflight now fails them in seconds (`preflight.mjs:15-19`), and the failed run is recorded (`driver.mjs:51-55`).
- **JSON in a fence or with trailing text:** `cleanJson` repairs it (`repair.mjs:22-35`); two fences or a second value go to a retry (probe: `[1] [2]` returns null).
- **Model says "wrote" without writing:** the runner flags missing or stale output (`runner.mjs:136-157`).
- **Hung role:** the whole process group is killed at timeout (`runner.mjs:117-123`).
- **Roles writing outside the run:** Edit and Write are scoped to the run dir, Bash is disallowed (`runner.mjs:61-65`); notes are staged and only `apply` promotes them (`apply.mjs:121-169`).
- **Concurrent writer creating a target at apply time:** `publishNew` throws `EEXIST` and keeps the other file (probe), apply names the target and exits 1 (`apply.mjs:391`), the journal records landed targets (`apply.mjs:385-396`, `recoverApply` at `apply.mjs:69-77`), and a staged note whose target exists is refused (`apply.mjs:140-141,150`).
- **Target changed since run start:** drafts drop, notes are refused, sources stay in `log/` (`apply.mjs:99-113`, `apply.mjs:142`).
- **Crash in the middle of an archive move:** rerun resumes from the private name and finishes (probe: crash after rename, rerun gives `dest a.md`).
- **Name collision in `archive/`:** suffix `-1` and no overwrite (probe, `archive.mjs:205-208`).
- **No hard links for a new file:** `publishNew` falls back to an exclusive open (probe with `EPERM` mock, `publish.mjs:33-38`).
- **Wrong draft numbers:** `--yes` is refused when the list changed since `--show` (`apply.mjs:331-335`); a decline without a reason is refused (`apply.mjs:361-371`).
- **Commit finds its own sha:** by an anchored `run:` line (`commit.mjs:146`); a rerun after a failed sync repeats the ledger merge and archive idempotently (`commit.mjs:104-118`, receipt at `archive.mjs:192-196`).
- **Run overlap:** logs held by an open run are skipped by `prep` (`prep.mjs:49,55`) and by the gate count (`bg.mjs:28`).
- **Own-log-line quote:** verify rejects a quote that cites the claim's own log line (`verify.mjs:244`).
- **`--skip-session` without a value or under 8 chars:** exit 2 (`prep.mjs:40-43`).
- **Lock double take:** `mkdir` is atomic and a stale lock is reclaimed by one rename (`lock.mjs:9-21`).

## Top 5 by severity

1. **C1** silent loss of lines added after `prep` (data loss, probe): reproduced on main, no warning.
2. **R2** `##`-heading logs are read as blank and archived as noise (data loss, probe on real bank): 13 logs, 80 bullets, 11 already archived.
3. **G1** the oldest batch fails again every 6 h with no cost shown (wasted cost, observed): three identical runs in a day, and a poison unit (R4) would never clear.
4. **W3** verify accepts an invented user quote (wrong data, probe): the human reviewer is the only check.
5. **X3** one bad ledger line blocks `inputs` and `commit` for every project (stuck run, probe): the write is not atomic and has no lock.
