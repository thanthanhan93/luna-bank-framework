# Curate Run Lifecycle Model — Verification Evidence

Run command: `node .claude/skills/curate-run-model/run.mjs --traces`
Sync commit: `82cb864ba494a0269dea3ef310e7cf479a19736e`

## Expectation Table

| Check | Expected | Actual | Result |
|-|-|-|-|
| `good:OneOpenRunPerProject` | `VIOLATED:OneOpenRunPerProject` | `VIOLATED:OneOpenRunPerProject` | PASS |
| `good:LockReclaimOnlyStale+StaleRunNeverPublished` | `HOLD` | `HOLD` | PASS |
| `variant:NoGateCheck` | `VIOLATED:OneOpenRunPerProject` | `VIOLATED:OneOpenRunPerProject` | PASS |
| `variant:ReclaimFresh` | `VIOLATED:LockReclaimOnlyStale` | `VIOLATED:LockReclaimOnlyStale` | PASS |
| `variant:ApplyWithoutReady` | `VIOLATED:StaleRunNeverPublished` | `VIOLATED:StaleRunNeverPublished` | PASS |
| Code anchors (5 sites) | All 5 present | All 5 present | PASS |

## Full TLC Output

```text
=== good:OneOpenRunPerProject (CurateRunLifecycle.tla / CurateRunLifecycle_OpenRun.cfg) ===
TLC2 Version 2026.11.28.004411 (rev: 40a7882)
Running breadth-first search Model-Checking with fp 85 and seed -4780736345487817218 with 1 worker on 18 cores with 10923MB heap and 64MB offheap memory [pid: 5002] (Mac OS X 26.7 aarch64, Eclipse Adoptium 21.0.13.1 64bit, MSBDiskFPSet, DiskStateQueue).
Parsing file /Users/than.an/workspace/luna-bank-framework/.worktrees/formal-verify-curate-run-lifecycle/.claude/skills/curate-run-model/tla/CurateRunLifecycle.tla
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-9574031627148056279/Naturals.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Naturals.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-9574031627148056279/Sequences.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Sequences.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-9574031627148056279/_TLCTrace.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/_TLCTrace.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-9574031627148056279/TLC.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/TLC.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-9574031627148056279/TLCExt.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/TLCExt.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-9574031627148056279/FiniteSets.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/FiniteSets.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-9574031627148056279/Integers.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Integers.tla)
Semantic processing of module Naturals
Semantic processing of module Sequences
Semantic processing of module FiniteSets
Semantic processing of module TLC
Semantic processing of module Integers
Semantic processing of module TLCExt
Semantic processing of module _TLCTrace
Semantic processing of module CurateRunLifecycle
Linting of module TLCExt
Linting of module _TLCTrace
Linting of module CurateRunLifecycle
Starting... (2026-11-29 19:12:43)
Computing initial states...
Finished computing initial states: 1 distinct state generated at 2026-11-29 19:12:43.
Error: Invariant OneOpenRunPerProject is violated.
Error: The behavior up to this point is:
State 1: <Initial predicate>
/\ now = 0
/\ runs = <<>>
/\ lock = [held |-> FALSE, run |-> 0, takenAt |-> 0, holderAlive |-> FALSE]

State 2: <BgGateStart("p1") line 41, col 3 to line 50, col 18 of module CurateRunLifecycle>
/\ now = 0
/\ runs = << [ status |-> "running",
     at |-> 0,
     project |-> "p1",
     alive |-> TRUE,
     published |-> FALSE,
     publishedWhen |-> "none" ] >>
/\ lock = [held |-> TRUE, run |-> 1, takenAt |-> 0, holderAlive |-> TRUE]

State 3: <Tick line 68, col 3 to line 70, col 29 of module CurateRunLifecycle>
/\ now = 1
/\ runs = << [ status |-> "running",
     at |-> 0,
     project |-> "p1",
     alive |-> TRUE,
     published |-> FALSE,
     publishedWhen |-> "none" ] >>
/\ lock = [held |-> TRUE, run |-> 1, takenAt |-> 0, holderAlive |-> TRUE]

State 4: <Tick line 68, col 3 to line 70, col 29 of module CurateRunLifecycle>
/\ now = 2
/\ runs = << [ status |-> "running",
     at |-> 0,
     project |-> "p1",
     alive |-> TRUE,
     published |-> FALSE,
     publishedWhen |-> "none" ] >>
/\ lock = [held |-> TRUE, run |-> 1, takenAt |-> 0, holderAlive |-> TRUE]

State 5: <Tick line 68, col 3 to line 70, col 29 of module CurateRunLifecycle>
/\ now = 3
/\ runs = << [ status |-> "running",
     at |-> 0,
     project |-> "p1",
     alive |-> TRUE,
     published |-> FALSE,
     publishedWhen |-> "none" ] >>
/\ lock = [held |-> TRUE, run |-> 1, takenAt |-> 0, holderAlive |-> TRUE]

State 6: <Tick line 68, col 3 to line 70, col 29 of module CurateRunLifecycle>
/\ now = 4
/\ runs = << [ status |-> "running",
     at |-> 0,
     project |-> "p1",
     alive |-> TRUE,
     published |-> FALSE,
     publishedWhen |-> "none" ] >>
/\ lock = [held |-> TRUE, run |-> 1, takenAt |-> 0, holderAlive |-> TRUE]

State 7: <FgRunStart("p1") line 54, col 3 to line 59, col 18 of module CurateRunLifecycle>
/\ now = 4
/\ runs = << [ status |-> "running",
     at |-> 0,
     project |-> "p1",
     alive |-> TRUE,
     published |-> FALSE,
     publishedWhen |-> "none" ],
   [ status |-> "running",
     at |-> 4,
     project |-> "p1",
     alive |-> TRUE,
     published |-> FALSE,
     publishedWhen |-> "none" ] >>
/\ lock = [held |-> TRUE, run |-> 2, takenAt |-> 4, holderAlive |-> TRUE]

619 states generated, 449 distinct states found, 286 states left on queue.
The depth of the complete state graph search is 7.
Finished in 00s at (2026-11-29 19:12:43)
Trace exploration spec path: ./CurateRunLifecycle_TTrace_1795975962.tla

=== good:LockReclaimOnlyStale+StaleRunNeverPublished (CurateRunLifecycle.tla / CurateRunLifecycle.cfg) ===
TLC2 Version 2026.11.28.004411 (rev: 40a7882)
Running breadth-first search Model-Checking with fp 42 and seed 2498873946040007560 with 1 worker on 18 cores with 10923MB heap and 64MB offheap memory [pid: 5003] (Mac OS X 26.7 aarch64, Eclipse Adoptium 21.0.13.1 64bit, MSBDiskFPSet, DiskStateQueue).
Parsing file /Users/than.an/workspace/luna-bank-framework/.worktrees/formal-verify-curate-run-lifecycle/.claude/skills/curate-run-model/tla/CurateRunLifecycle.tla
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-18323914817714351751/Naturals.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Naturals.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-18323914817714351751/Sequences.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Sequences.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-18323914817714351751/_TLCTrace.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/_TLCTrace.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-18323914817714351751/TLC.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/TLC.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-18323914817714351751/TLCExt.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/TLCExt.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-18323914817714351751/FiniteSets.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/FiniteSets.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-18323914817714351751/Integers.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Integers.tla)
Semantic processing of module Naturals
Semantic processing of module Sequences
Semantic processing of module FiniteSets
Semantic processing of module TLC
Semantic processing of module Integers
Semantic processing of module TLCExt
Semantic processing of module _TLCTrace
Semantic processing of module CurateRunLifecycle
Linting of module TLCExt
Linting of module _TLCTrace
Linting of module CurateRunLifecycle
Starting... (2026-11-29 19:12:43)
Computing initial states...
Finished computing initial states: 1 distinct state generated at 2026-11-29 19:12:43.
Model checking completed. No error has been found.
  Estimates of the probability that TLC did not check all reachable states
  because two distinct states had the same fingerprint:
  calculated (optimistic):  val = 1.1E-10
  based on the actual fingerprints:  val = 7.2E-11
96873 states generated, 33219 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 17.
The average outdegree of the complete state graph is 1 (minimum is 0, the maximum 8 and the 95th percentile is 3).
Finished in 00s at (2026-11-29 19:12:43)

=== variant:NoGateCheck (CurateRunLifecycle_NoGateCheck.tla / CurateRunLifecycle_NoGateCheck.cfg) ===
TLC2 Version 2026.11.28.004411 (rev: 40a7882)
Running breadth-first search Model-Checking with fp 2 and seed 7010935255771311607 with 1 worker on 18 cores with 10923MB heap and 64MB offheap memory [pid: 5004] (Mac OS X 26.7 aarch64, Eclipse Adoptium 21.0.13.1 64bit, MSBDiskFPSet, DiskStateQueue).
Parsing file /Users/than.an/workspace/luna-bank-framework/.worktrees/formal-verify-curate-run-lifecycle/.claude/skills/curate-run-model/tla/CurateRunLifecycle_NoGateCheck.tla
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-8281606409849505914/Naturals.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Naturals.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-8281606409849505914/Sequences.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Sequences.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-8281606409849505914/_TLCTrace.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/_TLCTrace.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-8281606409849505914/TLC.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/TLC.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-8281606409849505914/TLCExt.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/TLCExt.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-8281606409849505914/FiniteSets.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/FiniteSets.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-8281606409849505914/Integers.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Integers.tla)
Semantic processing of module Naturals
Semantic processing of module Sequences
Semantic processing of module FiniteSets
Semantic processing of module TLC
Semantic processing of module Integers
Semantic processing of module TLCExt
Semantic processing of module _TLCTrace
Semantic processing of module CurateRunLifecycle_NoGateCheck
Linting of module TLCExt
Linting of module _TLCTrace
Linting of module CurateRunLifecycle_NoGateCheck
Starting... (2026-11-29 19:12:43)
Computing initial states...
Finished computing initial states: 1 distinct state generated at 2026-11-29 19:12:43.
Error: Invariant OneOpenRunPerProject is violated.
Error: The behavior up to this point is:
State 1: <Initial predicate>
/\ now = 0
/\ runs = <<>>
/\ lock = [held |-> FALSE, run |-> 0, takenAt |-> 0, holderAlive |-> FALSE]

State 2: <BgGateStart("p1") line 39, col 3 to line 47, col 18 of module CurateRunLifecycle_NoGateCheck>
/\ now = 0
/\ runs = << [ status |-> "running",
     at |-> 0,
     project |-> "p1",
     alive |-> TRUE,
     published |-> FALSE,
     publishedWhen |-> "none" ] >>
/\ lock = [held |-> TRUE, run |-> 1, takenAt |-> 0, holderAlive |-> TRUE]

State 3: <Tick line 63, col 3 to line 65, col 29 of module CurateRunLifecycle_NoGateCheck>
/\ now = 1
/\ runs = << [ status |-> "running",
     at |-> 0,
     project |-> "p1",
     alive |-> TRUE,
     published |-> FALSE,
     publishedWhen |-> "none" ] >>
/\ lock = [held |-> TRUE, run |-> 1, takenAt |-> 0, holderAlive |-> TRUE]

State 4: <Tick line 63, col 3 to line 65, col 29 of module CurateRunLifecycle_NoGateCheck>
/\ now = 2
/\ runs = << [ status |-> "running",
     at |-> 0,
     project |-> "p1",
     alive |-> TRUE,
     published |-> FALSE,
     publishedWhen |-> "none" ] >>
/\ lock = [held |-> TRUE, run |-> 1, takenAt |-> 0, holderAlive |-> TRUE]

State 5: <Tick line 63, col 3 to line 65, col 29 of module CurateRunLifecycle_NoGateCheck>
/\ now = 3
/\ runs = << [ status |-> "running",
     at |-> 0,
     project |-> "p1",
     alive |-> TRUE,
     published |-> FALSE,
     publishedWhen |-> "none" ] >>
/\ lock = [held |-> TRUE, run |-> 1, takenAt |-> 0, holderAlive |-> TRUE]

State 6: <Tick line 63, col 3 to line 65, col 29 of module CurateRunLifecycle_NoGateCheck>
/\ now = 4
/\ runs = << [ status |-> "running",
     at |-> 0,
     project |-> "p1",
     alive |-> TRUE,
     published |-> FALSE,
     publishedWhen |-> "none" ] >>
/\ lock = [held |-> TRUE, run |-> 1, takenAt |-> 0, holderAlive |-> TRUE]

State 7: <FgRunStart("p1") line 50, col 3 to line 55, col 18 of module CurateRunLifecycle_NoGateCheck>
/\ now = 4
/\ runs = << [ status |-> "running",
     at |-> 0,
     project |-> "p1",
     alive |-> TRUE,
     published |-> FALSE,
     publishedWhen |-> "none" ],
   [ status |-> "running",
     at |-> 4,
     project |-> "p1",
     alive |-> TRUE,
     published |-> FALSE,
     publishedWhen |-> "none" ] >>
/\ lock = [held |-> TRUE, run |-> 2, takenAt |-> 4, holderAlive |-> TRUE]

655 states generated, 449 distinct states found, 286 states left on queue.
The depth of the complete state graph search is 7.
Finished in 00s at (2026-11-29 19:12:44)
Trace exploration spec path: ./CurateRunLifecycle_NoGateCheck_TTrace_1795975963.tla

=== variant:ReclaimFresh (CurateRunLifecycle_ReclaimFresh.tla / CurateRunLifecycle_ReclaimFresh.cfg) ===
TLC2 Version 2026.11.28.004411 (rev: 40a7882)
Running breadth-first search Model-Checking with fp 52 and seed 1144495369337884834 with 1 worker on 18 cores with 10923MB heap and 64MB offheap memory [pid: 5005] (Mac OS X 26.7 aarch64, Eclipse Adoptium 21.0.13.1 64bit, MSBDiskFPSet, DiskStateQueue).
Parsing file /Users/than.an/workspace/luna-bank-framework/.worktrees/formal-verify-curate-run-lifecycle/.claude/skills/curate-run-model/tla/CurateRunLifecycle_ReclaimFresh.tla
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-17640167971627171113/Naturals.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Naturals.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-17640167971627171113/Sequences.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Sequences.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-17640167971627171113/_TLCTrace.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/_TLCTrace.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-17640167971627171113/TLC.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/TLC.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-17640167971627171113/TLCExt.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/TLCExt.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-17640167971627171113/FiniteSets.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/FiniteSets.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-17640167971627171113/Integers.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Integers.tla)
Semantic processing of module Naturals
Semantic processing of module Sequences
Semantic processing of module FiniteSets
Semantic processing of module TLC
Semantic processing of module Integers
Semantic processing of module TLCExt
Semantic processing of module _TLCTrace
Semantic processing of module CurateRunLifecycle_ReclaimFresh
Linting of module TLCExt
Linting of module _TLCTrace
Linting of module CurateRunLifecycle_ReclaimFresh
Starting... (2026-11-29 19:12:44)
Computing initial states...
Finished computing initial states: 1 distinct state generated at 2026-11-29 19:12:44.
Error: Invariant LockReclaimOnlyStale is violated.
Error: The behavior up to this point is:
State 1: <Initial predicate>
/\ now = 0
/\ runs = <<>>
/\ lock = [held |-> FALSE, run |-> 0, takenAt |-> 0, holderAlive |-> FALSE]

State 2: <BgGateStart("p1") line 38, col 3 to line 47, col 18 of module CurateRunLifecycle_ReclaimFresh>
/\ now = 0
/\ runs = << [ status |-> "running",
     at |-> 0,
     project |-> "p1",
     alive |-> TRUE,
     published |-> FALSE,
     publishedWhen |-> "none" ] >>
/\ lock = [held |-> TRUE, run |-> 1, takenAt |-> 0, holderAlive |-> TRUE]

State 3: <FgRunStart("p1") line 50, col 3 to line 55, col 18 of module CurateRunLifecycle_ReclaimFresh>
/\ now = 0
/\ runs = << [ status |-> "running",
     at |-> 0,
     project |-> "p1",
     alive |-> TRUE,
     published |-> FALSE,
     publishedWhen |-> "none" ],
   [ status |-> "running",
     at |-> 0,
     project |-> "p1",
     alive |-> TRUE,
     published |-> FALSE,
     publishedWhen |-> "none" ] >>
/\ lock = [held |-> TRUE, run |-> 2, takenAt |-> 0, holderAlive |-> TRUE]

7 states generated, 5 distinct states found, 2 states left on queue.
The depth of the complete state graph search is 3.
Finished in 00s at (2026-11-29 19:12:44)
Trace exploration spec path: ./CurateRunLifecycle_ReclaimFresh_TTrace_1795975964.tla

=== variant:ApplyWithoutReady (CurateRunLifecycle_ApplyWithoutReady.tla / CurateRunLifecycle_ApplyWithoutReady.cfg) ===
TLC2 Version 2026.11.28.004411 (rev: 40a7882)
Running breadth-first search Model-Checking with fp 84 and seed -3279370947697759447 with 1 worker on 18 cores with 10923MB heap and 64MB offheap memory [pid: 5013] (Mac OS X 26.7 aarch64, Eclipse Adoptium 21.0.13.1 64bit, MSBDiskFPSet, DiskStateQueue).
Parsing file /Users/than.an/workspace/luna-bank-framework/.worktrees/formal-verify-curate-run-lifecycle/.claude/skills/curate-run-model/tla/CurateRunLifecycle_ApplyWithoutReady.tla
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-11641191415706388005/Naturals.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Naturals.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-11641191415706388005/Sequences.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Sequences.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-11641191415706388005/_TLCTrace.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/_TLCTrace.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-11641191415706388005/TLC.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/TLC.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-11641191415706388005/TLCExt.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/TLCExt.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-11641191415706388005/FiniteSets.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/FiniteSets.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-11641191415706388005/Integers.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Integers.tla)
Semantic processing of module Naturals
Semantic processing of module Sequences
Semantic processing of module FiniteSets
Semantic processing of module TLC
Semantic processing of module Integers
Semantic processing of module TLCExt
Semantic processing of module _TLCTrace
Semantic processing of module CurateRunLifecycle_ApplyWithoutReady
Linting of module TLCExt
Linting of module _TLCTrace
Linting of module CurateRunLifecycle_ApplyWithoutReady
Starting... (2026-11-29 19:12:44)
Computing initial states...
Finished computing initial states: 1 distinct state generated at 2026-11-29 19:12:44.
Error: Invariant StaleRunNeverPublished is violated.
Error: The behavior up to this point is:
State 1: <Initial predicate>
/\ now = 0
/\ runs = <<>>
/\ lock = [held |-> FALSE, run |-> 0, takenAt |-> 0, holderAlive |-> FALSE]

State 2: <BgGateStart("p1") line 38, col 3 to line 47, col 18 of module CurateRunLifecycle_ApplyWithoutReady>
/\ now = 0
/\ runs = << [ status |-> "running",
     at |-> 0,
     project |-> "p1",
     alive |-> TRUE,
     published |-> FALSE,
     publishedWhen |-> "none" ] >>
/\ lock = [held |-> TRUE, run |-> 1, takenAt |-> 0, holderAlive |-> TRUE]

State 3: <Next line 107, col 6 to line 107, col 91 of module CurateRunLifecycle_ApplyWithoutReady>
/\ now = 0
/\ runs = << [ status |-> "running",
     at |-> 0,
     project |-> "p1",
     alive |-> TRUE,
     published |-> TRUE,
     publishedWhen |-> "running" ] >>
/\ lock = [held |-> TRUE, run |-> 1, takenAt |-> 0, holderAlive |-> TRUE]

11 states generated, 9 distinct states found, 6 states left on queue.
The depth of the complete state graph search is 3.
Finished in 00s at (2026-11-29 19:12:44)
Trace exploration spec path: ./CurateRunLifecycle_ApplyWithoutReady_TTrace_1795975964.tla

TLC Summary:
  [PASS] good:OneOpenRunPerProject | expected=VIOLATED:OneOpenRunPerProject | actual=VIOLATED:OneOpenRunPerProject
  [PASS] good:LockReclaimOnlyStale+StaleRunNeverPublished | expected=HOLD | actual=HOLD
  [PASS] variant:NoGateCheck | expected=VIOLATED:OneOpenRunPerProject | actual=VIOLATED:OneOpenRunPerProject
  [PASS] variant:ReclaimFresh | expected=VIOLATED:LockReclaimOnlyStale | actual=VIOLATED:LockReclaimOnlyStale
  [PASS] variant:ApplyWithoutReady | expected=VIOLATED:StaleRunNeverPublished | actual=VIOLATED:StaleRunNeverPublished

Code anchors: PASS (all 5 verified)
```
