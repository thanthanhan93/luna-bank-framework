# PreToolUse hook strips Agent isolation for item-worktree briefs

## Problem

Orchestration briefs say "no isolation, work directly in the item worktree",
but the model still sends `isolation: "worktree"` on the Agent call (observed
with a non-Claude model, sessions 81fecba2 and 53c36fde, 2026-11-10). The
harness then spawns the subagent isolated in `.claude/worktrees/agent-<id>`
from `origin/main`; the four isolation checks block every git command targeting
the item worktree; the implementer returns "Blocked, no files changed" in
seconds and the orchestrator respawns, in one case ~15 times in 6 minutes.

PR-instruction fixes (commit 06029234, "omit the Agent isolation parameter")
are model-dependent: a model that fills optional schema fields ignores them.

## Choice

A Claude Code `PreToolUse` hook on the `Agent` matcher returns
`hookSpecificOutput.updatedInput` (replaces the entire tool input) with the
`isolation` field removed, whenever the spawn is one the framework runs
unisolated: a read-only or implementer tier (`explore|researcher|thinker|
reviewer|implementer`, `luna-bank:` prefix optional) or a brief naming an item
worktree path (`.worktrees/`). Other spawns pass through untouched.

- Stripping only on an item-worktree brief encodes the placement rule
  (`docs/map.md` "Worktree kinds"): the brief names the item worktree path iff
  the spawn sets no isolation; throwaway edit probes keep isolation.
- No `permissionDecision` is returned: interactive permission flow is
  unchanged, and in auto mode a changed call converges (the corrected retry has
  no `isolation`, so the hook outputs nothing the second time).

## Rejected

- Strip always: silently removes the documented throwaway-probe capability.
- Instruction-only (PR 373 first commit): verified not to hold on models that
  populate optional parameters.
- Agent-SDK or adapter-level fix: the miss is Claude Code tool-call shape.

## Answers to open questions

- Base branch of isolated subagent worktrees is `origin/main` (or
  `worktree.baseRef`), not selectable per spawn, so isolation cannot be made
  safe for implementers by configuration.

## Verification

- `bin/feature/agent-isolation.test.mjs`: strip keeps the rest of the input;
  passes through probes without an item path, other tools, clean calls, bad JSON.
- Live headless smoke (role-lead via the gateway, 2026-11-10), session inside a
  sandbox item worktree, Agent call forced to carry `isolation: "worktree"`:
  2/2 hook-on runs landed the edit + commit in the item worktree with no
  refusal; 2/2 hook-off controls reproduced the failure (agent isolated in
  `.claude/worktrees/agent-<id>`, harness blocked the item worktree, agent
  refused to work around the check and returned without changes).
- Not exercisable in the sandbox: PR creation (no GitHub) and the auto-mode
  deny/retry cycle (`--dangerously-skip-permissions`).
