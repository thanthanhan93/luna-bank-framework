# Behavior guide rules

Read before adding or editing a page under `docs/guide/` or `mkdocs.yml`.

## Purpose

The guide lets the owner grasp how the system behaves without reading code or specs.
Goal: understand fast, never add complexity. A page that needs explaining is a bad page.

## Where

- One page per topic: `docs/guide/<topic>.md`. One nav line per topic in `mkdocs.yml`; each topic is a tab in the header bar.
- Build: `mkdocs build --strict`. Preview: `mkdocs serve`. Install `mkdocs-material` in any venv; the "no npm deps" rule covers the bank, not docs tooling.
- Spec and map docs own definitions. A page points to them in Sources and never restates them.

## Page types

- **Process** (curate, hooks, backlog): the thread is an object that moves through stages. Use the shape below.
- **Structure** (memory bank): the page is a rule book. Replace steps 2-4 with: a structure diagram, one table per part (what it holds, path and name, required fields, who writes, who reads, entry test, how to check), and a "which part does this belong to" decision. Keep summary, measures and sources.
- **By role** (orchestration): a table of roles (who does what, what it reads, where it stops) instead of stages.

## Page shape (process), in order

1. Summary, 3 lines: what it does, when it runs, what the owner does.
2. One diagram of the thread: the object that moves through the system (the log for curate; pick one thread per topic).
3. One section per stage of the thread, each with a compact table: when it runs | who | what blocks | what it leaves | which audit measure | how to check.
4. When it does not run: tables grouped by how the owner clears each reason.
5. What changes: run workspace (temporary) and bank data (kept) in two separate tables, never mixed.
6. Measures: audit ids with one plain line each, plus exact check commands and what correct output looks like.
7. Sources: every file and `path:line` used, last.

## Rules

- No story prose, no history: no commit or PR numbers.
- Every claim comes from a file opened in that edit; otherwise write "chưa kiểm chứng". `path:line` appears only in Sources.
- Body in Vietnamese; English technical terms, identifiers, paths and commands verbatim. Explain each term at first use.
- Body prose and tables describe behavior in plain words: no function names, no `.mjs` file names. Paths and identifiers go in Sources, except commands the owner runs and config keys.
- A diagram shows its own stage only and never repeats a list next to it. Keep stage numbers identical in diagram and headings.
- Never hard-code live bank counts or scores: show the command and the shape of its output.
- Sources lists every file a claim relied on.
- A diagram has at most about 7 nodes and reads in one screen. Skip it when a table says the same.
- Mermaid labels in Vietnamese with diacritics. Prefer `flowchart` over `stateDiagram` (state diagrams place labels badly).
- Lay a diagram out top-down (`TD`) when more than 5 nodes would sit in a row: a wide diagram is scaled down until its text is unreadable. Use plain boxes, not diamonds, for non-decision nodes.
- Layout: topic tabs in the header, table of contents on the right, no left sidebar, one wide column shared by text, tables and diagrams.

## Check before merge

- `mkdocs build --strict` passes.
- Every mermaid block renders in a headless browser: no syntax error, no overlapping labels, text readable at natural size.
- Someone other than the writer spot-checks claims against current code.
- The owner read the page.

## Growing this policy

Add a rule when the owner gives feedback on a page; cite the owner's quote in the commit message.
Fold a rule into the page shape when two pages need it. Keep this file short.
