# Background curate, CLI-neutral (realign of PR 195)

Item: background-curate-outside-the-main-session.
Evidence and decisions:
- Bank report `~/bank/docs/luna-bank-framework/reports/2026-11-08-background-curate-cli-neutral-report.md`. R1-R4 hold the evidence; `## Decision update (round 2)` holds the final picks and supersedes `## Decision`.
- Wayfinder map `docs/wayfinder/bg-curate-cli-neutral/map.md` on branch `bg-curate-cli-neutral-1108`, with one resolved ticket per decision.

Status: settled 2026-11-08. The user answered the review expiry and agreed the lock and review points; the rest was delegated to the two thinkers' agreed picks. Waiting for the user's go to build.

## Problem

PR 195 runs curate's mechanical stages in the background only when the session's own CLI is Claude Code.
- Its gate refuses a run when `claude` is not on PATH.
- opencode gets no trigger.
- The PR is 54 files on module paths that main has since moved, so it no longer merges (R1).

The user opens new tabs constantly.
They want rules and skills still approved by them, in one review, at a time they choose.

## Change

1. **Trigger: session start, plus manual.**
   - Each CLI spawns a detached `bank curate --bg --quiet` at session start: Claude Code `SessionStart`, pi `session_start`, and opencode's per-session `context` miss branch behind its own per-session Set.
   - opencode's `setup` runs once per server, and its miss branch can retry after a failed lookup (`adapters/opencode/bank.js:65-66`), so the Set is needed.
   - Running `bank curate --bg` by hand starts the same driver.
   - No cron (wayfinder ticket 03).
2. **Gate and lock, carried over from PR 195.**
   - At least `CURATE_AT` (5) settled uncurated logs, no running or ready run, and a 6 h cooldown after a failure.
   - One global atomic lock (`mkdir`) across projects. In-session `/curate` takes it too. Tabs opened in a burst start one run; the rest exit in about 40 ms.
   - New checks: the 9router key is set and 9router answers.
   - The `claude` on PATH check stays: the runner is `claude`.
3. **Runner: `claude -p --bare` on 9router, behind a one-function seam.**
   - The child gets `ANTHROPIC_BASE_URL=$NINEROUTER_URL` and `ANTHROPIC_API_KEY=$NINEROUTER_KEY`, inherited from a zsh-started CLI.
   - Argv: the prompt right after `-p`, then `--bare --agent <role> --model <alias> --output-format json --max-budget-usd <B>`.
   - The result is the array entry with `type:"result"` (ticket 01).
   - Model aliases come from `ROLES`, not a hard-coded `haiku`.
   - `--bare` loads no hooks or plugins, so the child does not recurse (ticket 01).
   - Node direct to 9router replaces the runner only on a reversal condition (ticket 02).
4. **One pipeline for both modes.**
   - A Node driver runs prep, extract (parallel batches), grep, writer, drafter and verify. It replaces the main-session orchestrator.
   - In-session `/curate` runs the same driver in the foreground, or takes the ready run, then goes to review.
   - The agent files `curate-{extractor,writer,drafter}.md` keep their tools and stay the only role contract.
   - The writer gains a staged mode: in a run it writes notes only under `.cache/curate/<run>/`, not `knowledge/` (`curate-writer.md` step 3 writes straight into the bank today).
5. **Unattended stages write only to staging.** Nothing reaches `knowledge/`, `rules/` or `skills/` before review.
6. **One review, with no expiry.**
   - SessionStart in every CLI shows "curate run <id> ready (<age>)", or "bg curate skipped: <reason>" or "failed: <step>".
   - While a run is ready the gate starts no new run, so unreviewed runs never pile up. There is no 7-day expiry.
   - `/curate review` drops and releases units whose target changed since the run started, promotes staged notes unless vetoed, takes y/n/e on rule and skill drafts, then runs apply and one commit.
7. **Port, not merge.**
   - Build on main's `bin/feature/curate/` and `bin/entity/` layout.
   - Port PR 195's gate, lock, `status.json`, staging, `BANK_BG`, prep dedup, staged-note promotion, and verify's orphan check, with the gate and lock tests first.
   - The driver writes `status.json` after each agent exits and checks staged files against the manifest, so an agent cannot fake a receipt.
   - Close PR 195 when the new PR opens, and cite its smoke in the new body.
   - Amend ADR 0032 ("curated manually") and `docs/spec/memory/curator.md:9` ("Manual only") for the automatic trigger.

## Cost (R3, estimate)

- **Today, in session:** 1.0-8.0 USD per run. The main-session orchestrator is 10.97 of 27.34 USD over 8 runs; that share includes the review turns and cannot be split.
- **After the change:** the driver does the orchestrator's prep and dispatch work at no model cost, with either runner.
- **Role calls:** extractor, writer and drafter are about 13.7 USD over 8 runs. Under `claude -p` they keep their tool loops, so this stays roughly the same.
- **Measure:** the first 3 real runs record `costUsd` per role in `status.json`, and the caps in `ROLES` are tuned from them.
- **If 9router is flat-billed:** the gain is the main session's context and the user's time, not USD.

## Checks in the plan

- **Write confinement:** `--allowedTools` path globs confine Write to `<run>/` (unverified). PR 195 used the `//abs` form.
- **Survival:** a detached child outlives a real pi or opencode exit (unverified live; same detach pattern as ticket 01).
- **Live smoke:** two session starts in two CLIs, one review, and one commit, per `live-smoke-before-merge`.

## Out of scope

- The episodic capture format (topic 1).
- Unattended writes to the bank.
- A Node HTTP runner (reversal condition only).

## Rejected

See `## Decision` and `## Decision update (round 2)` in the report.
Rejected: a Claude-only rebase, a runner per CLI, Node-first, session end, turn end, cron, a 7-day expiry, a per-project lock, and doing nothing.
