---
name: visual-doc
description: Explainer page - one self-contained HTML page (SVG diagrams, a real example, glossary) for a system or an idea, saved under the repo's docs/.
argument-hint: "<topic or path> [doc|idea]"
disable-model-invocation: true
---

Write one static HTML page into the current repo's `docs/overview/` (doc) or `docs/reports/` (idea).
The page is self-contained and read-only: inline CSS and inline SVG only, no JS, no CDN, no forms.

## 1. Mode
- `doc` (default): the system as it works now, for writing docs or helping someone understand it.
  The problem it solves is in; design history and rejected options are out (link the ADR or proposal).
- `idea`: a proposal or change, for presenting it: before vs after, cost, open questions.

## 2. Sources
- Topic within ≤3 known files: read them.
  Wider or unknown: one subagent (cheap model) returns facts with `file` + symbol or heading, ≤20 bullets.
- Every claim on the page comes from a source; an unverified claim stays out or is marked "not verified".
  Fields, commands and numbers are copied from a source, never invented.
- Language: the language of the repo's existing docs; none: the user's language.

Done when every fact you plan to show has a `file` + symbol or heading.

## 3. Sections
Order follows a newcomer's questions.
Required sections always appear; optional ones only when the topic has them.
Each section is an `<h2>` with a plain title for this topic ("How a session starts", not "Flow or lifecycle").

`doc`:
1. **What it is**: `.box`, 2-3 sentences, plain words: what it is and the problem it solves. (required)
2. **Overview**: one diagram of the parts and how they connect. (required)
3. **One real example**: a concrete file, command, request or record, before any abstract rules; ≤20 lines. (required)
   Copy it verbatim from a test fixture, spec sample or doc, or run the code on a fixture in a temp dir and paste that output.
   Allowed edits only: a placeholder for a temp or home path, and `← label` comments after lines; the text says so.
   Keep it free of the user's live data (paths, names, internal ids, model or account ids).
4. Flow or lifecycle: step diagram; states → state diagram.
5. Who does what, when: table (actor | writes/does | when | read by).
6. How to use: commands or API in `<pre>`.
7. Limits: what it does not do, and the upgrade path if known (`.cards`). For contributors: each weak point names a lever (or "open") and the test that covers it.
8. Where to start in the code: 3-6 entry points as `file` + symbol (`bin/app.mjs main()`) + one line each (only when the topic has code).
9. **Glossary**: every term a newcomer would not know, one line each. (required)

`idea`:
1. **Problem**, in the user's own words (quote them). (required)
2. **Today**: diagram, problems marked with `pill-bad`. (required)
3. **Proposed**: diagram in the same layout as Today, so the reader sees what changed. (required)
4. **Example before/after**: two `.cards` with the concrete artifact. (required)
5. Cost and trade-offs: table; mark risk with `.sev high|med|low`.
6. What changes: files, docs, users affected.
7. **Open questions**: numbered plain list. (required)
8. Glossary, if any term is new.

Layers (only when the user asks for several audiences): a `<nav class="pick">` of anchor links at the top, then one `<div class="layer" id="layer-N">` band per audience, shallow to deep (anyone → user → contributor).
The first layer is plain: its example is the output only, each block given a plain label; exact commands, flags, paths and internal ids go in a deeper layer.
The glossary stays last, shared.
Call the bands "Level N" if the topic already uses "layer".
End each layer with one muted line: "Enough for X. Next layer: Y."


## 4. Diagrams (hand-written inline SVG)
- One idea per diagram, 3-7 nodes. More parts: a series where each diagram redraws the last and adds one part.
- Grid, `viewBox="0 0 800 H"`: columns at x = 20, 290, 560, node width 220; rows from y = 45, node height 50, row gap 20. A column heading above each column (`class="b"`, y = 24).
- Labels: main ≤24 chars, subtitle (`class="s"`) and column heading ≤30 chars, max 2 lines per node. SVG text does not wrap: shorten the text and keep the font size.
- An arrow means data flow or order you can cite; parallel steps get separate arrows, not a chain. Number steps only when the code or spec fixes the order (cite where).
- Edges run only through the empty 50 px gaps between columns or 20 px gaps between rows, clear of nodes and labels. Non-adjacent columns: route around (down into a row gap, across, up). Edges carry no labels: the meaning goes in the target node's subtitle.
- Classes: `node` (actor/step), `store` (data, folder, DB), `ctx` (output a reader gets), `dash` (optional/derived), `lane` (swimlane band), `pill-bad`/`pill-good` + `t-bad`/`t-good` (problem/fix markers).
- Each node is `<g id="..."><title>full sentence</title>...</g>`; each `<svg>` has `role="img"` and a `<title>`. A `<figcaption>` says what to notice.
- Markup: copy the CSS and the arrow/node snippet in [Style](#style-copy-into-style).

## 5. Writing
- Short sentences. Define each term at first use: "claim (a lock file that says who took the item)".
- Tables for any mapping with ≥3 rows. Each internal id (F1, G3) comes with what it is.
- Header: `<h1>`, then `<p class="muted">Updated YYYY-MM-DD · Sources: files or sections, … · The markdown spec wins if they differ.</p>` (drop the last clause when there is no spec).

## 6. Where to save
- `<slug>`: 1-3 kebab-case words naming the topic (`session-start`).
- `doc`: `docs/overview/<slug>.html`, slug = area or topic (`memory`, `session-start`), never `overview`. Keep it out of `docs/spec/`: spec stays markdown so searches there hit the source, not derived pages.
- `idea`: `docs/reports/<YYYY-MM-DD>-<slug>.html`.
- Create missing dirs. An existing page: read it, then rewrite it whole.
- Link the page from the nearest index (that folder's README or `docs/README.md`), one entry in that file's existing format (list item or table row).


## 7. Check before done
- Labels: `perl -CSD -ne 'while(/<text[^>]*>(.*?)<\/text>/g){($t=$1)=~s/<[^>]*>//g; print "$t\n" if length($t)>30}' FILE` prints nothing.
- Sources: every `file:line` (and each end of a `file:a-b` range) on the page matches `grep -n` today; else cite `file` + symbol. The example matches its source line for line.
- Read the page as a newcomer: every term defined, every section answers one question, every fact sourced.
- Reply: the path, the sections used, what was left out and why (≤3 lines).

Done when all checks pass and the reply is sent.

## Style (copy into `<style>`)
```css
:root{--ink:#222;--muted:#666;--line:#888;--soft:#f5f7fa;--good:#2e7d32;--bad:#c62828;--acc:#1565c0;--warn:#b26a00}
*,*::before,*::after{box-sizing:border-box} html{background:#fff}
body{font:15px/1.5 system-ui,sans-serif;max-width:1000px;margin:2rem auto;padding:0 1rem;color:var(--ink)}
h1{margin-bottom:.2rem} h2{margin-top:2.2rem;border-bottom:1px solid #ddd}
table{border-collapse:collapse;width:100%;margin:.5rem 0} th,td{border:1px solid #ccc;padding:.35rem .5rem;vertical-align:top;text-align:left;overflow-wrap:anywhere} thead th{background:#f0f0f0}
.box{background:var(--soft);border-left:4px solid var(--acc);padding:.6rem 1rem}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:1rem} .cards>*{min-width:0}
.card{border:1px solid #ccc;border-radius:6px;padding:.75rem 1rem} .card h3{margin-top:0}
.muted,small{color:var(--muted)} code{background:#f3f3f3;padding:0 .2rem} :not(pre)>code{white-space:nowrap}
pre{background:#f6f8fa;border:1px solid #ddd;padding:.6rem .8rem;overflow-x:auto;font-size:13px}
figure{margin:1rem 0} figcaption{color:var(--muted);font-size:13px}
.sev{font-size:12px;padding:0 .4rem;border-radius:3px;white-space:nowrap}
.high{background:#fdecea;color:var(--bad)} .med{background:#fff8e1;color:var(--warn)} .low{background:#eee;color:#555}
svg{width:100%;height:auto;display:block;color:var(--ink)} svg text{font:13px system-ui,sans-serif;fill:currentColor}
svg .b{font-weight:600} svg .s{font-size:11.5px;fill:var(--muted)}
svg .node{fill:#fff;stroke:var(--line);stroke-width:1.3} svg .store{fill:var(--soft);stroke:var(--acc);stroke-width:1.3}
svg .ctx{fill:#eef6ee;stroke:var(--good);stroke-width:1.3} svg .dash{stroke-dasharray:5 4}
svg .edge{stroke:var(--line);stroke-width:1.4;fill:none} svg .lane{fill:#fafafa;stroke:#e2e2e2}
svg .pill-bad{fill:#fdecea;stroke:var(--bad)} svg .pill-good{fill:#e8f5e9;stroke:var(--good)}
svg .t-bad{fill:var(--bad)} svg .t-good{fill:var(--good)}
nav.pick{border:1px solid #ccc;border-radius:6px;padding:.6rem 1rem;margin:1rem 0;background:#fafafa}
.layer{margin-top:2.8rem;padding:.4rem .8rem;background:var(--acc);color:#fff;border-radius:4px;font-weight:600} .layer small{color:#dbe8f7;font-weight:400;margin-left:.5rem} .layer+h2{margin-top:1rem}
```
Arrow marker and one node (marker ids are page-global: suffix them per diagram, `ar1`, `ar2`):
```html
<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#888"/></marker></defs>
<g id="n-agent"><title>Agent adds and claims items</title><rect class="node" x="20" y="45" width="220" height="50" rx="6"/><text x="130" y="67" text-anchor="middle">agent</text><text x="130" y="85" text-anchor="middle" class="s">add · claim · done</text></g>
<path class="edge" d="M240,70 L290,70" marker-end="url(#ar)"/>
```
