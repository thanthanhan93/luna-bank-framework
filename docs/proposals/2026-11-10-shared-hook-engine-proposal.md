# Proposal: Shared hook behavior with isolated checks

Date: 2026-11-10.
Superseded by: `docs/proposals/2026-11-11-hook-standards.md`.
Scope: design proposal only, not implementation.

## Goal

Keep hook behavior and composition in the framework so a CLI adapter translates the host event and the framework result rather than owning the behavior.
Start with `before-tool`, preserve existing behavior and document how to add parity for a later event.
The research evidence and probe limits are in `~/bank/docs/luna-bank-framework/reports/2026-11-10-hook-engine-redesign-report.md` in the bank.
This proposal replaces the implementation direction in the earlier worktree proposal `docs/proposals/2026-11-10-unified-hook-behavior.md`.

## Current problem

The previous proposal assumes checks return values even though they write directly to stdout and does not protect completed results against a shared timeout.
The previous implementation plan `~/bank/docs/luna-bank-framework/reports/2026-11-10-unify-hook-behavior-plan.md` in the bank also makes the new command depend on the bank even though existing checks can run without it.
That plan is not safe to execute as written.

## Proposed design

### One behavior owner, host-specific entry points

Introduce a common `before-tool` coordinator in the framework.
It owns which checks apply, how their results combine and their failure policy.
Each host adapter owns event normalization, invoking the coordinator and translating its result into the host interface.
Preserve the process seam: adapters do not import framework internals.
The coordinator may use independently bounded child processes or equivalent non-blocking execution internally; the design does not assume all checks can run safely within a single synchronous timeout.
Other event moments can later use the same entry convention without being implemented in this change.

### Results and stdout

Refactor each applicable check to return a structured result instead of writing directly to stdout.
Existing command wrappers print their returned results while they remain live callers, preserving their current CLI contracts.
The coordinator combines results and its entry point emits one valid reply or no reply.
A deny and an additional context are independent fields, not competing priority alternatives.
Preserve `updatedInput`, notices and context where the host supports them.
Preserve context and notices when another result denies the call.
The final native reply mapping must be tested per host rather than assuming a single shape works everywhere.

### Missing bank

The coordinator entry must run without a bank.
Run `git-guard` and Claude's `agent-isolation` even when the bank is missing.
The worktree reminder in `git-guard` reads bank data, so preserve its existing missing-bank behavior as well as the other bank-dependent checks' fail-open behavior.
Preserve pi's current behavior when no session ID is available and preserve Claude's current dispatch behavior for a missing session ID.
Do not add a new missing-bank notice without a separate decision.

### Independent timeout and failure behavior

A completed deny must not be lost merely because another check times out or crashes.
Retain independent check deadlines and env overrides, and preserve existing failure isolation and applicable host timeouts.
A single outer process killed before it emits a reply cannot meet that requirement; do not claim otherwise.
Before choosing the execution mechanism, prove with a test that a fast deny survives a separately stalled check under the real adapter deadline, and test the reverse case.
If the host imposes one deadline that makes the existing contract impossible, keep the existing independent host wiring for that host until a tested design meets the contract; document the limitation rather than silently changing semantics.
If the coordinator uses a reply deadline derived from the host deadline, explicitly test what happens to each unfinished check.
A derived reply deadline does not by itself prove preservation of independent check timeouts or results.
The fallback may apply to all hosts if none can meet the contract.

### Host differences and result merging

Preserve the current git-deny priority over guard-deny for opencode and pi, and preserve the current distinction in opencode's verdict cache unless explicitly changed by a separate decision.
Preserve Claude's `Agent` input rewrite and its worktree reminder.
Claude Code v2.1.318 was probed with separate and combined deny/context and with combined allow/rewrite/context; do not generalize the observation to other versions or untested combinations.
Before consolidating Claude's registrations, compare old and new behavior with live probes, including an `Agent` rewrite and simultaneous outputs.
Host capabilities that lack an inject or rewrite channel remain documented differences, not fabricated parity.

## Candidate approaches

| Approach | Result | Cost / risk |
|---|---|---|
| **A. Common coordinator with isolated checks** | Behavior and composition have one owner; failure isolation is required. | More process or coordination machinery; host deadlines must be proven. |
| **B. One synchronous process with a shared deadline** | Simple single entry point. | A slow check can lose a completed deny; changes timing and failure behavior. |
| **C. Existing wiring plus parity tests** | Preserves the current execution paths. | Behavior coordination remains spread across adapters. |

Recommend A because it targets the user's locality goal without treating timeout behavior as optional.
Use C as a temporary host-specific fallback when A cannot be proven safe.
Reject B as the default because a shared deadline alone does not preserve independent results.

## Verification and delivery

- Compare old and new results for allow, git deny, guard deny, both denies, context with deny, input rewrite, malformed input, missing bank, missing session ID, timeout and crash.
- Run deterministic slow-check tests in both directions with env-overridable timeouts, and verify a completed result is not discarded due to a sibling timeout.
- Check all current callers before changing or removing existing commands, including hook definitions, adapters, docs, skills and tests.
- Probe each affected CLI live using the actual new integration, including at least two turns in one session; use an isolated plugin configuration for Claude so the probe runs the candidate, not a stale plugin cache.
- Update `docs/spec/memory/adapters.md` after implementation with the adapter parity guide: event capability discovery, canonical inputs and outputs, failure and deadline behavior, wiring, contract tests, live smoke and the parity table.
- Run the structural and relevant adapter tests, and record untested hosts or versions explicitly.

## Open engineering questions

- Which concrete coordinator transport preserves completed results under each host's deadline without moving behavior coordination back into adapters?
- What are the actual worst-case latency and failure modes for each existing `git-guard` branch, including env overrides and process startup?
- Does a single Claude hook preserve every required output combination and precedence on the supported host versions?

These questions must be answered by a targeted probe or contract test before the affected implementation is settled.
This proposal does not authorize treating an unproven fallback as equivalent behavior.
