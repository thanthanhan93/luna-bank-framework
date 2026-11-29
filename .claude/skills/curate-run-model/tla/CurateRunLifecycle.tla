---- MODULE CurateRunLifecycle ----
EXTENDS Naturals, Sequences

CONSTANTS STALE_MS, COOLDOWN_MS, MAX_TICKS

VARIABLES now, lock, runs

vars == <<now, lock, runs>>

PROJECTS == {"p1", "p2"}
MAX_RUNS == 2

FreeLock == [held |-> FALSE, run |-> 0, takenAt |-> 0, holderAlive |-> FALSE]
HoldLock(r, t) == [held |-> TRUE, run |-> r, takenAt |-> t, holderAlive |-> TRUE]

Init ==
  /\ now = 0
  /\ lock = FreeLock
  /\ runs = << >>

\* Mirrors bin/entity/run-state.mjs:39-46 (runState)
RunState(r) ==
  IF runs[r].status = "reviewed" THEN "reviewed"
  ELSE IF runs[r].status = "running" THEN
    IF now - runs[r].at > STALE_MS THEN "failed" ELSE "running"
  ELSE IF runs[r].status = "ready" THEN "ready"
  ELSE "failed"

\* Mirrors bin/infra/lock.mjs:25-28 (takeLock: never steal from live holder pid; reclaim dead pid)
LockReclaimable ==
  lock.held /\ ~lock.holderAlive

CanTakeLock == ~lock.held \/ LockReclaimable

NewRun(p) ==
  [project |-> p, status |-> "running", at |-> now, alive |-> TRUE,
   published |-> FALSE, publishedWhen |-> "none"]

\* Mirrors bin/feature/curate/bg.mjs:39-56 (gate)
BgGateStart(p) ==
  /\ Len(runs) < MAX_RUNS
  /\ ~\E r \in 1..Len(runs) : RunState(r) = "running"
  /\ ~\E r \in 1..Len(runs) : RunState(r) = "ready"
  /\ ~\E r \in 1..Len(runs) :
       runs[r].project = p /\ RunState(r) = "failed" /\ now - runs[r].at < COOLDOWN_MS
  /\ CanTakeLock
  /\ LET newId == Len(runs) + 1 IN
     /\ runs' = Append(runs, NewRun(p))
     /\ lock' = HoldLock(newId, now)
  /\ UNCHANGED now

\* Mirrors bin/feature/curate/driver.mjs:278-279 (foreground openRuns check + takeLock)
FgRunStart(p) ==
  /\ Len(runs) < MAX_RUNS
  /\ ~\E r \in 1..Len(runs) : runs[r].project = p /\ RunState(r) = "running"
  /\ CanTakeLock
  /\ LET newId == Len(runs) + 1 IN
     /\ runs' = Append(runs, NewRun(p))
     /\ lock' = HoldLock(newId, now)
  /\ UNCHANGED now

\* Mirrors bin/feature/curate/driver.mjs:217-220,238,249,261 (running writeStatus + refreshLock)
Heartbeat(r) ==
  /\ runs[r].status = "running"
  /\ runs[r].alive
  /\ lock.held /\ lock.run = r
  /\ runs' = [runs EXCEPT ![r].at = now]
  /\ lock' = [lock EXCEPT !.takenAt = now]
  /\ UNCHANGED now

\* Mirrors bin/infra/lock.mjs:28-31 (reclaim stale or dead lock)
LockReclaim ==
  /\ LockReclaimable
  /\ lock' = FreeLock
  /\ UNCHANGED <<now, runs>>

Tick ==
  /\ now < MAX_TICKS
  /\ now' = now + 1
  /\ UNCHANGED <<lock, runs>>

Crash(r) ==
  /\ runs[r].status = "running"
  /\ runs[r].alive
  /\ runs' = [runs EXCEPT ![r].alive = FALSE]
  /\ lock' = IF lock.held /\ lock.run = r
             THEN [lock EXCEPT !.holderAlive = FALSE]
             ELSE lock
  /\ UNCHANGED now

\* Mirrors bin/feature/curate/driver.mjs:268-274,298 (markReady + releaseLock)
Complete(r) ==
  /\ runs[r].status = "running"
  /\ runs[r].alive
  /\ runs' = [runs EXCEPT ![r].status = "ready", ![r].at = now, ![r].alive = FALSE]
  /\ lock' = IF lock.held /\ lock.run = r THEN FreeLock ELSE lock
  /\ UNCHANGED now

\* Mirrors bin/feature/curate/driver.mjs:237,298 (S.fail + releaseLock)
FailRun(r) ==
  /\ runs[r].status = "running"
  /\ runs[r].alive
  /\ runs' = [runs EXCEPT ![r].status = "failed", ![r].at = now, ![r].alive = FALSE]
  /\ lock' = IF lock.held /\ lock.run = r THEN FreeLock ELSE lock
  /\ UNCHANGED now

\* Mirrors bin/feature/curate/index.mjs:62-69 (apply ready check)
Apply(r) ==
  /\ RunState(r) = "ready"
  /\ ~runs[r].published
  /\ runs' = [runs EXCEPT ![r].published = TRUE, ![r].publishedWhen = RunState(r)]
  /\ UNCHANGED <<now, lock>>

\* Mirrors bin/feature/curate/driver.mjs:68-73,278-279 (resumeStep)
Resume(r) ==
  /\ RunState(r) = "failed"
  /\ CanTakeLock
  /\ runs' = [runs EXCEPT ![r].status = "running", ![r].at = now, ![r].alive = TRUE]
  /\ lock' = HoldLock(r, now)
  /\ UNCHANGED now

Next ==
  \/ \E p \in PROJECTS : BgGateStart(p) \/ FgRunStart(p)
  \/ LockReclaim
  \/ Tick
  \/ \E r \in 1..Len(runs) : Crash(r) \/ Heartbeat(r) \/ Complete(r) \/ FailRun(r) \/ Apply(r) \/ Resume(r)

Spec == Init /\ [][Next]_vars

\* --- Properties ---

OneOpenRunPerProject ==
  \A r1, r2 \in 1..Len(runs) :
    (r1 # r2 /\ runs[r1].alive /\ runs[r1].status = "running"
             /\ runs[r2].alive /\ runs[r2].status = "running")
      => runs[r1].project # runs[r2].project

LockReclaimOnlyStale ==
  \A r \in 1..Len(runs) :
    (runs[r].alive /\ runs[r].status = "running" /\ now - runs[r].at <= STALE_MS)
      => (lock.held /\ lock.run = r)

StaleRunNeverPublished ==
  \A r \in 1..Len(runs) :
    runs[r].published => runs[r].publishedWhen = "ready"

====
