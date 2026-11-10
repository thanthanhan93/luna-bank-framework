# Expose bank project skills to harnesses

## Problem

The bank lists project skills in session context, but does not link them into a harness skill directory.
An opencode session recorded `Unable to load skill` for `session-research-fanout` and `check-readers-after-merge` (`bank:work/luna-bank-framework/log/2026-11-09-2250-stub-fQ5atl0i.md:20`).
`skills-sync` currently links global skills only; `docs/map.md` describes the current flow.

## Goal

Claude Code and opencode can load the current project's bank skills by name without exposing those skills to unrelated projects.
Global skills remain available across projects.

## Decision

Keep global bank skill links in the existing user-level Claude skills directory.
Expose each project skill through a symlink in the current checkout's `.claude/skills/<name>`, targeting the corresponding bank skill directory.
Each worktree receives its own project links.
Preserve user-owned files and links; report a conflict rather than overwrite them.
Uninstall leaves project links in place because worktrees are temporary; a later sync removes dangling bank-owned links.

| Approach | Gain | Cost or risk |
| --- | --- | --- |
| Project `.claude/skills` links | Shared location for both harnesses | Each worktree needs links |
| Project `.agents/skills` links | Works in opencode | Claude Code probe did not find them |
| Global links for project skills | Reuses global sync | Exposes skills in unrelated projects |
| Harness-specific search configuration | Avoids project links | Separate integration for each harness |

## Evidence and limits

Scratch probes showed opencode loading a symlinked project skill from `.claude/skills` and choosing a project skill over a same-named global skill.
A worktree-local link loaded; a link present only in the parent checkout did not.
An earlier probe reached a different conclusion about parent discovery; the later isolated probe is the basis for requiring worktree-local links.
Claude Code loaded a symlinked project skill from `.claude/skills` in a fresh process.
A lifecycle probe on 2026-11-10 used scratch repositories and configurations (`/tmp/probe1110/`).
In Claude Code 2.1.318, a SessionStart-created link was not loadable in the process that created it, including its second turn; a fresh process resuming the session loaded it.
A link created mid-session was not discovered in two subsequent turns of the same process without a reload; a reload probe is in the live smoke section below.
In two headless duplicate-name samples, Claude Code loaded the global skill in preference to the project skill, unlike the opencode probe.
In opencode v2.2.6, a link created in plugin setup or the first context hook was visible on the first turn, and the context-created skill loaded on a resumed second turn.
Each resumed opencode turn was a new process; discovery in one long-running process was not measured.
The Claude probes used a scratch SessionStart hook in headless mode, not the framework hook or interactive CLI.

## Live smoke (Task 6)

Status: reported by the researcher; not independently reproducible.
The scratch smoke files were deleted, so the transcripts cannot be re-read and no exact commands are recorded here.

Scope: HEAD `6c20344e`, Claude Code 2.1.318, opencode 2.2.6.
The runs used the real branch hooks and adapter.
Interactive TUI sessions were not tested.

Reported results:
- Project skill load: `session-research-fanout` was invoked as a tool on two turns in both harnesses, with no `Unable to load skill`.
- Cross-project: from a `batch-egress-jobs` session, which has its own project skill, both harnesses rejected `session-research-fanout` and loaded that project's skill `egress-source-relation-names`.
- Reload: a probe in `/tmp/probe-rs-1110/reload` and its control reportedly show that reload JSON makes a mid-session link loadable on two turns in the same process.
  The earlier `/tmp/probe1110b` did not test reload, so it does not count for this point.

Limits:
- The reload result comes from a headless probe, not the framework hook or the interactive CLI.
- The cross-project result covers one foreign project and one skill pair.
- Duplicate-name precedence remains as measured in Evidence and limits: Claude Code preferred the global skill.
- Full test suite and `node bin/bank.mjs check` (plan Task 6 Step 3) were not part of this smoke and are not recorded here.

## Implementation boundaries

Extend the existing skill sync flow to synchronize project links for the actual checkout or worktree used by the session, while retaining existing global sync behavior.
Use the existing ownership and conflict protections for links, without removing unrelated files or links.
Determine the sync timing by probing the real harness lifecycle before choosing a hook: a link created after skill discovery may not be visible in that session.
Do not commit machine-specific bank symlinks to the repository.

## Verification

Test creation, repeat sync, stale bank-owned links, conflicts, project isolation, and separate worktrees.
Run live probes for both harnesses from a fresh session and across at least two turns, including links created at the proposed sync point.
Verify duplicate-name behavior in Claude Code; do not promise cross-harness precedence until measured.

## Out of scope

Changing global skill scope, installing framework skills, and adding support for other harnesses are outside this fix.
