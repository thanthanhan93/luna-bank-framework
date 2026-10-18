# Critic verdicts on direction B (advocate-b.md), 2026-10-18
Critics: sonnet reviewer CHANGES (BUILD none), opus red-team REJECT (BUILD none).

## Decision (orchestrator)
- **DON'T BUILD the gate.** Keep user rule `check-pr-merged-before-push.md` (not retired). Revisit trigger: a commit lands on a merged PR's branch again, or a catch-up conflict costs >10 min; cheapest form then is a one-line `gh pr view <n> --json state,mergeable` step in the PR procedure, not a hook.

## Reasons (from critics)
- **Does not address the user's problem:** 0/2 dropped-output misses (critics-a.md), 0/4 reversals (critics-d.md); catches only merge mechanics (2 catch-up conflicts, 2-7 min each to fix).
- **Merged-PR signal duplicates a working rule:** rule created 10-17 22:11 (bank commit 13f6111); 0 repeats since in ~14 merges; earlier cases #2 (270392b), #6/#7 predate it.
- **Wrong cwd:** 7 of 33 push/create/merge calls on 10-18 ran from the main checkout targeting another branch (`git -C .worktrees/X push`, `gh pr create --head X`), so the gate would read `main` and stay silent.
- **Not a gate:** PreToolUse `additionalContext` is "added to Claude's context alongside the tool result" (code.claude.com/docs/en/hooks), i.e. read after the push ran.
- **merge-tree misses semantic overlap:** #22×#23 both change ADR 0034 and merge cleanly (`git merge-tree e8daa5e 0c085ac` → clean).
- **Native option exists:** GitHub `mergeable`/`mergeStateStatus`; orchestrator re-ran `gh pr list --json mergeable` at 12:20 → 12/12 MERGEABLE.
- **ADR-ids-per-branch (direction D's idea) also misses P2:** ADR 0034 was first committed 05:40, after #15 merged 05:01.

## Verified facts (docs)
- `additionalContext` reaches the model, `systemMessage` only the user; PreToolUse runs before the permission check; `if: "Bash(git *)"` works in plugin `hooks.json`. Not documented: delivery when the call is then denied. Moot: 122/125 push/PR calls ran under bypassPermissions.

## Advocate claims confirmed
- Replay numbers (3017236, bd682d4), flags #22×#23 and #32×#24, "23 vs 21" drift = cherry-pick debt not a race, line refs bank.mjs:2,15,23,422,442 and bank.js:12,79.
