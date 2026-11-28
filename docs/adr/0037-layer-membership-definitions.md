# 0037: Layer membership defined by intrinsic properties, priced by load cost

- **Status:** accepted 2026-10-30 (M+L critic review 2026-10-30, user accepted after two fix passes); amends [0032](0032-memory-bank.md) (RULES and KNOWLEDGE definitions, "a lesson's `source` must be external evidence"); amended by [docs/proposals/2026-10-30-skills-layer.md](../proposals/2026-10-30-skills-layer.md)
- **Date:** 2026-10-30
- **Source:** design discussions with the user 2026-10-29/30 ("bạn cố phủ định nó vào definition làm def ko còn tính bao quát"; "mỗi agent/model thì train khác nhau"); Hoare-triple audit of all 36 rules (4 failures, all trigger-side); four critic reviews 2026-10-30 (two opus on the design doc, M+L on this ADR; fixes folded in); full reasoning in [the proposal](../proposals/2026-10-30-rule-skill-knowledge-definitions.md), same PR

## Context

The bank's three layers have three load mechanisms and therefore three costs. Rules load at every session start: every rule taxes every session (`check` warns above 10000 body chars per scope). Skills cost a description line at every session start; the body loads only at match. Knowledge notes never load into context: at rest each costs one line of a finite INDEX budget, found later by search.

> Update (2026-11-28): `bank check` now warns above `context.rules_warn_chars` (default 20,000 chars, `config/defaults.json:20`).

Membership must be priced against that cost, and stated as an intrinsic, checkable property of the candidate — not as its origin story, not as a prediction of its usefulness, and never as the negation of a rejected idea: each of those imports a judgement the layer cannot afford.

The definitions this replaces priced wrongly. "An evidence-backed lesson" checked where a lesson came from, never whether it belonged in always-loaded context; the old knowledge test already had "still true next month" and "not found with one search" but lacked state-independence, so snapshots and counts ("As of 2026-10-18, 176 atomic notes") passed as knowledge. A 2026-10-29 audit of all 36 rules against the Hoare triple {P} C {Q} — P = when it applies, C = what to do, Q = how you know it worked — found every failure on the trigger side and none on evidence: the blind spot is applicability, not provenance.

All three layers patch agent blind spots: rules patch situations the agent would not recognise, knowledge patches facts the agent cannot recover cheaply, skills patch procedures it has not rehearsed.

## Decision

**Rule — a lesson becomes a rule iff all four hold:**

1. **Self-hidden recurring trigger (P).** It names an observable situation that recurs, and nothing in that situation prompts a lookup.
2. **Determinate behaviour (C).** It changes what the agent does, not what the agent believes.
3. **Verifiable outcome, witnessed (Q + source).** After following it, one can judge true/false whether it worked. `source:` is a witness to clause 1 — a recorded miss: the trigger occurred and the agent did not act (user correction, bug, waste). A user order stands in for the miss: the owner accepts the cost without one.
4. **Not demotable, testably.** The trigger cannot be stated as a skill description line that fires at the right moment — or the needed behaviour is the trigger itself, resident to fire at all. (Known-moment → skill; findable-when-needed → knowledge.)

Scope is part of the cost, decided after the four conditions: route by the trigger's recurrence domain (one project's context → that project; any project → global); unsure → project, since a narrow error is recoverable and a broad one wastes silently.

**Skill — content plus a trigger description, matched and loaded exactly when needed.** It is the only load-on-demand mechanism. Moment-of-use lessons default to editing an existing skill; a new skill needs a recurring moment, no existing owner, enough content for a meaningful trigger description, and user approval. A session may also create a new skill on an explicit user order; learned skills live in the bank's `skills/` layer (see the amending proposal).

**Knowledge — a fact becomes a note iff all four hold:**

1. **External and stable.** Truth changes only by events outside our own activity — the external world or the user — and slowly enough to outlive the tasks that need it; no claim whose truth is a function of our current date, branch, data volume or code. Version pinning declares the boundary; snapshots are log material.
2. **Re-checkable.** The note carries a `source:` any session can re-check — against the world or with the user — when an occasion arises.
3. **Atomic declarative fact.** One fact per note; it states what is true (a procedure is a skill; resident behaviour is a rule).
4. **Not cheaply recoverable.** Not found in the current repo with one search or one targeted blame; pointers — a line saying where to open something, not what is true — are exempt.

**Where facts about how a system behaves live.** Home = colocated with the actor that can make the fact false: repo docs for repos we document, code comments for line-level quirks, `knowledge/<B>/` or global for other people's systems, knowledge notes for user preferences. A user-declared docless repo gets a commit-pinned bank note: pinning turns the claim into a dated one ("at commit X, module Y does Z"), which is what clause 1 requires of any code-dependent fact. Two-actor facts: prefer the home this session can write to now. A preference that must change every action unprompted (e.g. reply language) is resident — CLAUDE.md or a rule; the rest are knowledge notes.

**Drift handling.** Occasions that catch drift (a task edits the owning code; a tool upgrade is read; a tool behaves differently; a debug lands a root cause; the user corrects) are trigger+action pairs placed in the protocol at the moment they happen. Backstop: a /curate staleness sweep.

## Consequences

- `prompts/protocol/protocol.md` (Bank section: Rules and Knowledge bullets), `prompts/protocol/knowledge.md` and the glossary entries (Rule, Lesson, Knowledge note) are rewritten to these definitions; drift occasions become trigger+action lines in the protocol's Read/Change sections — each a clause on a line the protocol already carries, not a new resident trigger; re-evaluate if they grow. Downstream carriers of the old bar: `docs/spec/memory/README.md`, `curator.md`, the curate agent prompts (`prompts/commands/curate/agents/curate-{extractor,drafter,writer}.md`), `prompts/commands/curate/references/terms.md`, `bin/feature/context.test.mjs`; `rules/declined.jsonl` entries stay as history (declined under the old bar, re-proposable).
- Log sections are unchanged (capture stays dumb); routing is /curate's job at read time.
- Provenance stays in the rule bar (a rule costs every session, so real harm or a user order is required) and is dropped from knowledge (a note costs one INDEX line): four cheap checks on the note itself, no usefulness or origin gate.
- Higher rule bar → fewer rules; more lessons stay in logs or land in skills.
- Migration: existing rules re-judged per cluster-merge (N = 3 rules sharing a trigger-moment merge into their owning skill: 3 rule bodies become 1 description line); own-code behaviour notes migrate to repo docs or invalidate; state snapshots stay logs (backlog items `merge-or-invalidate-project-notes-to-shrink-index`, `curate-layer3-staleness`).
- /curate routing gains the skill destination (backlog `curate-funnel-too-wide`).

## Rejected options

- **"Models already know this" filter for knowledge:** a prediction about training, varies by model and year. Dropped entirely — not inverted into a failure-event clause, which asked where a fact came from instead of what it is, excluded valid notes, and fought the re-checkable `source:` for the same field.
- **Task-tag / routing-table loading system:** a second mechanism doing what skill descriptions already do — duplication, not saving (both are resident description lines).
- **Rule lifecycle (weak rules mature into skills):** nothing detects completeness; it legitimises weak rules now for a promotion that may never come.
- **Usefulness as a knowledge gate:** judge-dependent; usefulness emerges from search demand, and a note at rest costs one line.
- **Evidence-only rule bar (status quo):** the audit showed provenance does not imply applicability.
- **Drift metadata on notes (a staleness field):** a resident field on every note for a check that fires rarely; the occasions live in the protocol at their moment instead.
- **Drift occasions as a skill:** a skill still costs a resident description line to match at those moments, plus a body — same or higher cost than a protocol clause.
