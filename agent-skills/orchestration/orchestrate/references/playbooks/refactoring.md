---
when: The change moves or reshapes structure and keeps behaviour the same.
---
# Refactoring

The structure changes; the behaviour does not.

1. Step 1: pin current behaviour before any structure moves: a test that already covers it, or a characterization test or recorded output that the first call adds. Type check and lint are not a pin.
2. Step 1: name the target shape as if built today; the reshape removes branches, states or layers, never adds indirection. A missing feature or real bug found on the way goes to its own item.
3. Step 2: the first call subtracts (dead code, one-caller wrappers, orphan references), then the reshape follows.
4. Step 2: a moved or renamed API migrates every caller and deletes the old one in the same task; no shim, no parallel old and new path.
5. Step 3: a brief that changes a function other files call lists those callers and how each was found (grep, graph query, a test that runs it).
6. Step 4: the pin stays green after every call; grep each rename across code, strings and docs.
7. Step 4: for a reshape over more than one module, diff old and new outputs on the same inputs and paste the result as the equivalence proof.
8. Step 6: the PR body names the pin, the equivalence proof and what got simpler; a diff that makes nothing simpler is reverted.
