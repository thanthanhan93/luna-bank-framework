# How the Personal Wiki works

!!! abstract "10-second summary"
    The **Personal Wiki** (`~/bank/wiki`) is a personal knowledge base in the Karpathy LLM Wiki pattern: you drop raw sources into `raw/` and read in Obsidian, while the LLM writes and maintains every page in `pages/`.
    Although it sits inside `~/bank`, it is **not** a Memory Bank layer: bank rules for `knowledge/`, curate, and `bank search` do not apply here.
    Authoritative sources: `~/bank/wiki/CLAUDE.md`, `~/bank/wiki/wiki.base`, and `work/luna-bank-framework/docs/2026-12-02-personal-wiki/2026-12-02-personal-wiki-in-bank-plan.md` (sections 12, 13, 13b, 13d).

## Why does the Personal Wiki exist, and how does it differ from the Memory Bank?

The Personal Wiki follows Karpathy's **LLM Wiki** pattern: instead of writing and organizing notes yourself, you drop raw sources into `raw/`, and the agent reads them, creates or updates pages, adds cross-links, and keeps the index consistent.

The wiki lives at `~/bank/wiki` inside the Memory Bank git repository to share storage infrastructure, but its rules are completely separate:

- **Not a bank layer.** Rules for `knowledge/`, curate workflows, and `bank search` do not apply to `~/bank/wiki`.
- **No cross-writing to bank knowledge.** Agents never write bank knowledge notes from content in the wiki.

The wiki is designed around **three equal goals**:

1. **Agents can read it:** Consistent structure, `index.md`, bilingual `aliases`, and section-level citations let agents locate and read the exact context needed.
2. **You read it well in Obsidian:** Supports all four reading needs — skimming a page, browsing by topic, seeing relations between pages, and seeing what is new.
3. **Data stays good:** Cited claims are preserved when merging or splitting pages, and contradictions or `superseded` facts are marked rather than silently overwritten.

## What is the layout of `~/bank/wiki`?

<div class="grid cards" markdown>

-   :material-file-lock-outline:{ .lg } **`raw/` (read only)**

    ---

    Owner-supplied sources; the agent never edits, moves, or deletes files here.
    Includes `raw/assets/` (images and attachments pasted in Obsidian) and `raw/private/` (strictly isolated).

-   :material-note-text-outline:{ .lg } **`pages/` and `pages/sources/`**

    ---

    `pages/` holds LLM-written atomic notes in a flat structure with kebab-case filenames and no dates.
    `pages/sources/` stores one page per ingested source as `<descriptive-name>-<YYYY-MM-DD>.md`.

-   :material-format-list-bulleted:{ .lg } **`index.md` and `log.md`**

    ---

    `index.md` is a one-line catalog of every page grouped under `Topics`, `Entities`, `Syntheses`, and `Sources`.
    `log.md` is an append-only timeline recording every `ingest`, `query`, `lint`, and `edit` operation.

-   :material-table-cog:{ .lg } **`wiki.base` and `CLAUDE.md`**

    ---

    `wiki.base` defines three Obsidian Bases views at the vault root to filter and browse pages.
    `CLAUDE.md` specifies the page schema, ingest/query/lint workflows, and search rules.

</div>

!!! danger "Privacy boundary for `raw/private/`"
    `raw/private/` is **never** committed to git, never indexed, and never ingested.
    The agent must never read it or write anything derived from it into `pages/`, `index.md`, or `log.md`.

## What schema does each wiki page follow?

Every page in `pages/*.md` requires standard YAML frontmatter and starts its body with a `> [!summary]` callout right after the H1 heading.
`summary` is **not** a frontmatter property; it lives in the body callout.

### Page types (`type`)

| Type (`type`) | Purpose | Location and rules |
|---|---|---|
| `topic` | A subject or concept (for example, sleep, investing, a programming idea) | `pages/<slug>.md`, strictly one topic per page; split if it starts covering two. |
| `entity` | A named thing: person, book, tool, place, or organization | `pages/<slug>.md`, tagged `entity`. |
| `synthesis` | A reusable answer, comparison, or analysis filed from a query | `pages/<slug>.md`, tagged `synthesis`; claims cite the pages it combines. |
| `overview` | The map of the whole wiki: main themes and their hub pages | `pages/overview.md`. |
| `source` | Summary and extracted items for one ingested source | `pages/sources/<descriptive-name>-<YYYY-MM-DD>.md`, with `kind`, `date`, and `raw` or `url`. |

### Frontmatter, citations, and fact preservation rules

- **Standard frontmatter:** Includes `type`, bilingual `aliases` (Vietnamese and English names, keeping English technical terms verbatim so both search and Obsidian's Quick Switcher match either language), `tags`, optional `topic: "[[hub-page]]"` (keep the quotes), `created`, `updated` (`YYYY-MM-DD`), and `sources` (count of distinct contributing sources). On every update, set `updated` and increment `sources` when the update comes from a new source.
- **Citations `[[page#heading|Short name]]`:** Point to the exact heading when the source page has one (use plain `[[page|Short name]]` only when no fitting heading exists). Wikilinks omit `.md` and folder prefixes.
- **Embeds `![[page#heading]]`:** Allowed only in `pages/overview.md` and hub pages, and each embed **must** sit next to a plain wikilink or a text summary line. A probe measured on 2026-12-02 (LBF-56) confirmed that an agent reading the raw file sees only the `![[...]]` line, not the embedded text.
- **Property links (`topic: "[[x]]"`):** The 2026-12-02 probe confirmed that Obsidian counts frontmatter property links in `backlinks`, `links`, and graph data (`resolvedLinks`), so they are kept for Bases grouping.
- **Contradictions and `superseded`:** When new data contradicts an existing claim, keep both, cite both, and add a `> [!warning] Contradiction` callout rather than silently overwriting. When a newer source supersedes a claim, keep the old claim and append `(superseded YYYY-MM-DD by [[source-page]])`; if a page is replaced as a whole, add `superseded_by: "[[new-page]]"` in frontmatter.
- **Preserve facts and links:** When rewriting, merging, or splitting pages, every cited claim must survive somewhere; delete a claim only when the owner says so. Write in Vietnamese (keeping English technical terms) and end every page with `## Related` listing at least one other page.

??? info "Page templates (`pages/*.md` and `pages/sources/*.md`)"
    **Content page (`pages/*.md`):**

    ```markdown
    ---
    type: topic
    aliases: [giấc ngủ, sleep]
    tags: [health, sleep]
    topic: "[[hub-page]]"
    created: YYYY-MM-DD
    updated: YYYY-MM-DD
    sources: 2
    ---
    # Page title

    > [!summary]
    > 1-3 sentences: what the page says.

    ## Main section

    A claim. ([[source-page-name#Heading|Short name]])

    ## Related

    - [[other-page]]
    ```

    **Source page (`pages/sources/<descriptive-name>-<YYYY-MM-DD>.md`):**

    ```markdown
    ---
    type: source
    kind: article        # article | paper | book | note | journal | screenshot | other
    date: YYYY-MM-DD
    raw: raw/<file>      # or url: https://...
    ---
    # Source title

    > [!summary]
    > 3-5 line summary of the source.

    ## Extracted to

    - [[page]]: what was added or changed
    ```

## How do you browse and filter pages with `wiki.base`?

The `wiki.base` file at the vault root filters across `pages/*.md` (`file.inFolder("pages")` and `file.ext == "md"`), providing three table views:

| View | Filter and sort | Purpose |
|---|---|---|
| `by-topic` | Grouped by `topic` ascending, sorted by `file.name` | Browse pages by topic or hub. |
| `recently-updated` | Sorted by `updated` descending, limit `20` rows | See recently created or updated pages. |
| `needs-review` | Excludes `type == "source"`, matches pages with empty `aliases` (`aliases.isEmpty()`) or non-empty `superseded_by` | Spot pages missing bilingual aliases or marked as superseded. |

Because `> [!summary]` is a body callout rather than a frontmatter property, `wiki.base` cannot filter for missing summaries; lint checks those with `grep`.

To query a view from the Obsidian CLI (supports `format=csv|tsv|md|paths|json`):

```sh
obsidian vault=wiki base:query path=wiki.base view=needs-review format=json </dev/null
```

!!! warning "Do not use `base:views` from the CLI"
    The 2026-12-02 probe showed that `obsidian vault=wiki base:views path=wiki.base` fails with `Error: No active file.` because it requires an open base in the UI.
    Read `wiki.base` directly to list views, and always pass `path=` instead of `file=`.

## How do the ingest and query workflows run?

Ingest runs one source at a time when triggered by `"ingest <path>"` or `"ingest new"` (every file under `raw/` not yet named in `log.md`, excluding `raw/private/`).

```mermaid
flowchart TD
    R["Read source in raw/<br/>(images: read text first, then view images;<br/>skip raw/private/)"]:::source --> F["Find existing pages:<br/>read index.md + grep -ril vi/en in pages/"]:::agent
    F --> P["Tell owner 3-5 key points<br/>and planned pages to create/update"]:::agent
    P --> G{"Owner approves<br/>or redirects?"}:::decision
    G -->|"Redirect"| P
    G -->|"Go-ahead"| S["Write source page<br/>pages/sources/name-YYYY-MM-DD.md"]:::store
    S --> U["Create/update topic & entity pages<br/>with bilingual aliases & two-way links"]:::store
    U --> I["Update index.md, pages/overview.md<br/>and append log.md"]:::agent
    I --> D["Report pages created and updated"]:::owner

    classDef source fill:#f3e8ff,stroke:#7e22ce,color:#3b0764
    classDef agent fill:#ccfbf1,stroke:#0f766e,color:#134e4a
    classDef decision fill:#fef3c7,stroke:#b45309,color:#78350f
    classDef store fill:#dbeafe,stroke:#1d4ed8,color:#1e3a8a
    classDef owner fill:#f1f5f9,stroke:#475569,color:#0f172a
```

### Query workflow and `log.md` entry format

- **Query:** The agent reads `index.md` (and `pages/overview.md` for broad questions), picks relevant pages, and reads them in full. Only when a page lacks an exact detail does it open the raw file linked from the source page (never searching `raw/` wholesale). Answers cite wikilinks, state when the wiki lacks the answer instead of guessing, and offer to file reusable comparisons or analyses as a `synthesis` page.
- **`log.md` format:** Each operation appends an entry at the end with an exact prefix (`ingest`, `query`, `lint`, `edit`) so `grep "^## \[" log.md | tail -5` works reliably.

??? info "Sample `log.md` entry"
    ```markdown
    ## [YYYY-MM-DD] ingest | <source title>
    - created: [[a]], [[b]]
    - updated: [[c]]
    ```

## How is the wiki checked with Lint?

Triggered by `"lint"`, the agent runs two check groups, reports findings ranked by priority, and fixes only what the owner picks.

Mechanical checks use the Obsidian CLI (requires the Obsidian app running). Note that the Obsidian CLI **always exits with code 0**, so scripts and agents must parse stdout for `Error:` to detect failures and always pass `</dev/null` to avoid hanging or `No active file.` errors.

| Mechanical check | Command or method | Notes |
|---|---|---|
| Orphan pages (no inbound links) | `obsidian vault=wiki orphans </dev/null \| grep '^pages/'` | The command lists every file in the vault, so filter to `^pages/` (`CLAUDE.md`, `index.md`, `log.md`, `wiki.base`, `raw/` are expected orphans); also grep for pages missing `## Related`. |
| Broken wikilinks | `obsidian vault=wiki unresolved </dev/null` | Detects links pointing to non-existent pages. |
| Missing `aliases` or has `superseded_by` | `obsidian vault=wiki base:query path=wiki.base view=needs-review format=json </dev/null` | Uses the `needs-review` view defined in `wiki.base`. |
| Missing `> [!summary]` callout | `grep -L "\[!summary\]" pages/*.md pages/sources/*.md` | Checks the body callout because `wiki.base` cannot filter on it. |
| `index.md` mismatch | Compare lines in `index.md` against actual files in `pages/` | Ensures every created, renamed, or deleted page matches `index.md`. |

Alongside mechanical checks, **judgment checks** look for contradictions between pages and claims superseded by newer sources, subjects named on 3+ pages without a page of their own, pages on the same subject that do not link each other, and gaps that a web search could fill.

## Search and current retrieval measurements

The vault has no embedding or vector search enabled yet. The current rule is to navigate via `index.md`, then run `grep -ril` over `pages/` using both the Vietnamese and English terms (bilingual `aliases` ensure either language matches).

On 2026-12-02 (LBF-57, *measured*), an early benchmark evaluated **Hit@5** across 30 questions (20 Vietnamese, 10 English):

| Method | Hit@5 vi (20) | Hit@5 en (10) | Total (30) | Median time per question |
|---|---|---|---|---|
| A: Agent reads `_index.md` (28.9 KB) | 18 | 10 | 28 | ~60 s for all 30 questions (single pass) |
| B: `obsidian search` | 12 | 8 | 20 | 20 ms |
| C: `qmd` vector only (`bge-m3` via `localhost:11434`) | 16 | 7 | 23 | 189 ms |
| D: `qmd query` full (BM25 + vector + expansion + rerank) | 20 | 10 | 30 | 5.5 s (first query 257 s includes model download) |

!!! warning "Caveats of the 2026-12-02 measurement"
    This run used a copy of `cds-brain` with 219 English pages (excluding `_*.md` and `sources/`) and no `aliases` — the worst case for method B.
    Because all 30 questions were written by one model, a gap of a few questions is noise; the benchmark must be re-run on ~30 real ingested sources with `aliases` (and method A must be re-measured as `index.md` grows).
    For full details, see `work/luna-bank-framework/docs/2026-12-02-personal-wiki/2026-12-02-personal-wiki-in-bank-plan.md` (sections 13b, 13d).

## Sources

- Page schema, ingest/query/lint workflows, and search rules: `~/bank/wiki/CLAUDE.md`.
- Three Bases views (`by-topic`, `recently-updated`, `needs-review`): `~/bank/wiki/wiki.base`.
- Settled decisions, feature set, retrieval benchmark, and Obsidian CLI probe results: `work/luna-bank-framework/docs/2026-12-02-personal-wiki/2026-12-02-personal-wiki-in-bank-plan.md` (sections 12, 13, 13b, 13d).

## Glossary

Raw
:   Immutable owner-supplied sources in `~/bank/wiki/raw/`; `raw/private/` is strictly isolated from git, indexing, and ingest.

Source page
:   A summary and extraction record for one ingested source, stored at `pages/sources/<descriptive-name>-<YYYY-MM-DD>.md`.

Synthesis
:   A reusable answer, comparison, or analysis filed from a `query` session, tagged `synthesis`.

Alias
:   A bilingual Vietnamese–English alternative name in frontmatter `aliases`, letting both Obsidian Quick Switcher and `grep -ril` match either language.

Superseded
:   Status of an outdated claim or page replaced by a newer source; old claims stay with `(superseded YYYY-MM-DD by [[source-page]])`, or a whole page gets `superseded_by: "[[new-page]]"`.

Bases
:   Obsidian core plugin displaying pages as filterable tables driven by frontmatter; configured at `~/bank/wiki/wiki.base`.
