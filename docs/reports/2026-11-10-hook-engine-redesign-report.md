# Hook engine redesign research report

Date: 2026-11-10

## Report A: current hook routing and timeouts

Claude hook routing uses three PreToolUse entries in `hooks/hooks.json:154-182`.

opencode and pi run git-guard and the guard dispatcher in parallel.
The opencode path is `adapters/opencode/bank.js:146-149`.
The pi path is `adapters/pi/bank.ts:294-299`.

git-guard and agent-isolation print JSON to stdout.
The evidence is `bin/feature/git-guard.mjs:23-25,66-67` and `bin/feature/agent-isolation.mjs:18-20`.

The plan's `needsBank` flag is true.
When the bank data directory is missing, the CLI skips checks for a command marked `needsBank: true`.
The evidence is `bin/bank.mjs:29-31`.

Timeouts are set in `config/defaults.json:7-16`.

| Key | Value (ms) |
|---|---|
| adapter_ms | 5000 |
| guard_dispatch_ms | 4000 |
| git_ms | 2000 |
| gh_ms | 5000 |

All four timeouts have env overrides.

### Live probe: Claude Code v2.1.318

The probe script is `/tmp/probe-pretooluse.CML8GI/hook.mjs`.
The outputs are `s1-s4.out.jsonl` in the same directory.

Observed behaviour on v2.1.318:

- deny with `additionalContext`, as a separate field and combined with the deny.
- `updatedInput` with `additionalContext` when the call is allowed.

Other combinations and other Claude Code versions are unverified.

## Report B: deny precedence across hosts

opencode and pi prefer the git deny over the guard dispatch result.

- pi skips dispatch when no session id is present.
- Claude dispatches with an unknown session id.
- opencode caches only the guard deny. It does not cache the git deny.
  The evidence is `adapters/opencode/bank.js:150-156`.
- The pi implementation is `adapters/pi/bank.ts:288-305`.

### Uncertainties

- The Claude behaviour is verified only on v2.1.318 and only for the combinations listed in Report A.
- The opencode caching behaviour is read from source, not exercised live in this run.
- The pi skip-without-session-id behaviour is read from source, not exercised live in this run.

## Decision

The decision, its rationale and rejected approaches are recorded in repo `docs/proposals/2026-11-10-shared-hook-engine-proposal.md` in the item worktree.
Both thinkers favored one coordinator and proposed a shared time budget; that budget does not guarantee preservation when the git check itself outlasts it.
