---
name: curate-run-model
description: "Formal TLA+ model check of the curate run lifecycle. Use before and after changing curate run-state, locking, gating, driver start/resume, or apply checks in bin/infra/lock.mjs, bin/entity/run-state.mjs, bin/feature/curate/bg.mjs, bin/feature/curate/driver.mjs, or bin/feature/curate/index.mjs."
---

# Curate run lifecycle model

This skill checks the curate run lifecycle with the TLC model checker over a small TLA+ model of the design.
It verifies concurrency and staleness properties across background gating, foreground runs, lock reclamation, crashes, completion, failure, resume, and apply.

## Run the check

Run the single verification command from the repository root:

```sh
node .claude/skills/curate-run-model/run.mjs
```

Pass `--traces` to print full TLC output and counterexample traces for every run.
On the first run, the script downloads the pinned JRE and `tla2tools.jar` into your OS user cache directory (`~/Library/Caches/curate-run-model` on macOS, `$XDG_CACHE_HOME/curate-run-model` otherwise), verifies both SHA-256 checksums, and reuses the cache on later runs.
It exits `0` when all five TLC runs match the expectation table and all five code anchors are present.

## Properties and harms

- **OneOpenRunPerProject**: At most one live (`alive` and `status = running`) curate run exists for any single project at a time.
  If two live runs run on the same project simultaneously, they race on the same bank notes, drafts, and stage files and can corrupt or duplicate curate output.
- **LockReclaimOnlyStale**: A lock held by a live process is never reclaimed before `STALE_MS` (`curate.lock_stale_ms`) has elapsed since `takenAt`.
  If a fresh live lock is stolen, a second run starts while the first is still actively writing under the assumption it holds exclusive access.
- **StaleRunNeverPublished**: Only a run whose computed state (`runState`) is `ready` can ever be published by `apply`.
  If a `running` or `failed` (including timed-out) run is applied, incomplete or unverified drafts are written into the bank.

## How to read results

Every TLC check compares its actual outcome against the expectation table:

| Check | Module / Config | Expected | Meaning |
|-|-|-|-|
| `good:OneOpenRunPerProject` | `CurateRunLifecycle.tla` / `CurateRunLifecycle_OpenRun.cfg` | `HOLD` | At most one live running run per project across all reachable states |
| `good:LockReclaimOnlyStale+StaleRunNeverPublished` | `CurateRunLifecycle.tla` / `CurateRunLifecycle.cfg` | `HOLD` | Both invariants hold across all reachable states |
| `variant:NoGateCheck` | `CurateRunLifecycle_NoGateCheck.tla` / `_NoGateCheck.cfg` | `VIOLATED:OneOpenRunPerProject` | Confirms dropping gate concurrency guards breaks `OneOpenRunPerProject` |
| `variant:ReclaimFresh` | `CurateRunLifecycle_ReclaimFresh.tla` / `_ReclaimFresh.cfg` | `VIOLATED:LockReclaimOnlyStale` | Confirms dropping lock live-holder/stale guard breaks `LockReclaimOnlyStale` |
| `variant:ApplyWithoutReady` | `CurateRunLifecycle_ApplyWithoutReady.tla` / `_ApplyWithoutReady.cfg` | `VIOLATED:StaleRunNeverPublished` | Confirms dropping `apply` ready check breaks `StaleRunNeverPublished` |

Read every TLC violation trace with the pstack `/statechart` skill; it turns the raw trace into the shortest path in plain words, or draws a statechart when a check passes.

### Distinguishing real bugs from modeling errors

1. **Code anchors (`MODEL OUT OF DATE`)**: If `run.mjs` prints `MODEL OUT OF DATE`, one of the five guarded code patterns moved or changed. Read the changed file, update the TLA+ model and `ANCHORS` in `run.mjs` if the design changed intentionally, and confirm the model still matches the code.
2. **Unexpected violation on the good model**: Translate the trace step by step against the code in the Model-to-Code Map below. If each step corresponds to a reachable JS call, you found a real concurrency or state bug; if a step is impossible in JS, the model omitted a real guard (modeling error).
3. **Variant passes unexpectedly**: A broken variant that passes means the property no longer catches the removed guard; tighten the invariant or fix the variant.

## Findings policy and resolved finding

Report any new invariant violation with its counterexample translated into numbered code steps.
Never change product code just to make the model pass, and never weaken a property or model to silence a finding.

**Resolved finding (all three properties now hold)**:
Previously, `takeLock` (`bin/infra/lock.mjs:25-28`) stole any `bg.lock` older than `curate.lock_stale_ms` (default 3h) even when the holder PID was still alive, `driver.mjs` never refreshed the lock while running, and foreground `runDriver` did not check `openRuns()`, violating `OneOpenRunPerProject`.
Commit `8a3a21f4` fixed the race:
- `takeLock` (`bin/infra/lock.mjs:25-28`) refuses to steal a lock whose recorded holder PID is still alive while continuing to reclaim locks with a dead holder PID (or stale PID-less locks).
- `refreshLock` (`bin/infra/lock.mjs:42-53`) refreshes the lock mtime and holder PID on `--bg-run` handoff (`bin/feature/curate/bg.mjs:120`) and on each running `writeStatus` heartbeat (`bin/feature/curate/driver.mjs:217-220,238,249,261,281`).
- Foreground `runDriver` (`bin/feature/curate/driver.mjs:278-279`) checks `openRuns(cacheDir)` for a running run on the target project before acquiring the lock.

## Model-to-code map

| Model construct | Code location |
|-|-|
| `RunState(r)` | `bin/entity/run-state.mjs:39-46` (`runState`) |
| `LockReclaimable`, `CanTakeLock`, `LockReclaim` | `bin/infra/lock.mjs:15-34` (`takeLock` live-holder/dead/stale guard) |
| `BgGateStart(p)` | `bin/feature/curate/bg.mjs:39-56` (`gate`) |
| `FgRunStart(p)` | `bin/feature/curate/driver.mjs:276-281` (`runDriver` fg `openRuns` + `takeLock`) |
| `Heartbeat(r)` | `bin/feature/curate/driver.mjs:217-220,238,249,261` (`writeStatus` + `refreshLock`) |
| `Complete(r)` | `bin/feature/curate/driver.mjs:268-274,298` (`markReady`, `releaseLock`) |
| `FailRun(r)` | `bin/feature/curate/driver.mjs:237,298` (`S.fail`, `releaseLock`) |
| `Resume(r)` | `bin/feature/curate/driver.mjs:68-73,278-279` (`resumeStep`, `takeLock`) |
| `Apply(r)` | `bin/feature/curate/index.mjs:62-73` (`curateCmd` `apply`/`commit` ready check) |

## Scope and exclusions

- **Hand model, not JS execution**: The TLA+ specification models the state transitions and guards of the design, not the JavaScript runtime or filesystem atomicity edge cases.
- **Abstract time and bounds**: Time is integer ticks (`now <= MAX_TICKS = 8`), with `STALE_MS = 3` and `COOLDOWN_MS = 6` (matching the 1:2 ratio of 3h `lock_stale_ms` to 6h `failed_cooldown_ms`), 2 projects (`p1`, `p2`), and at most 2 runs (`MAX_RUNS = 2`).
- **Excluded**: Archive/commit git operations, decision ledger writes, `pruneRuns`, `pick()` log-selection details, log-sweep, role retry loops, and `statusUnreadable` recovery.

## Coverage record and maintenance

- **Covered files**: `bin/infra/lock.mjs` (`takeLock`, `releaseLock`, `refreshLock`), `bin/entity/run-state.mjs` (`runState`, `openRuns`, `readyRuns`, `recentFailure`), `bin/feature/curate/bg.mjs` (`gate`, `--bg-run` lock refresh), `bin/feature/curate/driver.mjs` (`runDriver`, `resumeStep`, `heartbeat`, `markReady`, `S.fail`), `bin/feature/curate/index.mjs` (`curateCmd` apply/commit guard).
- **Sync commit**: `8a3a21f4ebadaad1882ac76b4265aa8831f22530`
- Move the sync commit forward only after confirming that the TLA+ model and `ANCHORS` in `run.mjs` still describe the covered code at the new commit. Use `/maintain-formal-verification-skill` to bring the model back in line after changes that did not recheck it.

## Pinned toolchain

- **tla2tools.jar**: `v1.8.0` (`sha256: df7cef5d37bcca879817424c001696e07fd094d68a72690449af3045fd972469`)
- **JRE**: Eclipse Temurin 21 JRE `jdk-21.0.13.1+2`
  - `darwin-arm64`: `sha256: 848feb1906c7de79de4f8391636042193fbd46eff86e26299506c4656f62c260`
  - `linux-x64`: `sha256: 18f44fab9065217f3ba61d0eef8a7b5f3c3713aa7293001b0d4ac10ede3850f0`
