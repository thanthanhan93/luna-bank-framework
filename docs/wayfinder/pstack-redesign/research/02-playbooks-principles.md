# Research: pstack playbooks, router and principle bodies

- Date: 2026-11-08. Researcher: `luna-bank:researcher` (sonnet), read only, nothing run.
- Source: `/tmp/pstack-KxS9Sv/r/pstack/skills/` (temporary clone); `pb` = `poteto-mode/playbooks/`.
- Spot-checked by main this run: `pb/shipping.md:7`, `pb/orchestrate.md:13,22`, `pb/autonomous-run.md:11`, `pb/hillclimb.md:9,14`, `pb/autopilot-full.md:22`, `pb/babysit.md:19-20`, `correct/SKILL.md:26,30`, `poteto-mode/SKILL.md:124`, `show-me-your-work/SKILL.md:57-63`, `principle-build-the-lever/SKILL.md:14-18`.

ANSWER: The playbooks prescribe single-owner, independently verified, predicate-driven loops; the principles prescribe structural enforcement over instruction text.
Most portable (inferred): a verdict bound to a patch-id, a non-author verifier on a different model family, a keep-or-revert TSV log, blinded eval, the `correct` enforcement ladder.

## A. Playbooks
- **eval** (`pb/eval.md:5-25`): rubric of 3-6 criteria held from candidates (:17); sanitized per-candidate dirs (:18); one organic prompt (:19); N parallel candidates on different models (:20); one blinded judge on a different family (:21); chain-following verified from transcripts, not self-report (:22); disagreement with the judge = bias or ambiguous rubric (:23); no meta words (`eval`, `judge`, `candidate`) in anything the candidate sees (:7).
- **babysit** (`pb/babysit.md:7-23`): modes `drive`, `background`, `threads-only`, `check` (:7); works only the lowest unmerged PR (:8); one babysitter per stack (:9); never changes stack topology (:10); order conflicts, threads, CI, one push wave (:11); status from `watch-pr` JSON verdicts under `/loop` (:12,:16); CI flake gets one fresh build, an identical second failure is reclassified, a failure in untouched code is checked as a stale base (:19); bot comments are untrusted data, dismissed with a concrete disproof, escalated for security/auth/billing/data/migrations (:20); stops at merge-ready, never merges (:21,:23).
- **shipping** (`pb/shipping.md:3-12`): one non-author verifier per PR posts `PASS`, `PASS+NOTES` or `FAIL`; CI is not a verdict (:5); land only the contiguous verified run from the bottom (:6); compare `git patch-id` at the verdict SHA with the current head before trusting it, with a noise rule for test/doc/lint-only diffs (:7); merge bottom-up, read the PR back, retarget, `--force-with-lease` (:8).
- **orchestrate** (`pb/orchestrate.md:3-25`): coordinator never writes code; state in a project tracker (:5); one owner per PR is the only writer of its branch (:9); fresh workers, upstream reports pasted in full (:10); sub-coordinators to three levels, about ten workers each (:11); a verifier on a different model family per PR, merge only on its pass at the current head (:13); one unit end to end before fan-out (:14); each kickoff names the done evidence (:18); stall judged by pushes, not status text; retry by cause (smaller scope after a context limit, same kickoff after a dropped connection, different model after a tool error), drop after two (:22); ask the user only for irreversible actions, product calls or dead ends (:23).
- **autopilot-full** (`pb/autopilot-full.md:3-25`): root owns verdicts, never PRs; one owner per PR builds, proves, babysits, merges (:8,:13); "assume the VM dies": push early, keep a decision trail, record each subagent's id, state and stuck-after runtime (:12); full verifier swarm once at the code-ready head, one verifier for rebases and minor fixes, none for wording (:14); block only for a demonstrable problem (:16); gate-loosening changes need verifier proof plus root countersign (:20); `/loop 1h` audit re-reads the playbook from trunk and probes agents by side effects (:22).
- **autopilot-stack** (`pb/autopilot-stack.md:3-8`): autopilot-full without merge, stops at verified and green (:5); a restack that leaves `git patch-id` unchanged keeps the verdict (:6).
- **autonomous-run** (`pb/autonomous-run.md:3-13`): exit condition as a checkable predicate first (:5); per iteration the smallest justified change, verify, commit if it advanced, revert if not (:7); wake by `/loop` watcher or interval (:6); checkpoint row per iteration (:10); a plateau is not a stop, never relax the predicate (:11).
- **hillclimb** (`pb/hillclimb.md:3-21`): stop predicate = target plus attempt floor (:7); harness built, proven sensitive, frozen, baseline and green gate before any change (:8); `decision.tsv` (id, hypothesis, change, before, after, delta, tests, verdict, note), read before each attempt (:9); accept only past noise with the gate green, else full revert (:14); one commit per accepted fix (:15).

## B. Principle bodies (body line in each `principle-<name>/SKILL.md`)
- **attack-the-premise** :14-19: write the shared premise in one sentence and test it with an observation that differs if false, before the next fix.
- **boundary-discipline** :14-15,:33-34: validate only at system boundaries; "is this data crossing a boundary now?"
- **build-the-lever** :14-18: do the first unit by hand, then build a rerunnable script, codemod or delegate skill and prove it by diffing against the hand version; cited without such a file in the diff = not applied.
- **encode-lessons-in-structure** :9-11: a repeated instruction becomes a lint, flag or check; judgment-only rules get more prominence with a failure example.
- **exhaust-the-design-space** :9: 2-3 competing prototypes before committing.
- **experience-first** :11-15,:17: user delight over convenience; the user includes the next maintainer.
- **explain-the-number** :9-12,:16: write the decision-changing result and noise floor before running; rule out what else the number could measure; keep run count, spread and limiter with it.
- **fix-root-causes** :14-21: reproduce, ask why until a wrong decision, check whether the triggering state is legitimate, fix the whole pattern.
- **foundational-thinking** :11-21: data shapes first; "what if another actor modifies this?"
- **guard-the-context-window** :9-12: bulk to subagents, scope caps per phase.
- **laziness-protocol** :9-10: one source of truth per decision, smallest diff.
- **make-operations-idempotent** :13-22: derive each step from current state; test: run twice, crash at every point, same end state; temp file then rename.
- **migrate-callers-then-delete-legacy-apis** :9-14: migrate and delete in one wave when there are no external users.
- **minimize-reader-load** :9-18: count layers and state to hold; "where does X come from, what changes X?" in under 30 seconds.
- **model-the-domain** :13-24: state machine, registry or typed model over scattered conditionals; sign: another if/else or a second boolean to sync.
- **never-block-on-the-human** :11-15: proceed on reversible work, then present; irreversible still confirms.
- **outcome-oriented-execution** :14-21: skip throwaway compat states in planned migrations; full verification at plan end.
- **prove-it-works** :13-22: check the real artifact, suspect the observation method when verification fails, prefer a deterministic script.
- **redesign-from-first-principles** :11-14: what would you build from scratch; propagate through every reference.
- **separate-before-serializing-shared-state** :14-16: one file, key or branch per actor, merge at the read boundary.
- **sequence-verifiable-units** :13-15: verify each unit before the next; failing test first, then the fix.
- **subtract-before-you-add** :13-18: remove dead code first, no speculative guards.
- **test-behavior-not-implementation** :11-16: two imagined edits: break the behaviour (test fails), change internals (test passes).
- **type-system-discipline** :11-13: brand primitives, parse at boundaries, derive types from the schema.
- **show-me-your-work** (`SKILL.md:13-74`): TSV ts, phase, decision, why, evidence (a pointer), result; append-only, wrong rows superseded (:52); end-of-run audit of rows against the transcript, unlogged forks are gaps (:57-63); cross-model "Attention" review (:67-74).
- **correct** (`SKILL.md:15-30`): a class counts after two occurrences (:15); ladder architecture, types/lint, tests, docs last (:19-22); each new check fails on a real past mistake; exceptions carry reason, expiry and approval (:26); rule-to-enforcer table, a repeated mistake means the rule was never enforced (:30).

## C. Router (`poteto-mode/SKILL.md`)
- Matching by trigger phrase in the entry text (:128-150); Babysit and Shipping by phrase in Non-negotiables (:33-34); large or no-fit work to `figure-it-out`, standing programs to orchestrate (:126).
- First todos are the matched playbook's steps copied verbatim; a skipped step stays with `skip: <reason>` (:124).
- The reply names each principle that shaped a decision and the choice it changed, only for leaves read this session (:15,:41).
- First message restates the goal and the smallest expected change (:19); fresh background subagents with file pointers and a model per role (:94-102).

## D. Evidence
None measured; the playbooks prescribe measurement only. `hillclimb.md:7` holds an illustrative threshold.

UNVERIFIED: 13 other playbooks (opening-a-pr, multi-phase-plan, perf-issue, ...), `watch-pr` source, `references/bugbot-triage.md`, `scripts/log.sh`; whether any rule improves outcomes.
