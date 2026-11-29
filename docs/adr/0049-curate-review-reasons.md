# 0049: Curate decline reasons

- **Status:** accepted
- **Date:** 2026-11-29
- **Supersedes:** the decline-reason decision in [ADR 0043](0043-curate-pipeline-shape.md).

## Context

Reviewing a draft requires a decline reason for later runs, but requiring the user to write one adds a step when they have already chosen to decline.

## Decision

When the user declines without a reason, the reviewing agent writes one and identifies it as agent-written.
The user may provide their own reason instead.

## Rejected

- Require the user to write every reason: it adds work after the user has made the decision.
- Store the draft's decline hint as the reason: it is context for review, not a decision.
