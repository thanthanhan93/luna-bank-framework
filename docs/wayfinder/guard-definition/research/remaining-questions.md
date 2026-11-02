# Remaining questions: guard map (tickets 06, 05, 04, 02)

Input for critic rounds; the user decides each question after review.
Definition settled: `../01-guard-conditions.md` Resolution.
Lifecycle round 1 settled: `../06-guard-lifecycle.md` "Round 1".
Destination: `../map.md` (an approved proposal defining Guard and its management; nothing built).

User's goals for management (2026-11-01, translated):
- The user decides to add a guard, based on the agent's observation or the agent's own analysis of sessions; once the agent holds the Guard definition, working together is easy.
- Guards must be managed: when the user asks, they are presented in a format that lets the user decide on removal; an interface retrieves a guard's information and removes it safely; user or agent may remove, without breaking other guards.
- Each guard leaves a signal, as evidence of effectiveness or of bugs.

Each question: why it matters, options, candidate answer (the main session's, not settled).

## A. Lifecycle (ticket 06, after round 1)

### A1. Interface operations
Why: the user asked for an interface to retrieve and remove safely.
Options: (a) a `bank guard` CLI (`list`, `show <id>`, `remove <id>`) plus lint in `bank check`; (b) files only, the agent reads and edits them; (c) a skill that wraps (a).
Candidate: (a); the agent and the user call the same commands, so removal is one checked path.

### A2. Presentation format
Why: the user decides removal from what is shown.
Fields candidate, one block per guard: behaviour, witness (`source:`), event and fact read, effect, owner tag, scope, created, runs and fires since created, last fire, follow-through after fires (agent complied vs repeated the miss), open bug reports.
Question: is that the right set, and is "follow-through after fires" measurable?

### A3. What "breaks other guards" means, and how removal prevents it
Why: the user's safety requirement.
Ways one removal can break another: a shared hook command or script holding several guards (`git-guard` holds 3); a shared helper; two guards on one event whose order matters; a guard reading state another guard writes; an instruction text that points at the guard.
Candidate: one declaration per guard, read by one engine, so removing a declaration touches nothing else; `remove` refuses when another declaration references the guard; after removal the remaining guards' tests run (A6).

### A4. Who may execute a removal
Why: the user said user or agent may remove; adding needs the user's decision.
Options: (a) the agent removes on its own when a removal condition holds; (b) the agent removes only on the user's order, otherwise proposes; (c) the agent removes on its own only for a stated condition (instruction gone), proposes for the rest.
Candidate: (b), symmetric with adding.

### A5. Removal triggers the agent proposes
Candidates: the behaviour is no longer expected (instruction dropped); no fire over a long period; high false-positive rate (fires the agent or user overrides); the behaviour stopped recurring even before the guard fired (redundant).
Question: which are triggers, and is "no fire for long" a reason to remove (it may mean the guard works by its presence) or only a reason to review?

### A6. Test contract
Settled: fires on the failing case, silent on a normal case.
Open: where the test cases live (with the declaration or in repo tests); who runs them (`bank check`, a test command, on every guard change).

### A7. Signal content
Why: evidence of effectiveness and bugs.
Options: (a) counts only (runs, fires); (b) each fire with event, fact and the agent's next step; (c) (b) plus check errors and crashes.
Candidate: (c); silent runs as counts, fires and errors as records.

### A8. Detecting repeated failure (map "Not yet specified")
Why: the agent proposes from observation and session analysis.
Sources: log `Lessons:` with user quotes, stub `signals:`, `CORRECTS` lines, eval results.
Question: which sources count as a witness, and does /curate group misses by behaviour to propose a guard?

### A9. Instruction text after a guard exists
Why: Syzon moves a rule out of the prompt into a matched hook to save tokens.
Options: (a) text stays unchanged; (b) text shrinks to a pointer; (c) text is removed when the guard covers it fully.
Candidate: (a) until signals show the guard works, then the user may choose (b) or (c).

## B. Declaration and storage (ticket 05)

### B1. Is Guard a fifth bank layer
Why: the glossary names four layers (Rules, Knowledge, Work, Skills).
Options: (a) new layer `guards/<scope>/`; (b) inside Rules (`rules/<scope>/` with a guard section or sibling file); (c) framework code only.
Candidate: (a); guards are bank-managed, scoped like rules, and have their own lifecycle.

### B2. Declarative data or code per guard
Why: facts read range from a tool name to reply characters to a transcript.
Options: (a) declaration only (event, matcher, message), read by an engine; (b) a script per guard; (c) declaration plus an optional check script when a matcher cannot express the fact.
Candidate: (c).

### B3. Declaration fields
Candidate: id, behaviour, event, fact read, effect, message, `source:` (witness), scope, created, test cases; owner tag only for `framework` and `harness` entries listed for completeness.
Question: missing or excess fields?

### B4. Cross-CLI
Why: the bank serves Claude Code, opencode, pi; block works on all three (ticket 03).
Options: (a) one declaration, adapters translate per CLI; (b) one declaration per CLI.
Candidate: (a).

### B5. Where signals are stored
Options: (a) stub `signals:` per session; (b) one counter file per guard; (c) both (records in stubs, counts aggregated by a command).
Candidate: (c), aggregated by `bank guard show`.

### B6. Instruction held outside the bank
Why: the source is not a definition condition, but the witness and A9 refer to the instruction.
Options: (a) guardable wherever the text lives; (b) move the text into the bank first.
Candidate: (a); A9 applies only to bank-held text.

## C. Moments and effects (ticket 04)

### C1. Effect per moment
Why: effects are an open list in the definition, but each harness moment supports only some.
Question: which effects are allowed at prompt-submit, before-tool, after-tool, turn-end, and which reach the agent before its next step on each CLI (Claude Code PreToolUse `additionalContext` arrives after the call; Stop output reaches the model only if the hook blocks or a relay passes it on)?

### C2. Check error behaviour
Options: (a) all guards fail open; (b) block guards fail closed, others fail open (Syzon §2); (c) declared per guard.
Candidate: (b).

### C3. Loop cap for `continue` at turn-end
Question: what bounds a turn-end guard that keeps the agent going (count per session, per guard)?

### C4. CLI lacks the moment or effect
Options: (a) degrade to the nearest effect (block or inject); (b) record a gap, rely on the text there; (c) declared per guard.
Candidate: (b) by default, (a) when the declaration allows it.

### C5. Remind must not auto-approve
Syzon: a remind must never return `permissionDecision=allow`.
Question: a protocol constraint, or an engine detail outside the proposal?

## D. Reminder experiment (ticket 02)

### D1. Does the experiment gate the proposal
Why: it measures whether block and inject change sonnet's behaviour where text failed.
Options: (a) run before ticket 04, its result shapes C1; (b) run after the proposal, as evidence for the first guard; (c) drop it.
Candidate: (a).

### D2. Is the design enough
Current: two skills, inject at after-tool vs block at before-tool, record skill loaded, required step done, runs.
Question: enough cases and runs to decide, and does it measure follow-through, which A2 and A7 need?

## E. Cross-cutting

### E1. Rename `context-guard`
Why: map "Not yet specified"; the word guard should mean only the new concept.
Question: rename now, in the proposal, or leave it since its checks are guards tagged `framework`?

### E2. Proposal shape
Question: one proposal (definition, lifecycle, declaration, moments) or the definition plus lifecycle first, storage and engine in a later proposal?
