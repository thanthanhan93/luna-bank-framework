# Curate Run Lifecycle Model — Verification Evidence

Run command: `node .claude/skills/curate-run-model/run.mjs --traces`
Sync commit: `8a3a21f4ebadaad1882ac76b4265aa8831f22530`

## Expectation Table

| Check | Expected | Actual | Result |
|-|-|-|-|
| `good:OneOpenRunPerProject` | `HOLD` | `HOLD` | PASS |
| `good:LockReclaimOnlyStale+StaleRunNeverPublished` | `HOLD` | `HOLD` | PASS |
| `variant:NoGateCheck` | `VIOLATED:OneOpenRunPerProject` | `VIOLATED:OneOpenRunPerProject` | PASS |
| `variant:ReclaimFresh` | `VIOLATED:LockReclaimOnlyStale` | `VIOLATED:LockReclaimOnlyStale` | PASS |
| `variant:ApplyWithoutReady` | `VIOLATED:StaleRunNeverPublished` | `VIOLATED:StaleRunNeverPublished` | PASS |
| Code anchors (5 sites) | All 5 present | All 5 present | PASS |

## Full TLC Output

```text
=== good:OneOpenRunPerProject (CurateRunLifecycle.tla / CurateRunLifecycle_OpenRun.cfg) ===
TLC2 Version 2026.11.28.004411 (rev: 40a7882)
Running breadth-first search Model-Checking with fp 34 and seed 9078313817754719079 with 1 worker on 18 cores with 10923MB heap and 64MB offheap memory [pid: 80072] (Mac OS X 26.7 aarch64, Eclipse Adoptium 21.0.13.1 64bit, MSBDiskFPSet, DiskStateQueue).
Parsing file /Users/than.an/workspace/luna-bank-framework/.worktrees/curate-fg-lock-steal/.claude/skills/curate-run-model/tla/CurateRunLifecycle.tla
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-17999604987747460341/Naturals.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Naturals.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-17999604987747460341/Sequences.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Sequences.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-17999604987747460341/_TLCTrace.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/_TLCTrace.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-17999604987747460341/TLC.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/TLC.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-17999604987747460341/TLCExt.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/TLCExt.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-17999604987747460341/FiniteSets.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/FiniteSets.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-17999604987747460341/Integers.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Integers.tla)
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
Starting... (2026-11-29 19:44:49)
Computing initial states...
Finished computing initial states: 1 distinct state generated at 2026-11-29 19:44:49.
Model checking completed. No error has been found.
  Estimates of the probability that TLC did not check all reachable states
  because two distinct states had the same fingerprint:
  calculated (optimistic):  val = 7.6E-11
77029 states generated, 29349 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 18.
The average outdegree of the complete state graph is 1 (minimum is 0, the maximum 5 and the 95th percentile is 3).
Finished in 00s at (2026-11-29 19:44:50)

=== good:LockReclaimOnlyStale+StaleRunNeverPublished (CurateRunLifecycle.tla / CurateRunLifecycle.cfg) ===
TLC2 Version 2026.11.28.004411 (rev: 40a7882)
Running breadth-first search Model-Checking with fp 105 and seed -8327042192651486841 with 1 worker on 18 cores with 10923MB heap and 64MB offheap memory [pid: 80150] (Mac OS X 26.7 aarch64, Eclipse Adoptium 21.0.13.1 64bit, MSBDiskFPSet, DiskStateQueue).
Parsing file /Users/than.an/workspace/luna-bank-framework/.worktrees/curate-fg-lock-steal/.claude/skills/curate-run-model/tla/CurateRunLifecycle.tla
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-7939128831675629889/Naturals.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Naturals.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-7939128831675629889/Sequences.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Sequences.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-7939128831675629889/_TLCTrace.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/_TLCTrace.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-7939128831675629889/TLC.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/TLC.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-7939128831675629889/TLCExt.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/TLCExt.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-7939128831675629889/FiniteSets.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/FiniteSets.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-7939128831675629889/Integers.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Integers.tla)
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
Starting... (2026-11-29 19:44:50)
Computing initial states...
Finished computing initial states: 1 distinct state generated at 2026-11-29 19:44:50.
Model checking completed. No error has been found.
  Estimates of the probability that TLC did not check all reachable states
  because two distinct states had the same fingerprint:
  calculated (optimistic):  val = 7.6E-11
77029 states generated, 29349 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 18.
The average outdegree of the complete state graph is 1 (minimum is 0, the maximum 5 and the 95th percentile is 3).
Finished in 00s at (2026-11-29 19:44:50)

=== variant:NoGateCheck (CurateRunLifecycle_NoGateCheck.tla / CurateRunLifecycle_NoGateCheck.cfg) ===
TLC2 Version 2026.11.28.004411 (rev: 40a7882)
Running breadth-first search Model-Checking with fp 25 and seed 4573805451306250737 with 1 worker on 18 cores with 10923MB heap and 64MB offheap memory [pid: 80267] (Mac OS X 26.7 aarch64, Eclipse Adoptium 21.0.13.1 64bit, MSBDiskFPSet, DiskStateQueue).
Parsing file /Users/than.an/workspace/luna-bank-framework/.worktrees/curate-fg-lock-steal/.claude/skills/curate-run-model/tla/CurateRunLifecycle_NoGateCheck.tla
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-11588043929607447540/Naturals.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Naturals.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-11588043929607447540/Sequences.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Sequences.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-11588043929607447540/_TLCTrace.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/_TLCTrace.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-11588043929607447540/TLC.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/TLC.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-11588043929607447540/TLCExt.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/TLCExt.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-11588043929607447540/FiniteSets.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/FiniteSets.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-11588043929607447540/Integers.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Integers.tla)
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
Starting... (2026-11-29 19:44:50)
Computing initial states...
Finished computing initial states: 1 distinct state generated at 2026-11-29 19:44:51.
Error: Invariant OneOpenRunPerProject is violated.
Error: The behavior up to this point is:
State 1: <Initial predicate>
/\ now = 0
/\ runs = <<>>
/\ lock = [held |-> FALSE, run |-> 0, takenAt |-> 0, holderAlive |-> FALSE]

State 2: <BgGateStart("p1") line 39, col 3 to line 46, col 18 of module CurateRunLifecycle_NoGateCheck>
/\ now = 0
/\ runs = << [ status |-> "running",
     at |-> 0,
     project |-> "p1",
     alive |-> TRUE,
     published |-> FALSE,
     publishedWhen |-> "none" ] >>
/\ lock = [held |-> TRUE, run |-> 1, takenAt |-> 0, holderAlive |-> TRUE]

State 3: <BgGateStart("p1") line 39, col 3 to line 46, col 18 of module CurateRunLifecycle_NoGateCheck>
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
Finished in 00s at (2026-11-29 19:44:51)
Trace exploration spec path: ./CurateRunLifecycle_NoGateCheck_TTrace_1795977890.tla

=== variant:ReclaimFresh (CurateRunLifecycle_ReclaimFresh.tla / CurateRunLifecycle_ReclaimFresh.cfg) ===
TLC2 Version 2026.11.28.004411 (rev: 40a7882)
Running breadth-first search Model-Checking with fp 0 and seed 2864426354753480931 with 1 worker on 18 cores with 10923MB heap and 64MB offheap memory [pid: 80273] (Mac OS X 26.7 aarch64, Eclipse Adoptium 21.0.13.1 64bit, MSBDiskFPSet, DiskStateQueue).
Parsing file /Users/than.an/workspace/luna-bank-framework/.worktrees/curate-fg-lock-steal/.claude/skills/curate-run-model/tla/CurateRunLifecycle_ReclaimFresh.tla
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-1921808318347009756/Naturals.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Naturals.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-1921808318347009756/Sequences.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Sequences.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-1921808318347009756/_TLCTrace.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/_TLCTrace.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-1921808318347009756/TLC.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/TLC.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-1921808318347009756/TLCExt.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/TLCExt.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-1921808318347009756/FiniteSets.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/FiniteSets.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-1921808318347009756/Integers.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Integers.tla)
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
Starting... (2026-11-29 19:44:51)
Computing initial states...
Finished computing initial states: 1 distinct state generated at 2026-11-29 19:44:51.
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

State 3: <FgRunStart("p2") line 50, col 3 to line 56, col 18 of module CurateRunLifecycle_ReclaimFresh>
/\ now = 0
/\ runs = << [ status |-> "running",
     at |-> 0,
     project |-> "p1",
     alive |-> TRUE,
     published |-> FALSE,
     publishedWhen |-> "none" ],
   [ status |-> "running",
     at |-> 0,
     project |-> "p2",
     alive |-> TRUE,
     published |-> FALSE,
     publishedWhen |-> "none" ] >>
/\ lock = [held |-> TRUE, run |-> 2, takenAt |-> 0, holderAlive |-> TRUE]

7 states generated, 5 distinct states found, 2 states left on queue.
The depth of the complete state graph search is 3.
Finished in 00s at (2026-11-29 19:44:51)
Trace exploration spec path: ./CurateRunLifecycle_ReclaimFresh_TTrace_1795977891.tla

=== variant:ApplyWithoutReady (CurateRunLifecycle_ApplyWithoutReady.tla / CurateRunLifecycle_ApplyWithoutReady.cfg) ===
TLC2 Version 2026.11.28.004411 (rev: 40a7882)
Running breadth-first search Model-Checking with fp 13 and seed 3954128666710460645 with 1 worker on 18 cores with 10923MB heap and 64MB offheap memory [pid: 80297] (Mac OS X 26.7 aarch64, Eclipse Adoptium 21.0.13.1 64bit, MSBDiskFPSet, DiskStateQueue).
Parsing file /Users/than.an/workspace/luna-bank-framework/.worktrees/curate-fg-lock-steal/.claude/skills/curate-run-model/tla/CurateRunLifecycle_ApplyWithoutReady.tla
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-16302877552061998862/Naturals.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Naturals.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-16302877552061998862/Sequences.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Sequences.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-16302877552061998862/_TLCTrace.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/_TLCTrace.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-16302877552061998862/TLC.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/TLC.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-16302877552061998862/TLCExt.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/TLCExt.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-16302877552061998862/FiniteSets.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/FiniteSets.tla)
Parsing file /private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/tlc-16302877552061998862/Integers.tla (jar:file:/Users/than.an/Library/Caches/curate-run-model/tla2tools.jar!/tla2sany/StandardModules/Integers.tla)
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
Starting... (2026-11-29 19:44:51)
Computing initial states...
Finished computing initial states: 1 distinct state generated at 2026-11-29 19:44:51.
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

State 3: <Next line 116, col 6 to line 116, col 107 of module CurateRunLifecycle_ApplyWithoutReady>
/\ now = 0
/\ runs = << [ status |-> "running",
     at |-> 0,
     project |-> "p1",
     alive |-> TRUE,
     published |-> TRUE,
     publishedWhen |-> "running" ] >>
/\ lock = [held |-> TRUE, run |-> 1, takenAt |-> 0, holderAlive |-> TRUE]

12 states generated, 9 distinct states found, 6 states left on queue.
The depth of the complete state graph search is 3.
Finished in 00s at (2026-11-29 19:44:51)
Trace exploration spec path: ./CurateRunLifecycle_ApplyWithoutReady_TTrace_1795977891.tla

TLC Summary:
  [PASS] good:OneOpenRunPerProject | expected=HOLD | actual=HOLD
  [PASS] good:LockReclaimOnlyStale+StaleRunNeverPublished | expected=HOLD | actual=HOLD
  [PASS] variant:NoGateCheck | expected=VIOLATED:OneOpenRunPerProject | actual=VIOLATED:OneOpenRunPerProject
  [PASS] variant:ReclaimFresh | expected=VIOLATED:LockReclaimOnlyStale | actual=VIOLATED:LockReclaimOnlyStale
  [PASS] variant:ApplyWithoutReady | expected=VIOLATED:StaleRunNeverPublished | actual=VIOLATED:StaleRunNeverPublished

Code anchors: PASS (all 5 verified)
```
