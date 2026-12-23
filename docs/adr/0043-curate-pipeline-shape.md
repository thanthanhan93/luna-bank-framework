# 0043: Curate pipeline shape: split roles, script mechanics, user gate, background runs

- **Status:** accepted; the decline-reason decision is superseded by [ADR 0049](0049-curate-review-reasons.md) (proposals below, all merged: merged = accepted, ADR 0039 "Proposal status"; wayfinder `docs/wayfinder/curate-simplify/` tickets 01-04 resolved 2026-11-13; bank docs `bg-proposal`, `ledger-plan` settled by the user).

  > Update (2026-12-22, LBF-336): the curate knowledge branch is removed. The writer role, the grep step, `write/manifest.json`, note staging and apply, `--veto-notes`, and the writer half of verify and repair are gone; the extractor reads only `Lessons:` and `Failures:` and emits only `lesson` candidates. Curate keeps rules and learned skills; the session that verifies a fact writes the knowledge note itself at once (`prompts/protocol/knowledge.md`). This supersedes the writer parts of decisions 3, 5 and 10, and the `knowledge/` half of decision 15.
- **Date:** 2026-11-14
- **Source:** `docs/proposals/2026-*-<stem>.md`, cited as `<stem>:<line>`: `curate-reread`, `curate-prep-all`, `curate-rule-prompt`, `session-close-curate`, `curate-protocol-review`, `curate-role-split`, `curate-agents-dedup`, `curate-simplify`, `curate-declined-ledger`, `curate-funnel`, `curate-skill-route`, `curate-writer-writes-once`, `curate-runner-patch`, `curate-prep-stub-drop`, `curate-backlog-split`.
  `wf/0N` = `docs/wayfinder/curate-simplify/0N-*.md`.

  > Update (2026-11-28): `docs/wayfinder/curate-simplify/` was removed in commit `e4608bcb` (also cited in lines 3 and 64-74 via `wf/0N`).
  Bank docs under `~/bank/work/luna-bank-framework/docs/`: `bg-proposal` = `docs/proposals/2026-11-08-background-curate-cli-neutral-proposal.md`, `bg-report` = `~/bank/docs/luna-bank-framework/reports/2026-11-08-background-curate-cli-neutral-report.md`, `headless-report` = `~/bank/docs/luna-bank-framework/reports/2026-11-09-curate-headless-alternatives-report.md`, `ledger-plan` = `~/bank/docs/luna-bank-framework/reports/2026-10-30-curate-decision-ledger-plan.md`.
- **Builds on:** [0032](0032-memory-bank.md) (one bank, RULES change only with user approval, amendment "background curate"), [0033](0033-curate-trace-and-signals.md) (trace and stub signals), [0035](0035-session-error-signals.md) (error text in signals), [0040](0040-rule-skill-boundary-retrieval-reachability.md) (rule/skill boundary the drafter applies).
- **Spec:** [curator](../spec/memory/curator.md) owns steps, files, timeouts and failure paths; this ADR says why.

## Context
- One agent ran all eight curate steps in one context: commit `87814eb` claimed 24 knowledge writes, about 14 unchanged, and deleted the source logs in the same commit (`curate-role-split:15-18`).
- 55 paths across 35 curate commits landed outside bank target areas (`curate-role-split:20-24`).
- An audit of 20 logs found about 44 missed points (`curate-role-split:33-35`).
- Run 20261028-053924 cost $8.64 for 1 approved rule of 33 drafts; 47% of claims dropped, mostly from `Open:`, `Done:` and stub sections; 7 of 15 notes duplicated repo docs (`curate-funnel:9-21`).
- In-session curate cost 1-8 USD per run in the main session and relied on the user remembering (`bg-report:142`).

## Decisions

1. **Role split:** each curate role does one kind of judgment on one input with one bounded write area, in its own process; no single-context fallback (`curate-role-split:53-55,123`; `curate-simplify:30`; roles table `curator.md:41-47`).
   - Rejected per-log full curate: high token cost, duplicate cross-log writes (`curate-role-split:45`).
   - Rejected per-target agents reading all logs: high context, misses scale with log count (`curate-role-split:46`).
   - Rejected one agent with a tighter or split prompt: prompt splits alone showed no effect (`curate-role-split:48,245-248`).
2. **Agents judge, the script does mechanics:** ids, id-set checks, file checks, copies, diffs, the ledger and the commit body come from code, never from an agent (`curate-simplify:29`; `curate-role-split:146`).
   - Rejected agents self-checking instead of `validate` and `verify`: the user kept the script checks (`curate-simplify:138`).
   - Rejected the script deriving writer status from a hash snapshot: script too heavy (`curate-simplify:136`).
3. **Funnel:** prep slices only the durable-claim sections at read time (`curator.md:164`); the extractor only labels and filters; one writer and one drafter see all claims of their kind and judge worth, the writer against repo grep hits (`curate-funnel:36-44,53-57,59-64`).
   - Rejected the dedup stage: grouping moves to the single judge who sees all claims of a kind (`curate-funnel:54-55`).
   - Rejected extractor `in-repo` guessing: the extractor has no repo access (`curate-funnel:29,42`).
   - Rejected the todo branch: undone work enters the backlog in the session (`curate-funnel:41`).
4. **Role prompts:** agent files are the only role contract, and the task prompt carries run data plus the role's protocol slice, never a full protocol Read (`curate-agents-dedup:41-49`; `curate-funnel:47-51`; `bg-proposal:42`).
   - Rejected pasting the whole protocol: output tokens scale with batches (`curate-agents-dedup:88`).
   - Rejected copies plus a match test: two owners (`curate-agents-dedup:88`).
   - Rejected a SubagentStart hook: non-curate agents do not need it (`curate-agents-dedup:88`).
5. **User gate:** a rule or skill reaches the bank only after the user's y/n/e on its exact staged text; notes are shown and promoted unless vetoed (`curator.md:331-333`; `bg-report:165`).
   - Rejected agent writes with a batched revert: 0032 requires y/n per RULES change, and loaded rules reach parallel sessions before a revert (`curate-rule-prompt:20-21`).
   - Rejected a merge at apply by an agent: an extra paid role, and the user no longer approves the exact text written (`wf/03:27`).
   - Rejected append-only snippet edits: new apply code, and a lesson cannot merge into the line it refines (`curate-skill-route:42`).
6. **Skill route:** the drafter gives each lesson group one destination (rule, learned skill or skip) and never edits a framework skill (`curate-skill-route:21-24,29`).
   - Rejected a separate skill drafter: two agents could disagree and split one group (`curate-skill-route:25`).
7. **Decision ledger:** a later lesson with the same root cause as a declined draft is drafted again and shown with its history, never auto-skipped; the ledger and the `declined_before` tag are ADR 0033 decision 3 (`0033-curate-trace-and-signals.md:20-22`), and the stored reason is the user's own (`curate-declined-ledger:22-33`; `ledger-plan:14-19`; `curator.md:77,332`).
   - Rejected skipping a ledger match (recommended 1B): the user chose to see each recurrence with date and source (`curate-declined-ledger:44-47,67`).
   - Rejected a rule file with `status: declined`: the loader would load it (`curate-declined-ledger:63`).
   - Rejected parsing commit bodies: they hold paths only (`curate-declined-ledger:64`).
   - Rejected scanning `.cache/curate/`: local to one machine (`curate-declined-ledger:65`).
   - Rejected resurfacing after N repeats: a user `n` is a judgment, not missing evidence (`curate-declined-ledger:66`).
   - Rejected per-layer ledger files: violates ADR 0037 and pollutes knowledge search (`ledger-plan:14`).
8. **Background runs:** each CLI starts the mechanical stages at session start or by hand, and a finished run waits for the user's review; lock and ready-run rules live in `curator.md` "Run states and windows" (`bg-proposal:22-48`; `bg-report:162-165`; `wf/03:17`).
   - Rejected a Claude-only rebase of PR 195: leaves opencode and pi unsolved (`bg-report:136`).
   - Rejected session end: opencode has none, and the closing session's logs are not settled (`bg-report:139`).
   - Rejected turn end: redundant with session start, pays the gate every turn (`bg-report:140`).
   - Rejected cron or launchd: router likely down, token not in env, silent failures (`bg-report:141`).
   - Rejected doing nothing: 1-8 USD per run in the main session and relies on remembering (`bg-report:142`).
   - Rejected a 7-day expiry and a per-project lock: the gate already stops pile-up; knowledge and INDEX are shared (`bg-report:163-164`).
9. **Runner:** each role is one `claude -p --bare` process on 9router behind a one-function seam, patched for model mapping, drafter skill reads and output checks rather than replaced (`bg-report:161`; `headless-report:43-46`; `curate-runner-patch:8-22`).

   > Update (2026-12-12): `curate.backend` selects `claude` (default) or `agy` (`agy -p --sandbox`, Antigravity CLI). Both go through the same start gate (agy refuses `no-agy`), the same driver preflight (agy: `agy models` lists the three configured models) and a Read scope for the bank; the scope is enforced on claude and not on agy (a live probe read outside the allow entries). agy has no dollar cap; its cap is the agy quota. Owner decision: `~/bank/work/luna-bank-framework/docs/lbf-151-weekend-system-audit/2026-12-12-owner-decisions-decision.md`.

   > Update (2026-12-23, LBF-348): the default of `curate.backend` is now `agy` (extractor `gemini-4-hydrogen-high`, drafter `gemini-4-neon-medium`); an explicit `BANK_CURATE_BACKEND=claude` still selects the claude runner.

   > Update (2026-12-23, LBF-355): the runner's bank-wide mtime scan after an agy role call (`findOutOfRunWrites`) is removed: a bank write by another process during the call failed the role, and the scan could not tell agy's write from any other writer. An agy write outside the run dir still fails the call through the macOS `sandbox-exec` profile (`bin/infra/agy-sandbox.mjs` denies `file-write*` outside the write dirs) and the `write_file`/`edit_file` stream watch (`agyStuckWatch`).
   - Rejected a runner per CLI: three sandbox stories, opencode cannot disable plugins (`bg-report:137`); agy is the exception because it is in live use (the last 4 runs used it) and the one seam carries it.
   - Rejected `opencode run`: path scoping and cost unverified, fixes no observed cause (`headless-report:49`).
   - Rejected `pi -p` json: reported success on an error stop (`headless-report:50`).
   - Rejected a direct 9router call: rebuilds an agent loop; reversal conditions not met (`headless-report:51`).
10. **Writer model:** the writer runs on sonnet with its prompt unchanged (`curate-writer-writes-once:101-104`).

    > Update (2026-12-22, LBF-336): the writer role is removed; sessions write knowledge notes themselves. See the update under Status.

    - Rejected haiku with a new prompt: 70% of baseline tokens, one double write (`curate-writer-writes-once:105`).
    - Rejected sonnet with a new prompt: no token gain, two summaries over 80 chars (`curate-writer-writes-once:106`).
    - Deferred, not rejected: a judge plus writer split and a scripted write step, as larger changes (`curate-writer-writes-once:63-64`).
11. **Source lifecycle:** curate never deletes a log or stub; commit moves a file to `log/archive/` only when every outcome it sourced was applied, declined or skipped, and a file with a dropped outcome stays in `log/` (`curate-role-split:130`; `wf/01:18-21`; `wf/03:18-19`; `wf/04:47-51`).
    - Apply drops an outcome whose bank target changed since `startCommit` (`wf/03:18`).
    - Rejected delete after curate: loses `recent` history and the transcript pointer (`wf/01:25`).
    - Rejected holding a log while a tagged item is open: holds logs naming a long-lived parent (`wf/01:25`).
    - Rejected `keepSrc` and a later apply overwriting a changed target: each loses a claim or an edit (`wf/03:27`).
    - Rejected one ready run alone: no rule for edits made while it waits (`wf/03:27`).
    - Rejected re-reading bank targets before archiving: apply's copy already proves it (`wf/04:64`).
12. **Integrity checks:** a failing role gets one retry with its errors before the run fails; repair and verify detail lives in `curator.md` "10. Repair and verify" (`wf/04:26-32,40-41`).

    > Update (2026-12-23, LBF-355): a closing run now prints every dropped lesson with its reason (all validate drops: `no-lesson`, `unknown-project:<s>`, `invalid: <problem>`, plus `apply/dropped.json` entries) and every claim the drafter left out of its drafts (`omitted claim <id> not in any draft: <claim>`), and `bank curate status <run> --why` prints a `drops` and an `omitted claims` section for any run state, because a run that closed after leaving a lesson out gave the owner no reason. A run that failed only at `commit` with 0 non-skip drafts can finish without curating again: `bank curate drive --resume <run>` skips preflight and the curate steps (no role or step call) and runs only `apply --yes none` then `commit`, and `apply --yes none` / `commit` reruns are allowed; other failed runs, or failed-at-commit runs with a non-skip draft, stay refused. `drive --resume` prints the resumed run's status (`run <id> <state>`) and its exit code when the child exits 0 with the run updated, not `nothing to curate`; a closing run whose pending changes another session already committed still finishes and stamps the HEAD sha (decision 14).
    - Rejected no retry: a model-fixable shape error would restart the whole run (`wf/04:64`).
    - Rejected retrying only the named entries: new merge logic (`wf/04:64`).
    - Rejected log-change checks at three stages or at commit: the user accepts missed mid-run updates (`wf/04:64`).
    - Removing the daily spend cap: rationale not recorded beyond the user's order (`wf/04:56,59`).
13. **Input eligibility by file age: a log or stub becomes eligible 4 hours after its own last update, item status plays no part, and logs and stubs are selected independently with no log-stub pairing** (owner, 2026-11-13, `wf/01:14-23` and `wf/02:18-26`; code pending: today's code still pairs logs with stubs and uses the 45 min and 1 h windows, `curator.md:14-16`).

    > Update (2026-11-28): `bin/feature/curate/prep.mjs:59` still pairs logs and stubs via `pairUnits()`, and `bin/entity/log-list.mjs:60-68` uses `windows.session_idle_ms` (default 7200000 ms / 2 hours, `config/defaults.json:60`) alongside PID and `closed:` checks.
    - Rejected: keep pairing - the unit waits on the younger file (`wf/02:30`).
    - Rejected: pair only when both are eligible - two paths, keeps `pairUnits()` (`wf/02:30`).
    - Rejected: reading the stub's `item:` - present on 74 of 827 stubs (`wf/01:25`).
    - Rejected: a pid or `ended:` marker - misses crash and resume (`curate-reread:16`).
    - Rejected: reading only `git diff` of a recreated log - misses stubs and renames (`curate-reread:14`).
    - Rejected: `/curate --now` - cannot tell a finished log from a live one (`session-close-curate:32`).
14. **Commit:** one run commits one project's logs in one `curate:` commit through `bank sync`; `bank check` problems warn and never halt (`curator.md:345`; `bin/feature/curate/commit.mjs:119-122`), because a bank file on disk is already live (`curate-protocol-review:150`); a possible secret is held back from the commit (`curator.md:357`).

    > Update (2026-12-23, LBF-355): `bank sync` removes a `.git/index.lock` older than `sync.index_lock_stale_ms` (default 60000 ms) only when the git-process probe positively finds no git process working in the bank (a sync or any other process there does not count), printing one stderr line `bank sync: removed stale .git/index.lock`; a fresh lock, a lock held while a git process works in the bank, or a lock while the probe failed, was denied or timed out (unknown, not "no git") is left in place (sync still exits 0 on the commit-failed line), because a killed sync left the bank unable to commit and a timed-out probe once deleted a live lock. Concurrent syncs serialize through the bank's `.cache/sync/bg.lock`: a second waits up to `timeouts.lock_wait_ms`, then prints `bank sync: another sync is running, skipped`, exits 0, and returns `unpushed: another sync is running` so `curate commit` reports `<sha> not pushed: another sync is running`, because two syncs raced on the same index. When `bank sync` makes no `run: <id>` commit because another session already committed the run's pending changes, `commit` writes `committed.txt` with the HEAD sha and prints `committed <sha>: <head> (already committed by another session)` instead of failing `no commit with run:`. The proof is what HEAD holds since the run's `startCommit`: an added archive copy of every archived log, a change to every approved target, and a ledger row with the claims of every skipped and declined draft; a change sync holds back as a possible secret may be missing while another one is there.
    - Rejected a clean working tree as that proof: deleting the pending archives and committing the deletion also leaves it clean, and an unrelated new log held back as a possible secret keeps it dirty.
    - Rejected options: rationale not recorded.

15. **Project scope: curate owns `knowledge/` and `rules/` of every project, and a claim for an unknown project is dropped as `unknown-project`:** sessions write points about other projects, so one run cannot be bound to one project's files (`curate-protocol-review:149,153,171-173`; `curator.md:21`).

    > Update (2026-12-22, LBF-336): curate owns `rules/` only; sessions write `knowledge/` notes themselves the moment they verify a fact. The `unknown-project` drop for a claim whose scope has no folders stays.

    > Update (2026-12-23, LBF-347): learned skills join rules under "of every project": a skill draft may target `skills/<scope>/<name>/SKILL.md` when `<scope>` is a bank project named by a claim in that draft, as it already could target `rules/<scope>/`.

    - Rejected options: rationale not recorded.

## Superseded
- Log snapshot commit and log deletion (0033 decision 2): replaced by one commit (`curate-role-split:140`), then by archive moves (`wf/01:21`).
- `curated: <run-id>` stamp (`curate-role-split:131`): replaced by the `log/archive/` folder (`wf/01:21`).
- Trace dedupe over the last 20 commit bodies (`curate-reread:18`): replaced by the ledger (`curate-declined-ledger:18,64`).
- `rules/declined.jsonl` (`curate-declined-ledger:24`): moved to `curate/decisions.jsonl` (`ledger-plan:14`).
- Three-way dedup stage and todo label (`curate-simplify:37-41`): removed (`curate-funnel:41,54`).
- Extractor on sonnet (`curate-role-split:213`): haiku (`curate-funnel:89`; `curator.md:43`).
- Drafter on haiku (`curate-funnel:89`): sonnet (`curator.md:45`); rationale not recorded.
- Freshness windows of 45 min for logs and 1 h of transcript age for stubs, with logs paired to stubs (`curate-reread:17-22`; `session-close-curate:16-27`; `curator.md:14-16`): replaced by decision 13 once its code lands; whether the `closed:` marker skip stays is not settled in `wf/01` or `wf/02`.
- Curate step 3 `backlog clean --apply` (`curate-backlog-split:18-19`): the todo branch is gone (`curate-funnel:41`) and `bank backlog clean` exits 2 (`bin/feature/backlog.test.mjs:182`).
- Prep removes a no-signal no-log stub with `git rm` and a `logs: drop no-log` commit (`curate-prep-stub-drop:19-20`): a noise stub is archived with the run (`wf/02:22`).
- Agent first-step protocol Read (`curate-agents-dedup:55`): role slices (`curate-funnel:47`).
- Orchestrator writes rules and `decisions.json` (`curate-role-split:102`): `bank curate apply` (`curate-simplify:112-115`).
- Main-session orchestrator runs the pipeline: one Node driver for both modes (`bg-proposal:40`).
- Node fetch runner (`bg-report:125`): replaced by round 2 (`bg-report:169`).
- `decline_hint` confirmed into the stored reason (`curate-funnel:69`): the user's own reason, hint never stored (`curator.md:332`).
- Commit with `git commit --only` and other work ignored (`curate-protocol-review:155-156`): `bank sync` adds every changed bank file (`curator.md:389`).
- `READY_CAP` and multi-run review: one ready run (`wf/03:21`).
