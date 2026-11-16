---
when: The change corrects behaviour that is wrong today (a bug, a regression, a wrong output).
---
# Bug fix

Every shipped line traces to runtime evidence; a change that "might help" is a hypothesis, not a fix.

1. Step 1: reproduce the failure yourself before any split, read-only or in a scratch dir outside the repo (`mktemp -d`): run the failing command, or a throwaway script that shows it. No repro after trying: say what you tried, and the item's first Todo is getting one; never brief a fix for an unreproduced bug.
2. Step 1: find the cause by elimination: list the hypotheses, run the check that rules out the most, read real output (logging goes in the scratch copy). Name the mechanism and its evidence before step 2; when evidence refutes a hypothesis, drop what it motivated.
3. Step 1: two fixes resting on one premise have failed: write the premise down and test it directly before a third fix.
4. Step 2: the fix is the smallest change the evidence justifies, at the first place the system went wrong; a guard is a fix only when the state it handles is legitimate.
5. Step 2: tier is complex when the fix changes an interface, a schema, a concurrency or a security invariant, even inside one function.
6. Step 3: the brief holds the repro command, its failing output, and that the failing test lands in a commit before the fix.
7. Step 4: the surface run of the Verification bar is the original repro, now passing; unit tests alone do not show the bug is gone.
8. Step 5: a fix to code that enforces a security or data-integrity invariant gets an L `reviewer` beside the usual review.
9. Step 6: the PR body states what broke, the root cause, the fix, and the failing and passing output trimmed to the assertion.
