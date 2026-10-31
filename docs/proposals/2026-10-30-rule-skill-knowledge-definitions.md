# Proposal: layer membership defined by intrinsic properties (reasoning record for ADR 0037)

- **Status:** implemented 2026-10-30 (spec edits in the same PR); user accepted 2026-10-30 ("đồng ý 2,3,4", then option (a) for drift occasions)
- **Date:** 2026-10-30
- **Source:** design discussions with the user 2026-10-29/30; four critic reviews 2026-10-30 (two opus on the design doc, M+L on the ADR); the decision itself is [ADR 0037](../adr/0037-layer-membership-definitions.md) — this doc records how it was reached
- **Bank design doc:** `work/luna-bank-framework/docs/2026-10-29-rule-definition-and-tiering-proposal.md` (settled draft this proposal implements)

## Problem

The old definitions priced membership by the wrong axis. "An evidence-backed lesson" (rules) checked where a lesson came from, never whether it belonged in always-loaded context: a 2026-10-29 Hoare-triple audit of all 36 rules found all 4 failures on the trigger side and none on evidence. The old knowledge test ("still true next month, not readable from the repo or git") lacked state-independence, so snapshots and counts ("As of 2026-10-18, 176 atomic notes") passed as knowledge.

## Anchor

Mid-review the user stopped a drift toward reopening settled points:

> "các đề xuất chỉnh sửa này tôi cảm thấy chúng ta đang lệch qua những điểm đã chốt ban đầu, chúng ta cần 1 anchor đủ chắc dựa trên mục tiêu để tiếp tục"

The goal: **definitions let any session mechanically decide which layer a lesson or fact belongs to, priced by load cost.** A change enters only if it (1) fixes a factual error or internal contradiction inside the artifact, (2) imports no system mechanics, limits or policy into definitions (costs are stated in Context), (3) does not reopen a settled point that is not self-contradictory. Q in the rule definition means postcondition — the required state after following, checkable true/false — not "kết quả đạt được".

## Cost model (Context facts, not definitions)

- Rules load at every session start; overflow rules become a "not loaded (budget)" path stub and `check` warns.
- Every skill's trigger description is resident every session; only the body loads at match.
- Knowledge notes never load; each costs one line of a finite INDEX budget (cap 120, ~99 used).

## Reasoning per definition

**Rule (4 conditions).** Provenance alone was too weak (audit above); the missing axis was applicability. Condition 1 (self-hidden recurring trigger) is what justifies residency: if the situation self-reveals or prompts a lookup, a rule cannot pay for itself. Condition 3's `source:` is a **witness** to condition 1 — a recorded miss (the trigger occurred and the agent did not act: user correction, bug, waste); a user order stands in for the miss, the owner accepting the cost without one. An earlier form ("shows real harm in its absence") read as provenance and contradicted the knowledge side's ban on origin gates; the witness form ties the evidence to the property it vouches for. Condition 4 was "last resort, kept only because the trigger must be resident" — untestable; the testable form: the trigger cannot be stated as a skill description line that fires at the right moment, or the needed behaviour is the trigger itself.

**Knowledge (4 clauses).** First framing — usefulness to future tasks — rejected: judge-dependent, speculative. Second — invariance — corrected by the user to *relative* invariance with baked-in decay, then stated positively: **external and stable** (truth changes only by events outside our own activity, slowly enough to outlive the tasks that need it; no claim whose truth is a function of our date, branch, volume or code). "Independent of our state" was folded in after both critics found it identical to slow decay from the other side. Re-checkable (source, against the world or with the user), atomic declarative, not cheaply recoverable (one search or one targeted blame; pointers — where to open, not what is true — exempt). The "earned by a failure" clause was removed: it was the training filter we had already rejected, inverted into a provenance gate — it excluded valid notes (mem0.md cites doc URLs; architecture-vs-design-patterns.md cites a user order) and fought the re-checkable `source:` for the same field. Failure moved from admission to maintenance (drift occasions).

**Skill.** The only load-on-demand mechanism: content plus a trigger description. Creation guards (default to editing an existing skill; a new skill needs a recurring moment, no existing owner, enough content for a trigger description, user approval — /curate proposes, never creates alone) are process, stated in their own sentence.

**Scope is part of the cost**, decided after the four conditions: route by the trigger's recurrence domain; unsure → project (a narrow error is recoverable, a broad one wastes silently and overflows the budget).

## Heuristics (kept out of definitions)

- "Still true next month" — a cheap first check for the external-and-stable clause, not a clause.
- Dated past events ("on D, X scored Y") are fixed facts and pass; present-tense "X passing" is a state snapshot → log. The boundary is tense and date, not the tool that produced the number.
- Usefulness is not a gate: it emerges from search demand, and a note at rest costs one INDEX line.

## Drift occasions

Occasions that catch drift (task edits owning code; upgrade/changelog read; tool behaves differently; debug lands root cause; user corrects) are trigger+action pairs placed in the protocol at their moment. They are the only detection that runs on time: the moment itself is self-hidden (editing code does not prompt a note search without a resident cue), notes never load, and the /curate staleness sweep (backlog `curate-layer3-staleness`) is a backstop, not yet built. Each occasion is a clause on a line the protocol already carries — not a new resident trigger; re-evaluate if they grow.

## Parked (traces)

- **Skill definition property vs process (M):** splitting the creation guards out of the definition. Rejected split: the guards already sit in a separate sentence and answer a different question (when to create, not what it is); no mechanical gain.
- **Two-actor tie-break mechanics:** interim note in `knowledge/<A>/` with source into B, migrated when a B-session edits B's code. Kept in the ADR as one sentence ("prefer the home this session can write to now"); full mechanics recorded here only.
- **INDEX pressure policy:** merging notes to save INDEX lines is a /curate operating decision (backlog `curate-funnel-too-wide`), not a membership criterion. The cost is stated in the ADR Context.

## Rejected ideas (beyond the ADR's list, with the reason they surfaced)

- **"Models already know this" filter:** a prediction about training; varies by model and year (user: "mỗi agent/model thì train khác nhau").
- **Usefulness as a knowledge gate:** judge-dependent (see Heuristics).
- **Earned-by-a-failure:** the rejected training filter inverted into a provenance gate (see Knowledge above).
- **Task-tag / routing-table loading:** a second mechanism doing what skill descriptions already do; both are resident description lines.
- **Rule lifecycle (weak rules mature into skills):** nothing detects completeness; legitimises weak rules now for a promotion that may never come.
- **Drift metadata on notes:** a resident field on every note for a check that fires rarely.
- **Drift occasions as a skill:** a skill still costs a resident description line to match at those moments, plus a body.

## Critic reviews (all 2026-10-30)

1. **Opus on design doc (1):** knowledge purpose framed negatively; sensor wording still present. Fixed in the doc.
2. **Opus on design doc (2):** clause 5 was the negated training filter (provenance, not property); purpose rewritten positive; rule clause 1 made checkable. Fixed in the doc and carried into the ADR.
3. **M (sonnet) on ADR:** skill cost model wrong (description line resident — accepted into Context); rule clause 4 untestable (accepted, #3); knowledge clauses 1+2 identical (accepted, #4); docless contradiction (accepted: dated commit-pinned claim); drift occasions as hidden fourth tier (accepted as option (a) with the Consequences bound); preferences routing hole (accepted: resident vs knowledge split); skill property/process mix (parked).
4. **L (opus) on ADR:** overflow rules are path stubs + `check` warns, not silently dropped (factual fix, applied); `source:` as witness (accepted, #2); protocol file names corrected (`protocol/protocol.md`, not `protocol/rules.md`; downstream file list added); Hoare triple defined inline.

## Result

Same PR: ADR 0037 (accepted), 0032 Status amendment, `protocol/protocol.md` (Bank section, drift-occasion lines), `protocol/knowledge.md`, glossary entries (Rule, Lesson, Knowledge note), `protocol/log.md` routing wording check, downstream carriers listed in the ADR Consequences.
