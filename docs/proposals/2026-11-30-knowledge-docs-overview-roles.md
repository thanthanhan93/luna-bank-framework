# Knowledge, docs and overview: one role each

Owner settled on 2026-11-30 (session with the owner, cds-morpheus case).
Implementation: backlog item `knowledge-redesign`.
Evidence: bank work doc `work/luna-bank-framework/docs/2026-11-30-knowledge-purpose-audit/2026-11-30-knowledge-purpose-audit.md`.

## Goal

Knowledge fills context gaps: an agent finds, at the moment it needs it, a fact it could not get cheaply any other way.
Facts about our own projects live in their docs; agents find both through `bank search`.

## Problem

- Most knowledge only got written when the owner forced it: curate works from a few `Facts:` lines and cannot rebuild a full note after the session ends.
- Many notes copy what docs already hold (ADRs, tool docs, `--help`, skills): the knowledge test only rejected facts found in the current repo.
- Docs in the bank were not searchable: `bank search` indexed `knowledge/` only, so moving a fact to docs hid it.
- Agents rarely read the project overview: the protocol only sends them there when a project or entity is named, and nothing keeps it current.

## Owner answers (2026-11-30)

- `bank search` indexes bank `docs/` too; repo `docs/` is not indexed (agents grep the checkout they work in).
- The overview is the project's map, edited only when the map changes; it never lists the project's notes (`bank search` finds them).
- Overview gets its own protocol section; agents read its Docs and Entry points when starting a task in the project.
- New knowledge test (below) replaces the old one.
- Writing a note mid-session: the agent suggests it lightly (one line: content and target path); the user decides; the agent never blocks work on it.
- Curate writer creates no notes; it updates existing notes from logs: merges new facts, fixes contradicted ones, invalidates stale lines.
- The INDEX stays off: `bank search` replaces it.
- cds-morpheus docs left untracked in its checkout move to bank `docs/cds-morpheus/` (the repo takes no docs PRs).

## Decision

### Where a fact lives

| Place | Holds | Agents find it by |
|---|---|---|
| Docs: repo `docs/`, or bank `docs/<p>/` for a repo that takes no docs PRs | everything about a project we build: design, spec, ADR, analysis, decision | `bank search` (bank docs), grep (repo docs), overview `## Docs` |
| Knowledge note | a learned fact about something we do not build | `bank search` |
| Overview note | the project map: purpose, aliases, paths, docs locations, entry points, related projects | protocol read at task start |

### Knowledge test

A fact joins a knowledge note iff all hold:
1. **Subject we do not build:** another team's system or table, a tool, or a data source.
2. **Learned, not read:** it came from a probe, a measurement, an incident or the user, and no cheap source holds it (the tool's docs or `--help`, repo docs, an ADR, a wiki, a skill, a rule; cheap = one search or one help command). A cheap source exists: add a pointer to it in the overview instead.
3. **Stable:** still true next month; snapshots stay in logs.
4. **Re-checkable:** each fact carries a `source:`.
5. **One subject per note.**

Rejected as knowledge, with their home: our own code, design or decisions (docs); procedures (skill); behaviour (rule).
A user preference is rejected too (owner, 2026-11-30): nothing triggers a search for one, so it goes where it takes effect: always → rule, at a known moment → skill, about one project → its overview or docs.

## Options considered

| Option | What it does | Gain | Cost/risk |
|---|---|---|---|
| Write at curate time (before) | Curate turns log `Facts:` into notes | No session cost | Context lost; notes thin or skipped |
| Write in session, suggest lightly (chosen) | Agent suggests the note when the fact is found | Full context at write time | One extra line per finding |
| Write in session, approval gate | Agent waits for approval per note | Owner controls every note | Interrupts work |
| Overview loaded at session start | Hook injects Docs and Entry points | Map always in context | Context cost every session |
| Overview protocol section (chosen) | Protocol Read line at task start | No code; one owner section | Agent may still skip it |

## Rejected

- Overview listing every note: duplicates `bank search` and goes stale.
- Indexing repo `docs/`: the agent already greps the checkout it works in.
- Turning the INDEX back on: `bank search` covers it.

ADR: not needed: the change is reversible (prompt text and an extra indexed folder).
