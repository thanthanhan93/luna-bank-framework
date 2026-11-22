# Backlog status lanes implementation plan

Goal: Implement the approved status lanes and migrate open backlog items so dispatchers can see each item's phase, owner and waits.
The approved proposal owns the behavior and scope: `docs/proposals/2026-11-21-backlog-status-lanes-proposal.md`.
The kanban tab remains a separate item.

## Execution

The lead owns sequencing, reviews and integration.
Each implementation or fix unit gets a fresh Orca antigravity worker using `gemini-4-hydrogen-high` in this worktree.
Each unit gets an independent Orca antigravity review using `gemini-4-neon-high`; failed reviews return to a fresh coder.
Use `gemini-4-argon-high` only after a unit's hydrogen coder fails review twice, and report its use.
Workers receive the proposal, their file ownership, acceptance checks and the instruction to read the pstack worker rules first.
Avoid concurrent edits to shared files; sequence units where their ownership overlaps.
No implementation starts before the coordinator approves this plan.

## Units

1. **Item model and command contract.** Implement the explicit frontmatter fields, parsing and writes in the backlog entity and command flows, including `status`, `assign`, `comment`, `todo`, `show`, and delegated `claim --branch --checkout`.
   Preserve Notes and append-only Comments, validate transitions and required inputs per the proposal, and set done on explicit completion and sync.
   Add behavior tests for valid and rejected commands, bounded show output, comment history, claims, and completion.
   Verify with the focused backlog entity, command and sync tests.
2. **Drift and readers.** Make explicit status authoritative; keep derived lifecycle facts only as drift flags.
   Update list, SessionStart context and serve readers, with tests for representative status and drift combinations and no false inference from Todo text.
   Verify focused backlog, context and serve tests.
3. **Consumer and documentation migration.** Inventory current readers and callers of the removed conventions and rename command, including tests, CLI help, coordinator instructions, protocol, glossary and applicable specs.
   Migrate each to the new commands and status model, cite the owning definition instead of duplicating it, and remove obsolete behavior and legacy one-line claim parsing.
   Verify relevant tests and `node bin/bank.mjs check`, reporting any existing bank failures separately.
4. **Open-item migration.** First prepare and run a read-only dry run over open items across the bank, listing each proposed status, assignee, waits-on and Todo conversion, including ambiguous cases and existing values.
   Review that listing against the proposal and preserve item content; do not guess owner decisions or overwrite concurrent changes.
   Apply the migration only through `node bin/bank.mjs backlog` commands, never direct bank file edits; rerun the dry run and verify the resulting items and drift flags.
   If the available commands cannot perform a lossless conversion, stop and report the gap before writing bank data.
5. **Integration and delivery.** Review the combined diff and all worker reports, run `node --test --test-reporter=dot bin/ adapters/ tools/`, and address failures through fresh workers.
   Fetch and merge `origin/main`, resolve conflicts and re-run affected checks plus the required full suite at the resulting head.
   Use the `pr` skill to open one non-draft PR; report its number and verification evidence to the coordinator.
   Never merge the PR.

## Review and migration safeguards

- Each reviewer checks the unit against the proposal, relevant standards, actual callers and the unit's tests; the lead reviews the resulting diff.
- Command tests use isolated fixture banks; the live migration runs only after the implementation passes review and focused tests.
- Migration dry-run output identifies exact items and proposed edits before any live write; concurrent changes or ambiguous mappings stop the affected item for coordinator guidance.
- Report test failures with the command output and distinguish pre-existing failures from regressions without claiming an unrun suite passed.
- After the plan is written, ask the coordinator for approval and end the turn; no code or live migration runs before that reply.
