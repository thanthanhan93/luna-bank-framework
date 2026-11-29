# Search and retrieval

!!! abstract "10-second summary"
    `bank search` finds **knowledge notes** under `knowledge/` by combining keyword matching (**FTS**) and meaning-based matching (**semantic**), returning up to 5 notes by default so you can open them and verify `source`.
    When embeddings fail or `OLLAMA_HOST` is not loopback, it falls back to `fts-only`; if `bank search` itself errors, the fallback chain switches to `rg -i` directly on `knowledge/`.
    Authoritative sources: `docs/spec/memory/README.md` (Search), `prompts/protocol/knowledge.md`, and `bin/feature/search.mjs`.

## Main parts

<div class="grid cards" markdown>

-   :material-magnify:{ .lg } **Two search paths (`FTS` + `semantic`)**

    ---

    Runs **FTS5** (keyword match, `bm25` score) and **semantic search** via Ollama embeddings (`cos` similarity) in parallel by default, then merges rankings via RRF (`rrf_k_count`).
    Results help pick notes to open and verify `source`; they do not replace reading the note.

-   :material-text-search:{ .lg } **`fts-only` mode**

    ---

    When embeddings are unavailable, time out, or `OLLAMA_HOST` is not loopback (or when `--fts-only` is passed), search falls back to keyword matching.
    For Vietnamese queries mixed with English, FTS only uses the English words, so translate search terms to English when only FTS remains.

-   :material-transit-connection-variant:{ .lg } **Fallback chain (`rg -i`)**

    ---

    If `bank search` errors or exits nonzero (even after a one-time rebuild of a corrupt cache), the agent falls back to `rg -i` directly in `knowledge/`.
    `rg` has no semantic ranking and can match content marked `invalid_at`.

-   :material-database-sync-outline:{ .lg } **Index cache (`.cache/bank.db`)**

    ---

    Normal searches incrementally update changed notes in a rebuildable SQLite file at `.cache/bank.db`.
    Notes with `invalid_at` in frontmatter or fact lines with `invalid_at:` are excluded from the index even though the files remain in the bank.

</div>

## Where to search for which question?

| You want to know | Source the agent uses |
|---|---|
| What is true about a project, system or entity | `bank search` searches the bank's `knowledge/`. |
| What has happened or is still ongoing | `bank recent`, log, transcript or backlog, depending on the question. |
| How the agent should behave | Rules and Skills loaded into context by situation. |
| A system outside the current repo | `rg -m1 '^summary:' knowledge/*/overview.md` in the bank to find that system's overview. |
| A rule from a different project | Spec Search says to search with `rg`, not `bank search`. |

Search finds knowledge for the scopes held in the bank, not limited to the current project.
When you name a different project, repo, table, DAG or entity, the protocol requires the agent to search for that name first, then read `knowledge/<project>/overview.md` if present; if nothing is found, the agent reports back and asks you.
For questions about past work, the protocol starts with `bank recent`, then follows sources from log to transcript and knowledge as needed.
When the agent needs to read more than the default number of results from search or `rg`, the protocol requires a summarizing subagent that states its sources.

## How does hybrid search work?

```mermaid
flowchart TD
    A["You ask about a project or system"]:::user --> B["bank search updates knowledge/ index"]:::index
    B --> C["Keyword match<br/>FTS5 (BM25)"]:::fts
    B --> D["Semantic<br/>Ollama embedding (cosine)"]:::sem
    C --> E["Merge rankings with RRF<br/>return up to k notes"]:::rank
    D --> E
    E --> F["Open note and verify sources"]:::user

    classDef user fill:#f1f5f9,stroke:#475569,color:#0f172a
    classDef index fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef fts fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef sem fill:#f3e5f5,stroke:#6a1b9a,color:#4a148c
    classDef rank fill:#fff3e0,stroke:#ef6c00,color:#e65100
```

By default, `bank search` merges rankings from FTS and semantic search and returns at most 5 notes (`search.default_k_count`).
Semantic search uses embeddings (a numeric representation of content) to compare the question against note chunks; hits below the `MIN_COS` threshold are dropped.
Notes with `invalid_at` in frontmatter and fact lines with `invalid_at:` are excluded from both FTS and vector indexes, even though the original file and content remain in the bank.

### Reading search results

Each result has a note path, `via`, a match score, a summary and one excerpt line.
The path lets you open the full note and each fact's `source` entries to verify them; the summary and excerpt help choose a note, but may not hold enough context to answer.

| Field | Meaning |
|---|---|
| `fts` | The note is in the keyword-match list. |
| `sem` | The note is in the semantic-match list. |
| `fts+sem` | Both methods put the note on the candidate list. |
| `bm25` or `cos` | Keyword match score or semantic similarity, not the probability that a fact is true. |

`# no matches` means that search returned no notes.
An empty result does not prove the information does not exist, because the search terms, scope and index state all affect results; try a different name or English keywords, then check the source that fits the question.

## When semantic search or the index fails

```mermaid
flowchart TD
    A["bank search"]:::index --> B{"Embedding usable?"}:::decision
    B -->|"Yes"| C["Hybrid: FTS + semantic"]:::fts
    B -->|"Failed, timed out,<br/>or host not loopback"| D["fts-only<br/>still returns results"]:::warn
    D --> E["Translate search terms to English"]:::user
    A --> F{"Search errors or exits nonzero?"}:::decision
    F -->|"Yes"| G["Fallback: rg -i in knowledge/"]:::fallback

    classDef index fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef decision fill:#f3e5f5,stroke:#6a1b9a,color:#4a148c
    classDef fts fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef warn fill:#fff3e0,stroke:#ef6c00,color:#e65100
    classDef fallback fill:#fce4ec,stroke:#c62828,color:#b71c1c
    classDef user fill:#f1f5f9,stroke:#475569,color:#0f172a
```

| Sign | What search does | How to continue |
|---|---|---|
| `# mode: fts-only (...)` and an embedding warning | Falls back to keyword matching and can still return results. | Translate the search terms to English per the protocol. |
| `partial index` | Some notes have no embedding yet, so semantic results are incomplete. | On a later search, try to create the missing embeddings; you can run `bank search --index` to try reindexing. |
| Warning that the cache could not be written | Uses an in-memory index without saving it for the next run. | Search still works, but the next run may be slower. |
| Corrupt cache or old schema | Deletes the search cache (`bank.db`, `-wal`, `-shm`) and rebuilds once. | If that rebuild also fails, use the `rg` fallback below. |
| Search errors or exits with a nonzero code | Reports the error instead of returning normal search results. | Search `knowledge/` directly with `rg -i`, then open the files found. |

For Vietnamese questions mixed with English, the FTS part only uses the English words; a fully Vietnamese sentence needs semantic search.
So when only FTS remains, translate the search terms into English.

Ollama creates embeddings on the local machine; if `OLLAMA_HOST` is not a loopback address, search does not send note content to that host and falls back to `fts-only`.
While the index is busy, search may warn and use the existing index, so recent changes may not appear in that run.

Example fallback per the protocol, with `terms` as what to find:

```sh
rg -i 'terms' \
  "${MEMORY_BANK:-$HOME/bank}/knowledge"
```

!!! warning "Note when using the `rg` fallback or when the bank is missing"
    `rg` searches files directly, so there is no semantic ranking and it can find content marked `invalid_at`; check the `invalid_at` markers before relying on results.
    If the bank does not exist, restore it or select the right bank before searching the bank's files.

## Worked example: searching and following the fallback chain

=== "1. Default search (hybrid)"

    Run a combined FTS5 and semantic embedding search returning up to 5 results by default:

    ```sh
    node bin/bank.mjs search "guard fail open"
    ```

=== "2. Open the note and verify `source`"

    Read the note path and `via` (`fts+sem`, `fts`, or `sem`) from the output, then open the Markdown file to verify each fact's `source:` entry rather than relying on the excerpt alone.

=== "3. Handle a drop to `fts-only`"

    If the output prints `# mode: fts-only (...)` (for example, Ollama is down or `OLLAMA_HOST` is not loopback) and the original query was in Vietnamese, switch to English keywords:

    ```sh
    node bin/bank.mjs search "guard timeout" --fts-only
    ```

=== "4. Fall back to `rg -i` on error"

    If `bank search` exits with code `2` (for example, an unrecoverable SQLite error), search `knowledge/` directly and ignore lines marked `invalid_at`:

    ```sh
    rg -i 'guard' \
      "${MEMORY_BANK:-$HOME/bank}/knowledge"
    ```

=== "5. Rebuild embeddings (`--index`)"

    When `partial index` appears and local Ollama is back up, update all embeddings in one pass:

    ```sh
    node bin/bank.mjs search --index
    ```

## Commands and scope

| Command | Effect |
|---|---|
| `bank search <terms>` | Hybrid keyword and semantic search if embeddings are available. |
| `bank search <terms> --k N` | Change the maximum number of results; `N` must be an integer from 1. |
| `bank search <terms> --fts-only` | Keyword search only. |
| `bank search <terms> --sem-only` | Semantic search only when embeddings are available; if embeddings fail, search falls back to FTS. Hits below the `MIN_COS` threshold are dropped. |
| `bank search <terms> --json` | Returns `mode`, `status` and `results` as JSON. |
| `bank search --index` | Updates the index and tries to create embeddings for all notes, then prints a one-line summary. |

??? info "Edge behavior: invalid `--k`, missing terms, and index sync"
    An invalid `--k` makes search warn and use the default value.
    With no usable search terms, search prints its usage and exits with code `0`, not an empty result.
    A normal search updates the index for changed notes before searching; the index is a rebuildable cache in `.cache/bank.db`, while the Markdown files in the bank remain the source of data.

!!! tip "Differences between protocol and current implementation"
    The protocol describes `bank search --index` as a way to browse notes of `global` and the current project, but the implementation currently runs an index update and prints the note and embedded chunk counts.
    The INDEX list is no longer injected into context at `SessionStart` (only the agy adapter still includes it) and `bank context index` does not truncate the list when long; see [Memory Bank](memory-bank.md) for the scopes.

## Glossary

Knowledge note
:   A Markdown file under `bank:knowledge/<scope>/` storing facts with `source:` and `summary:` for agents to search and verify.

FTS (Full-text search)
:   Keyword search backed by SQLite FTS5 and scored with `bm25`.

Semantic search
:   Meaning-based search using Ollama embeddings and cosine similarity (`cos`).

RRF (Reciprocal Rank Fusion)
:   Ranking fusion method that combines the FTS candidate list and semantic candidate list into one ordered result.

`invalid_at`
:   A marker in frontmatter or at the end of a fact line indicating stale content that is excluded from `bank search`.

## Sources

- Search specification: `docs/spec/memory/README.md` (Search).
- Knowledge lookup protocol: `prompts/protocol/protocol.md` (Knowledge) and `prompts/protocol/knowledge.md`.
- Search and index implementation: `bin/feature/search.mjs:15-287`.
