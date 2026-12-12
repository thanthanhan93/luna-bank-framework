# Dashboard standards
Scope: owner-facing dashboards and charts in `bank ui` (Live and Audit lenses under `bin/feature/ui/`) and their mocks. Reviewers and implementers check dashboard changes and mocks against this file.
Chart method (form, colour validation, mark specs, interaction): the `dataviz` skill (`~/.agents/skills/dataviz/SKILL.md`); this file adds the project rules on top and never restates it.

## Structure
1. Two lenses, one product: Live shows current state and what needs the owner; Audit summarises ended periods. Both share one rail, one topic order, one chart engine and one token set; switching lens keeps the current topic.
2. Topics, in rail order: Overview, Tasks, Workers, Cost, Rules, Reliability, Bank, Curate. A new panel joins the topic whose question it answers; a new topic is an owner decision.
3. Windows: Live offers Today, 7 days, 2 weeks, 1 month (per-item panels Today and 7 days only); Audit offers Daily, Weekly, Monthly over ended periods. A running period is drawn hollow and dashed and never graded.
4. Inverted pyramid on every screen: a KPI strip first, then trend and breakdown charts, then a granular table only when it helps a decision, collapsed by default.
5. KPI tile: the current number, a change badge against the previous period (arrow, percent, and a good/bad mark from the measure's direction), never colour alone. A measure with no previous period shows the number and no badge.
6. Every panel passes the owner test before it ships: one line "Helps you: …" naming the decision or check it serves; a panel without one is dropped.

## Text
7. Explanations live in an (i) popover per panel, first line "Helps you: …"; panels carry no "How to read", "Counts" or "Lacks" footers.
8. Sentence case; numbers in tabular figures; ids and commands in monospace.

## Charts
9. Form by data job: counts per period are columns; rates, medians and shares are lines; composition is stacked columns; distributions are p50–p95 bands; a single headline is a KPI tile, not a chart.
10. Every line point has a visible dot and a hover tooltip with its value; only the last point carries a direct label; the current-period number is not drawn inside a graph (the KPI strip holds it).
11. Overlaid series that compete for the same pixels (two lines on one axis that cross often, a mark drawn over a time axis) are split: stacked columns, small multiples or a separate aligned column.
12. Every chart has a Table view; a panel whose list can exceed its height scrolls inside the panel with a sticky header.
13. Threshold or target lines appear only where the owner has set a bar for that measure (`project-standard` Measure, baseline, bar).

## Colour
14. Colour identifies an entity and is fixed everywhere it appears: CLI (claude, opencode, agy), role (lead, dispatcher, implementer, reviewer, curate, researcher; every other role name is `other`; the owner session `user` is in no Audit role chart but stays its own `user` role (colour `--c10`) on Live views, where a session with no role mapping is the owner session (Live › Cost and graphify use); the list is `ROLES` in `bin/feature/ui/core/charts.mjs`; the invariants grid keeps `brainstormer` because it owns invariants B1-B7), curate role (extractor, drafter, writer), bank layer (knowledge, rule, skill), model, error kind, guard effect (block, inject), PR kind (prompt, guard), test kind (real process, fake folder, unit, file removed). A chart that can be split by one of these is split.
15. Every categorical set ships only after `validate_palette.js` passes in dark and light against the real surfaces; a WARN requires visible labels or the Table view.
16. Non-entity comparisons (project vs global, manual vs automatic, kept vs declined, funnel steps, wait buckets) use clearly distinct steps: adjacent pairs pass the validator; tints of one hue that fail it are not used.
17. Status colours (good, warning, serious, critical) mark state only, always with an icon and a word.

## Data
18. Every panel names its grain: Event, Item, State, Rollup by window (Live, computed on read) or Rollup by period (Audit, stored in `~/bank/audit/history.jsonl`).
19. A panel whose data is not collected yet is drawn dashed with a "needs Gx" or "needs collector" tag tied to an owned backlog item; it is never hidden and never filled with invented numbers in the product.
20. Audit grades only period measures: an all-history or last-N-runs measure shows its number without a grade until it moves to a period window.
21. Measures read data the system writes; no LLM-judge measure (owner 2026-12-07).

## Mocks
22. A mock is one self-contained HTML file in the item's work docs folder, no network resources, sample values consistent across screens, and a Design notes panel listing changes and drops with reasons.
23. Before a mock or dashboard change is reported done: zero console errors and zero HTML/SVG text overlaps or overflows on every screen × lens × theme, checked per the `ui-verification` skill, and the author has looked at its final screenshots.
24. A mock reports which values are real (with source) and which are invented.

A rule with no named test is a review item.
