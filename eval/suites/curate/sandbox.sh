#!/bin/zsh
# Build the curate-pilot sandbox bank: clone of the real bank (read-only use), no remote, earliest snapshot as base,
# only the 20 audited logs (+ stubs matched by `session:`) under work/<p>/log/. Idempotent. Never writes to the real bank.
set -eu
REAL=${REAL_BANK:-$HOME/bank}
SB=${1:-/tmp/curate-pilot/bank}
SNAPS=(4dba4eb 8b8e849 7a9947d)   # latest first; base = earliest (7a9947d)
BASE=7a9947d
P=luna-bank-framework
LOGS=(
2026-10-23-0619-proposal-adr-triage 2026-10-23-0100-map-refresh 2026-10-23-overview-refresh
2026-10-23-0050-pr-triage-and-capture-cleanup 2026-10-22-1442-pr75-conflict-review 2026-10-22-0756-log-capture-orchestration
2026-10-22-0730-episodic-memory-build 2026-10-22-0714-log-capture-audit 2026-10-22-0650-session-cost-analysis
2026-10-22-0630-episodic-memory 2026-10-22-0610-log-curate-quality 2026-10-22-0609-memory-triggers
2026-10-22-0500-bank-search 2026-10-21-2310-vc-memory-and-bank-search 2026-10-21-2124-vc-memory-research
2026-10-21-2021-backlog-release 2026-10-21-1500-context-budget 2026-10-21-1049-git-guard-coauthor
2026-10-21-1008-backlog-cleanup-test-filter 2026-10-21-1200-agent-map
)
case "$SB" in /tmp/curate-pilot/*) ;; *) echo "refuse: sandbox must be under /tmp/curate-pilot" >&2; exit 2;; esac
rm -rf "$SB"; mkdir -p "$(dirname "$SB")"
git clone -q "$REAL" "$SB"
cd "$SB"
git remote remove origin
git checkout -q -b pilot-base "$BASE"
# drop every pre-existing log/stub: the sandbox holds only the audited set
git rm -rq --ignore-unmatch 'work/*/log' || true
rm -rf work/*/log
mkdir -p "work/$P/log"
show() { for s in $SNAPS; do git show "$s:$1" 2>/dev/null && return 0; done; return 1; }   # latest snapshot holding the path
D="work/$P/log"
typeset -A SID
for l in $LOGS; do
  show "$D/$l.md" > "$D/$l.md" || { echo "MISSING log $l" >&2; exit 1; }
  for s in $SNAPS; do   # session id: any snapshot version of the log that has it
    sid=$(git show "$s:$D/$l.md" 2>/dev/null | /usr/bin/sed -n 's/^session: *//p' | head -1) || true
    [ -n "$sid" ] && { SID[$l]=$sid; break; }
  done
done
# stubs: every stub in any snapshot whose session: equals an audited log's session
stubs=$(for s in $SNAPS; do git ls-tree -r --name-only "$s" -- "$D" | /usr/bin/grep -- '-stub-' || true; done | sort -u)
nstub=0
for f in ${(f)stubs}; do
  sess=$(show "$f" | /usr/bin/sed -n 's/^session: *//p' | head -1)
  [ -z "$sess" ] && continue
  for l in ${(k)SID}; do
    if [ "$SID[$l]" = "$sess" ]; then show "$f" > "$f"; nstub=$((nstub+1)); echo "stub $(basename $f) <- $l"; break; fi
  done
done
# old mtimes so `curate prep` does not skip the files as fresh sessions
find work -type f -exec touch -t 202610210000 {} +
git add -A work
git -c user.name=pilot -c user.email=pilot@pilot commit -q --allow-empty -m "pilot-base: $BASE + 20 audited logs"
echo "logs: $(/bin/ls $D/*.md | /usr/bin/grep -vc -- '-stub-') stubs: $nstub (matched logs with session: ${#SID})"
echo "BASE_SHA=$(git rev-parse HEAD)"
git rev-parse HEAD > "$(dirname "$SB")/base-sha.txt"
