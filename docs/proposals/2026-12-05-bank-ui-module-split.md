# Bank UI module split

Date: 2026-12-05
Owner: than.an
Item: LBF-84 `lbf-84-bank-ui-module-split`

## Problem

`bin/feature/serve.html` holds the whole `bank ui` page in one file: 4559 lines on 2026-12-05 (CSS lines 2-2420, HTML shell about 70 lines, one `<script>` of about 2070 lines with about 70 top-level functions).
It grew from 1880 lines on 2026-10-31 to 3462 on 2026-11-24; 54 commits touched it in November.
Every UI change edits the same file, so parallel sessions conflict, and an agent reads the whole file to change one view.
`bin/feature/serve.test.mjs:22-23` slices the text between `<script>` and `</script>` and runs it in `vm`; 34 of its 72 tests depend on that slice.

## Choice

1A: the page becomes native browser ES modules and plain CSS files under `bin/feature/ui/`, served as static files by `bin/feature/serve.mjs`.
No build step, no bundler, no framework, no npm dependency.

## Options

| Option | What it does | Gain | Cost/risk |
|---|---|---|---|
| 1A. ES modules, no build (chosen) | One `.mjs` + `.css` per view | Zero deps; tests import functions | Rewrite 34 test harnesses |
| 1B. Build concatenates to one file | Split source, script emits `serve.html` | Old tests unchanged | Build step; stale output risk |
| 1C. Framework (Preact, lit) | Rewrite as components | Better state handling | Dependency ADR; full rewrite |
| 1D. Split CSS only | Move 2400 CSS lines out | Cheap, near zero risk | JS keeps growing |

## Target layout

- **`ui/index.html`:** the shell (header, panels, drawer containers); loads `styles/*.css` and one `<script type=module src=main.mjs>`; no inline handlers.
- **`ui/core/`:** `api.mjs` (`api`, `el`, `esc`), `state.mjs` (`S`, localStorage keys and save/restore), `router.mjs` (`setActiveView`, `syncView`, `hashFile`), `markdown.mjs` (`render`, `inline`, `linkPaths`), `chips.mjs` (`chip`, `stateChips`, `flagChips`, `KANBAN_STATES`, `itemStateOf`).
- **`ui/views/`:** `files.mjs` (tree, `filterFiles`, `show`, refs), `dashboard.mjs` (`checkCard`, `contextCard`, `PARTS`), `guards.mjs`, `trash.mjs`.
- **`ui/views/kanban/`:** `board.mjs`, `card.mjs` (card and worker box), `drawer.mjs` (item parse and render), `sidebar.mjs` (quota, questions).
- **`ui/styles/`:** `base.css` holds themes and layout; a view's own CSS sits beside it as `<view>.css`.
- **Server:** `GET /` returns `ui/index.html`; `GET /ui/*` goes through the existing `serveStatic` (`serve.mjs:55`), whose `GUIDE_TYPES` maps `.css` and `.js` but not `.mjs`: add `.mjs` as `text/javascript` (browsers reject module scripts with another MIME type).
- **Tests:** pure functions are imported directly with `import()`; DOM-touching tests install a fake `document` on `globalThis` before import (to prototype in step 2).
- **Size cap:** a test fails when any file under `bin/feature/ui/` exceeds the cap.

## Sequence

One PR per step; each runs `node tools/test-run.mjs` and the `bank-ui` verify feature before the next.

1. Move the CSS into `ui/styles/`; no behaviour change.
2. Extract the pure modules (`markdown`, `chips`, item parsing) and move their tests to direct imports.
3. Move one view per PR: files, dashboard, guards, trash, then kanban last.
4. Delete `serve.html` and the `vm` slice harness; update `docs/map/bank-ui.md`, `docs/guide/ui*.md`, and the verify features.

## Settled answers

- **Size cap:** 600 lines per `.mjs` or `.css` file under `bin/feature/ui/`.
- **Freeze:** no other UI change merges until the split is done.
- **Types (2A):** UI modules are `.mjs` under the existing strict ratchet (`bin/feature` = 0) from their first PR; each move adds full JSDoc. Rejected 2B (a separate `bin/feature/ui` ratchet paid down later): it leaves untyped UI code to pay back.
- **Tracking:** one item, one PR per sequence step.

## Tooling

Measured with a probe module on 2026-12-05: plain tsc, check-added-comments, the test runner and test-select already cover `bin/feature/ui/*.mjs`.

- **ESLint:** add a block for `bin/feature/ui/**` with browser globals (`document`, `window`, `localStorage`, `location`, `history`) and without Node globals; today `document` fails `no-undef`.
- **Module catalog:** each UI module carries a first-line role comment with `Used by:` and an entry in `docs/overview/specs/09-module-catalog.json`; `tools/module-catalog.test.mjs` fails otherwise.
- **Size cap test:** fails when a `.mjs` or `.css` file under `bin/feature/ui/` exceeds 600 lines.
- **Import resolve test:** starts the server, follows every import from `index.html`, and expects 200 with the right MIME type for each path.
- **No new dependency:** no stylelint, no jsdom; browser behaviour stays with the `bank-ui` verify feature.

ADR: not needed: not hard to reverse (a build step can wrap the same modules later) and not surprising: the no-dependency constraint behind 1A is already settled in `docs/adr/0032-memory-bank.md` and `docs/adr/0036-ollama-embeddings.md`, and the size cap, strict types and browser lint are enforced by tests and CI.

Status: done 2026-12-05 (LBF-84), see docs/map/bank-ui.md for the layout as built.
