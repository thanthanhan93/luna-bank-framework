# Group B: omega, compartment, deja, memory-lancedb-pro (instruction-design lessons)

Paths relative to community-memory-skills/.

## omega (omega/skills/omega-memory/SKILL.md)
- **Write triggers:** after debugging store root cause as `lesson_learned` (l.125), on "remember" store `user_preference` (l.126), decisions with reasoning (l.109).
- Store is one MCP tool `omega_store(content, event_type, ...)` into a single SQLite file (l.34, l.140).
- Format is a free-text sentence plus a mandatory event_type (l.135).
- **Read triggers:** `omega_welcome` at session start (l.79, l.134), query before a task (l.123), query by `context_file` before modifying a file (l.124).
- No non-question trigger beyond file edit; the file-path query is the only event-keyed read.
- **TTL by type:** decision and lesson 90d, error_pattern 30d, task_completion 14d, checkpoint 7d, preference permanent (l.38-45).
- The type choice decides lifetime, so the agent's only lifetime decision is classification.
- **Supersede:** none by the agent; similar memories merge automatically (l.145), `omega_reflect` finds contradictions (l.87).
- **Code-enforced:** TTL expiry, Jaccard dedup with per-type thresholds, merge, relevance threshold (l.144-146, l.101).
- **Text-only:** calling welcome, querying first, what not to store (l.114-119, l.53).
- **Effective:** a type-to-TTL table makes classification a lookup; concrete example calls (l.47-51, l.68-73); an anti-pattern table in do/instead form (l.130-136).
- **Weak:** ~45% of the file is marketing and architecture (l.91-103, l.138-147) that costs tokens without changing behaviour.
- "Don't store" is repeated twice (l.53, l.114-119).
- Nothing forces the welcome call; "speculative single-file conclusions" has no check (l.119).

## compartment (compartment/skills/compartmentalize/SKILL.md)
- **Write triggers:** run before compaction or summarizing, or on demand (l.3, l.10).
- Sweep the whole conversation including already-summarized parts (l.12).
- Per item: `memory_search` first, then `memory_store` (l.22-23).
- Always store people, credentials and their location, URLs (l.25-27); also the session as four one-claim memories: asked, became, changed, open (l.33-38).
- **Format:** one claim, max 200 chars, no pronouns or "as discussed above", set namespace, tags, importance (l.44-52).
- Several facts go through `memory_store_many` (l.48-49).
- **Read triggers:** none in this skill; it is write-only.
- **Supersede:** `kind='opinion'` updates instead of accumulating; a near-match comes back and the agent resends with `supersedes=[old id]` (l.50-52).
- Update-in-place when an existing memory covers the item (l.23-24).
- **Dates:** vault stamps dates itself; pass `discovered=YYYY-MM-DD` for older facts, never type dates in text (l.53-55).
- **Code-enforced:** the 200-char limit, refusing lists, headings and paragraphs (l.45-46); date stamping; opinion near-match rejection (l.51).
- **Text-only:** the sweep itself, "do not stop early", the exclusion list (l.17-20, l.57).
- **Effective:** a hook at the compaction moment, which is the point of information loss (l.10).
- A rule the tool backs ("the vault enforces this") lets the text stay short.
- Explicit STORE and Skip lists with a reason ("expensive or impossible to work out again", l.31).
- A closing report (count stored and updated, l.57-58) makes the sweep auditable.
- **Weak:** it stores passwords and API keys (l.16, l.25), a security risk, though the vault is encrypted.
- "Do not stop early" is a vague stop condition.
- No retrieval guidance, so write quality is untested by the skill.

## deja (deja/skills/deja-search/SKILL.md)
- **Write triggers:** `deja remember` only after a decision is settled, one self-contained fact (l.41).
- Main store is passive: past transcripts are indexed, not written by the agent (l.19).
- **Read triggers:** the description lists events: before first edit, before calling done or merge, before recommending a tool, before re-debugging, "didn't we fix this" (l.3).
- Before first edit and again before done: `deja recall "<key nouns>"` (l.21).
- **Non-question triggers:** user says "I already have X" (l.25), and agent is about to claim something does not exist on this machine (l.26).
- Both are named "easy to miss because they are not questions" (l.23).
- Per-situation commands: blame before editing a file (l.38), fix for an error (l.39), how for commands (l.40).
- **Supersede:** hits carry `superseded` with a date from the user's later judgement; do not repeat rejected approaches, confirm stale ones (l.53).
- No TTL; history is the corpus.
- **Repeated corrections:** `deja rules candidates` lists correction turns, read-only (l.70).
- The agent clusters them: standing rules seen in at least 2 sessions, max 15, with `#n` cites and session count (l.71).
- Show the list and stop; write nothing until the user picks; then append and run `deja rules sync` (l.72).
- **Code-enforced:** indexing, ranking, `tier` and `capped` fields, trust policy `policy_withheld`, untrusted-data framing (l.30, l.48-52), rules sync.
- **Text-only:** when to recall, saying what was used, retry with other wording (l.57, l.64).
- **Effective:** triggers are events in the agent's own workflow, not user phrasing.
- It teaches how to read output (`tier: relevance` means nothing matched, l.50), which prevents a misread.
- Provenance line only when recall helped (l.57); admits limits and a weak-model failure (l.61-74).
- **Weak:** the description is very long; the first-edit recall depends on compliance.
- No agent-side forget rule.

## memory-lancedb-pro (memory-lancedb-pro/skills/lesson/SKILL.md)
- **Write trigger:** the `/lesson` command, or the user signalling a pitfall or insight (l.3).
- It is user-triggered, not autonomous.
- **Format:** two entries (l.14-21).
- Technical layer: category fact, importance at least 0.8, `Pitfall / Cause / Fix / Prevention` (l.14-17).
- Principle layer: category decision, importance at least 0.85, `Decision principle ([tag]) / Trigger / Action` (l.18-21).
- Each entry under 500 chars (l.27).
- **Verify:** `memory_recall` with anchor keywords to confirm both entries are retrievable (l.22).
- **Read triggers:** none here; the recall is a post-write check.
- **Forget, supersede, TTL:** none.
- Side effect: update any checklist or SKILL.md the lesson affects (l.28).
- If no lesson is found, ask rather than invent (l.29).
- **Code-enforced:** unclear from this file; importance and category are parameters, with no limit stated.
- **Effective:** at 29 lines it is short; fill-in templates; a verification step closes the loop.
- The principle layer has Trigger and Action fields, so the stored memory says when to read it.
- **Weak:** the "Master" persona is project-specific; no dedupe or supersede step, so repeated lessons accumulate.

## Cross-project patterns
- **Type or kind decides lifetime or update semantics** (omega l.38-45; compartment l.50-52): the agent classifies, the store applies the policy.
- **Code enforces size and shape, text stays short** (omega l.144; compartment l.45-46; deja l.48-52).
- **Search before store** (compartment l.22; omega l.123; deja l.21).
- **Atomic, self-contained entries** (compartment l.44-47; lancedb l.27; deja l.41; omega l.53, l.118).
- **Explicit negative lists** of what not to store (omega l.53, l.114-119; compartment l.17-20, l.40; deja l.41).
- **Hooks at workflow events, not questions** (compartment l.10; deja l.21-26; omega l.124).
- **Supersede over accumulate** (compartment l.50-52; deja l.53; omega l.145 automatic).
- **Close the loop with a check or report** (lancedb l.22-23; compartment l.57-58; deja l.57).
- **Human gate on rule creation** (deja l.72); lancedb's /lesson is also user-triggered (l.3).
- **Two-layer lesson, fact plus trigger-bearing rule** (lancedb l.14-21); deja rules promotes recurrence into rules (l.71).
- **Common weakness:** reads are text-only everywhere, so recall compliance is unverified.
