# Search and retrieval

Retrieval is how the agent gets information from the bank when it needs to answer or do work.
`bank search` finds knowledge notes, meaning files that hold facts and pointers to their sources.
The results help the agent choose notes to read and verify sources; they do not replace reading the note.

## At a glance

```mermaid
flowchart TD
    A["You ask something about a project or system"] --> B["Agent searches knowledge/"]
    B --> C["Keyword match<br/>FTS"]
    B --> D["Semantic<br/>meaning match"]
    C --> E["Rank the notes"]
    D --> E
    E --> F["Open the note and verify sources"]
```

By default, search combines keyword matching, called full-text search or FTS, with meaning-based matching, called semantic search.
Semantic search uses embeddings, a numeric representation of content, to compare the question with notes.
Search merges the rankings from both methods and returns at most 5 notes by default.
When the agent needs to read more than the default number of results from search or `rg`, the protocol requires a summarizing subagent that states its sources.

## Where to search for which question?

| You want to know | Source the agent uses |
|---|---|
| What is true about a project, system or entity | `bank search` searches the bank's `knowledge/`. |
| What has happened or is still ongoing | `bank recent`, log, transcript or backlog, depending on the question. |
| How the agent should behave | Rules and Skills loaded into context by situation. |
| A system outside the current repo | `rg -m1 '^summary:' knowledge/*/overview.md` in the bank to find that system's overview. |
| A rule from a different project | Spec Search says to search with `rg`, not `bank search`. |

Search finds knowledge for the scopes held in the bank, not limited to the current project.
When you name a different project, repo, table, DAG or entity, the protocol requires the agent to search for that name first, then read `knowledge/<project>/overview.md` if present.
If nothing is found, the agent reports back and asks you.
For questions about past work, the protocol starts with `bank recent`, then follows sources from log to transcript and knowledge as needed.

## Reading search results

Each result has a note path, `via`, a match score, a summary and one excerpt line.
The path lets you open the full note and each fact's `source` entries to verify them.
The summary and excerpt help choose a note, but may not hold enough context to answer.

| Field | Meaning |
|---|---|
| `fts` | The note is in the keyword-match list. |
| `sem` | The note is in the semantic-match list. |
| `fts+sem` | Both methods put the note on the candidate list. |
| `bm25` or `cos` | Keyword match score or semantic similarity, not the probability that a fact is true. |

`# no matches` means that search returned no notes.
An empty result does not prove the information does not exist, because the search terms, scope and index state all affect results.
Try a different name or English keywords, then check the source that fits the question.

Notes with `invalid_at` in their frontmatter are excluded from search.
A fact line with `invalid_at:` is also excluded, even though the original file and content remain in the bank.
If you use `rg` to read files directly, check the `invalid_at` markers before relying on results.

## When semantic search or the index fails

```mermaid
flowchart TD
    A["bank search"] --> B{"Embedding usable?"}
    B -->|"Yes"| C["Hybrid: FTS + semantic"]
    B -->|"Failed, stale,<br/>or host not loopback"| D["fts-only<br/>still returns results"]
    D --> E["Translate search terms to English"]
    A --> F{"Search errors or exits nonzero?"}
    F -->|"Yes"| G["Fallback: rg -i in knowledge/"]
```

| Sign | What search does | How to continue |
|---|---|---|
| `# mode: fts-only (...)` and an embedding warning | Falls back to keyword matching and can still return results. | Translate the search terms to English per the protocol. |
| `partial index` | Some notes have no embedding yet, so semantic results are incomplete. | On a later search, try to create the missing embeddings; you can run `bank search --index` to try reindexing. |
| Warning that the cache could not be written | Uses an in-memory index without saving it for the next run. | Search still works, but the next run may be slower. |
| Corrupt cache or old schema | Deleting the search cache lets it be recreated and rebuilt once. | If that rebuild also fails, use the `rg` fallback below. |
| Search errors or exits with a nonzero code | Reports the error instead of returning normal search results. | Search `knowledge/` directly with `rg -i`, then open the files found. |

For Vietnamese questions mixed with English, the FTS part only uses the English words; a fully Vietnamese sentence needs semantic search.
So when only FTS remains, translate the search terms into English.

Ollama creates embeddings on the local machine.
If `OLLAMA_HOST` is not a loopback address, search does not send note content to that host and falls back to FTS.
While the index is busy, search may warn and use the existing index, so recent changes may not appear in that run.

Example fallback per the protocol, with `terms` as what to find:

```sh
rg -i 'terms' \
  "${MEMORY_BANK:-$HOME/bank}/knowledge"
```

`rg` searches files directly, so there is no semantic ranking and it can find content marked as no longer valid.
If the bank does not exist, restore it or select the right bank before searching the bank's files.

## Commands and scope

| Command | Effect |
|---|---|
| `bank search <terms>` | Hybrid keyword and semantic search if embeddings are available. |
| `bank search <terms> --k N` | Change the maximum number of results; `N` must be an integer from 1. |
| `bank search <terms> --fts-only` | Keyword search only. |
| `bank search <terms> --sem-only` | Semantic search only when embeddings are available; if embeddings fail, search falls back to FTS. Hits below the `MIN_COS` threshold are dropped. |
| `bank search <terms> --json` | Returns `mode`, `status` and `results` as JSON. |
| `bank search --index` | Updates the index and tries to create embeddings for all notes, then prints a one-line summary. |

An invalid `--k` makes search warn and use the default value.
With no usable search terms, search prints its usage and exits with code 0, not an empty result.
A normal search updates the index for changed notes before searching.
The index is a rebuildable cache in `.cache/bank.db`; the Markdown files in the bank remain the source of data.

The protocol describes `bank search --index` as a way to browse notes of `global` and the current project, but the implementation currently runs an index update and prints the note and embedded chunk counts.
The INDEX list is no longer injected into context at `SessionStart` (only the agy adapter still includes it) and `bank context index` does not truncate the list when long; see [Memory Bank](memory-bank.md) for the scopes.

Authoritative detail lives in `docs/spec/memory/README.md` under Search, `prompts/protocol/protocol.md` under Knowledge and `prompts/protocol/knowledge.md`.
