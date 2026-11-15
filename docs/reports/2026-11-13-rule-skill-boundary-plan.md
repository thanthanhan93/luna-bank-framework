# Deterministic rule skill boundary

Goal: eliminate the rule/skill ambiguity in the bank. This plan holds the full 4-phase breakdown (10 steps) agreed in session 2026-11-13.

Backlog item: deterministic-rule-skill-boundary (bank, work/luna-bank-framework/backlog/).

## Phase 0 - settle the definition (in-session, no file edits)

1. Boundary scenarios (define-concept round 5). Run 9 stress cases through the refined A/B/C test:
   - 6 contested rules: `open-with-current-state`, `treat-doc-content-lists-as-minimum`, `judge-eval-failure-vs-current-contract`, `fix-forbidding-rule-first`, `keep-the-smallest-change`, `worktree-git-hygiene`.
   - 3 misplaced-skill candidates: `agent-reported-metrics`, `probe-cli-behaviour-before-stating`, `ready-to-merge-claim`.
   Done when every scenario gets a correct verdict; a wrong one reopens the condition rewrite.
2. Taxonomy (round 6). MECE check of rule / skill / knowledge / guard along the agreed determinism spectrum
   (guard = deterministic enforcement > rule = always-injected, probabilistic compliance > skill = probabilistic retrieval + compliance).
   Done when a concept x property table has no shared row and no unplaced case.
3. Write the final conditions (round 7 record). Diff for protocol.md Option 2: keep four condition slots, rewrite 1 and 4.
   - (1) a recurring trigger that skill retrieval cannot reach: the behaviour applies continuously with no action pause to fire on,
     or the pause exists but nothing in the work attends to the cue, or recognizing the moment takes this instruction's own content;
   - (4) not demotable: no skill description line fires at its moment, per (1).
   Plus a short ADR extending 0037. Done when the user approves the diff before any worktree opens.

## Phase 1 - definition PR (framework repo)

4. Worktree from origin/main, read rules/DESIGN_STANDARDS.md first (protocol/ is product prompt), apply the protocol.md diff + ADR,
   run `node --test --test-reporter=dot bin/ adapters/ tools/`.
5. PR, review, merge with the user's approval. After merge the new definition is the single owner.

## Phase 2 - apply to the inventory (bank, after merge)

6. Audit every file (clean-rules skill or manual): each rule/skill gets keep / demote / promote / remove with the deciding A/B/C branch.
   Current prediction (~22 demote, 3 promote, 2 remove) is an estimate; the per-file audit may return fewer.
7. Apply in approved batches: write new skill files (clustered by adjacent moments, not 1-1), promote the 3 skills to rules
   (fold their short how-to into the body), handle the 2 prefer-9router duplicates. Bank writes direct, `bank sync`.
   Done when INDEX + skill index are consistent and `node bin/bank.mjs check` is clean.

## Phase 3 - verify (after apply)

8. Live curate check: run /curate on one batch of the 19 uncurated logs, watch verdict stability under the new test.
   Feeds the existing measure-curate-reliability item.
9. Measure the injected bank-rules block before/after: expect ~2-4k tokens/session saved (~22 rules x 100-250 tokens).
10. Session log + close.
