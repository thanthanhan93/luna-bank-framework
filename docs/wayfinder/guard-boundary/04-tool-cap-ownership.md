---
label: wayfinder:grilling
status: closed
priority: 4
assignee: than.an
blocked-by: [02-guard-boundary]
---
# Tool-cap ownership

## Question

Is tool-cap a bank guard or a framework guard?

Today (PR 271), its declaration is a bank guard, but its `check.mjs` imports `bin/feature/tool-cap.mjs` through `BANK_FRAMEWORK`.
That framework file holds the cap table and the counter.
When the import fails, the check returns `fire: false` and the failure leaves no record.

**To settle:**
- Where the cap table lives.
- Where the counter lives.
- Who owns failure when the framework path is missing.

## Resolution

Grilled with the user 2026-11-06.

- **Ownership: Tool-cap is a Bank Guard.**
  - Meets all 3 Guard conditions (one behavior: enforce tool-call budget; reads fact: agent subagent tool call count; acts before next step: inject warning or block tool call).
  - Lives in `~/bank/guards/global/tool-call-cap/` so it remains visible, editable, and manageable via `bank guard` CLI.
- **Cap table ownership: Bank Guard owns configuration.**
  - The cap table / budget numbers live with the guard declaration in the bank (in its metadata, configuration, or companion file) so users can tune subagent limits without modifying framework code.
  - Framework provides sensible fallback defaults only.
- **Counter state ownership: Engine-provided service.**
  - Engine provides a standard, first-class runtime helper / service for cross-event state (storing counters in `~/.cache/luna-bank/tool-cap/`).
  - Guard checks call this standardized engine capability rather than manually rolling ad-hoc disk I/O and locks.
- **Failure handling: Surface errors, no silent fail-open.**
  - When framework path is missing, import fails, or state backend errors out, the engine records/logs the error to stderr/diagnostics.
  - Failures must not be swallowed silently (`catch { return { fire: false }; }` without logging is rejected).

