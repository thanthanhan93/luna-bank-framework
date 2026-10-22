# Group C - gbrain, remnic, honcho memory skills (instruction-design lessons)
Paths are relative to `community-memory-skills/`.
G = `gbrain/plugin/skills`; R = `remnic/packages/remnic-core/skills/remnic-memory-workflow/SKILL.md`; H = `honcho/skills/honcho-memory/SKILL.md`.
## gbrain
### Write triggers (events, store, format, provenance)
- Capture is opt-in: "automatic capture is off until the user opts in", and a chat-only instruction suppresses writes for the turn (G/brain-ops/SKILL.md:34-37).
- Triggers are explicit save requests or messages inside the opted-in scope (G/brain-ops:159-171).
- Provenance is mandatory: `remember(fact, provenance, ttl?)` dedupes and supersedes (G/brain-ops:43-45); user statements get `[Source: User, YYYY-MM-DD]` (G/brain-ops:169).
- Multi-source citations use the immutable id, `[source-id:slug]` (G/brain-ops:237-252).
- Fact `kind` is a frozen five-value enum, with private visibility pinned because `remember` defaults to world (G/brain-ops:94-98).
- Store is split: pages in a git repo, facts rows in a DB, graph links; a Back-link Iron Law applies (G/brain-ops:115-119).
- Confirm writes only after readback (G/brain-ops:231-233); a write that returns `write_pending` is not yet done (G/correction-pipeline:269-271).
### Read triggers
- Brain-first lookup runs before any external API, as a 6-step cheap-to-expensive chain: entity card, search, query, get, backlinks, timeline (G/brain-ops:127-134).
- "Don't answer from general knowledge when a brain page exists" (G/brain-ops:216).
- resolve-before-asking: the trigger is the draft, not the user's words.
- It fires when a draft contains "who is X?", calls someone "unknown", or leaves a placeholder (G/resolve-before-asking/SKILL.md:62-74).
- The chain is think, search plus page read, mounted sources, timeline and graph, then web.
- Each step says "STOP at first clear answer" (resolve-before-asking:79,91,109).
- Asking the user is the last resort and must carry a hypothesis, never a bare unknown (resolve-before-asking:147-169, description lines 7-8).
- The skill states the failure it kills with two concrete anonymized cases (resolve-before-asking:48-57).
- Tight budget: `budget_policy: query_first`, and an empty result may mean packing, so read `budget_packing` first (G/brain-ops:55-62).
- Degraded search must be reported as "keywords only", not "nothing saved" (G/brain-ops:261).
### Correction handling
- Trigger is any user-flagged error, "No exceptions. No 'I'll note that.'" (G/correction-pipeline/SKILL.md:38-40).
- Fixed response order: acknowledge, quote the wrong claim, state the right fact (correction-pipeline:44-48).
- Then an ordered root-cause chain over four stores: brain, memory files, SOUL/USER, facts table (correction-pipeline:50-97).
- The error is classified into 7 classes, and each class maps to its own fix surface (correction-pipeline:99-109).
- Fix text carries `[Source: user correction, YYYY-MM-DD]`; a hallucination gets a guard fact in the form "WRONG / RIGHT / Guard" (correction-pipeline:111-160).
- Then a propagation grep across the whole brain, then a fixed 5-line report (correction-pipeline:162-186).
- Severity tiers S1-S4 set depth: identity errors fix at once, minor ones skip the propagation check (correction-pipeline:188-195).
- Recurring-pattern table turns past errors into guards, e.g. no enumerative claims without a search (correction-pipeline:197-205).
- A correction that exposes a gap in an always-loaded file must add the missing data there (correction-pipeline:205).
- Reactive pipeline is paired with a proactive contradictions probe (correction-pipeline:207-220).
### Gates against bad writes and data loss
- brain-ingest-gate: "a raw cp or mv into the brain repo is a bug" (G/brain-ingest-gate/SKILL.md:55-56).
- Order: named-entity resolution, then dedup (brain-ingest-gate:58-66).
- It says why native dedup is insufficient: ids only, 24h exact hash, facts-only (brain-ingest-gate:74-83).
- Named things resolve registry-first, expand through aliases, and a score is "a floor for prose, never a gate" (brain-ingest-gate:108-131).
- Dedup flow: extract the core claim, search, open and read the top hit, assign a band (brain-ingest-gate:143-171).
- Do not port numeric cutoffs (brain-ingest-gate:159-162).
- The band comes from reading, not from a score; skip rules name the exceptions (brain-ingest-gate:186-200).
- It explains why a gate beats a memory note: a sticky note is not in hot context and does not generalize (brain-ingest-gate:140-146).
- Alias lists are baked in at creation so later phrasings resolve in O(1) (brain-ingest-gate:133-137).
- data-loss-gate fires on named operations: bulk forget, delete sweeps, purge, source removal, raw SQL (G/data-loss-gate/SKILL.md:58-96).
- Flow: inspect the target, show a confirmation card, wait for an explicit "yes" (not "ok"), then log (data-loss-gate:98-165).
- The card has count, size, a recoverability checklist, what would be lost, and alternatives (data-loss-gate:107-130).
- A tool flag such as `--confirm-destructive` confirms the agent, not the user (data-loss-gate:55-58).
- "No exception classes": disposability is verified per target, never per category (data-loss-gate:167-176).
- Anti-patterns list the exact rationalizations ("just cache", "only soft delete") (data-loss-gate:196-205).
### Forget and supersede
- `forget(id)` withdraws active memory only; history and backups may remain (G/brain-ops:47-48).
- Corrections use `recall`, then `forget <id>`, then `remember` with provenance; never forget by guessing an id (correction-pipeline:143-150, 266-267).
- Soft delete is restorable until purge, and purge is the point of no return (data-loss-gate:75-84).
- A fix edits the repo file, commits and re-syncs, so the two stores do not drift (correction-pipeline:117-121, 255-257).
### Code vs text enforcement
- Honest scope notes: routing is "a harness convention, not a mechanical guarantee" (correction-pipeline:42-43; resolve-before-asking:60-61; brain-ingest-gate:68-72; data-loss-gate:47-57, with a native gate listed as a TODO).
- Code-enforced parts: secret scan with `<REDACTED:pattern>` (G/brain-ops:81-90), `revision_conflict`, `permission_denied`, exit 3 for confirmation, MCP scopes, remote auto-link skipping because untrusted text can plant edges (G/brain-ops:183-196).
- Failure rules say not to dodge a refusal and not to ask for a wider scope (G/brain-ops:260-262).
- Rendered files must be fixed at the source and re-rendered; a hand edit dies on the next render (correction-pipeline:75-82).
### What makes it effective
- Concrete commands per step; stop conditions; fixed output templates.
- Named failure stories and anti-pattern lists that quote the agent's own excuses.
- Tables mapping a situation to an action.
- Sharp "Dedup" boundaries between sibling skills, and delegation instead of restating.
- Description and `triggers:` frontmatter use the user's real phrases.
### Weak points
- Skills are 250-320 lines each with heavy API detail; brain-ops mixes the policy with many version notes (G/brain-ops:42-102).
- Routing depends on a trigger match, so the gate may never load (stated by the authors).
- Duplicated per variant (`plugin/`, `plugin-variants/`, `skills/`).
## remnic (R)
- Loop is recall first, observe during work, remember last (R:32-37).
- Triggers: a new task, "what do you know about X", a save request, a durable outcome (R:19-22).
- Write rules: store only durable facts (R:48); redact secrets (R:49); keep each entry under ~300 tokens (R:37); update instead of duplicating (R:44).
- Read rules: one broad recall, 3-8 results, skip trivial requests, summarize to 1-3 bullets (R:32,41-43,50).
- Verification checklist at the end is a self-audit (R:53-59).
- No correction path, no forget or supersede, no provenance, and no gate; everything is text and relies on the agent remembering "remember at the end" (R:51).
- Effective: short (61 lines), pitfall-and-fix pairs, an efficiency plan.
- Weak: end-of-turn write is easy to skip, and "significant tool outputs" in `remnic_observe` (R:34) is vague.
## honcho (H)
- Loop is recall, respond, record; "Always record turns" is the one non-optional step (H:24-30, 70).
- Memory is a user model: peers, sessions, conclusions, and a representation that accumulates across sessions (H:16-20).
- Reads are tiered cheap to expensive: representation, context, then dialectic `chat` (H:36-42, 75).
- Writes: raw messages go in and reasoning runs asynchronously, so do not wait (H:22, 74).
- Manual conclusions are only for urgent durable facts, with "check before you store" (H:76).
- Identity discipline: one stable `peer_id` per entity, scoped sessions, one workspace (H:72-73, 77-78).
- No correction or forget guidance, and no gates; quality of memory is delegated to server-side reasoning, not to the agent text.
- Effective: separates durable concepts from volatile details that live behind links (H:12); a mental-model glossary.
- Weak: a user correction has no path to override a derived conclusion; verification is deferred to the `honcho-cli` skill (H:52).
## Cross-project
- **Triggers on drafts:** gbrain fires on the agent's own draft ("who is X?") and on operation types (rm, purge), not only on user words.
- **Gate reasoning:** each gbrain gate says why a memory note fails (not in hot context, does not generalize), which justifies a skill-level gate (brain-ingest-gate:140-146).
- **Corrections are the main differentiator:** only gbrain classifies the error, finds the store that holds it, fixes the source, checks propagation and reports; remnic and honcho have nothing.
- **Provenance and supersede:** only gbrain makes provenance mandatory and ties forget to remember.
- **Honest enforcement labels:** gbrain says which parts are convention and which are code; the other two do not.
- **Cost-ordered reads:** all three order reads cheap to expensive (G/brain-ops:127-134, H:36-42, R:41).
- **Length:** the shortest skill (remnic) has the fewest guarantees; the longest (gbrain) risks being skipped, so its rules sit in separate triggered skills.
- **Hypothesis-carrying escalation:** gbrain alone defines how to ask the user after exhausting lookup.
