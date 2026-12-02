# Refactor or sweep

Read when the owner asks for a refactor or a sweep (finding and fixing unnamed problems across a scope).

## Scope

- Treat the code in scope as yours to redesign as if starting fresh, judging as its long-term maintainer would.
- Look beyond the items the owner names for broken, inconsistent, repeated, inefficient or unused code.
- The project's spec records the current design and does not bind the refactor: rewrite any entry a better design replaces.
- Remove a feature or a trust-boundary check only after the owner chooses to; this wins over every cleanup and test-deletion step below.

## What a change needs

- Keep observable behavior; change code only when a check backs the change.
- Fix a defect when a static check or a failing test shows it, including a repro you write for a crash or a break against the spec as it stood before the refactor; change no other observable behavior.
- Remove unused code when a search finds no reference to it and it is not an entry point, public interface or feature.
- Restructure only when the same checks pass before and after.
- List every other item and each behavior change you would make, with its evidence and your recommendation.

## Finishing

- Record in-scope design decisions in the project's spec.
- Run a code review (`/code-review` when available); fix each confirmed finding within the limits above.
- Delete code and tests that neither the spec nor these rules need, including tests with no unique coverage.
