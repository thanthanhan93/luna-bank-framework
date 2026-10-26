# Curate step 8 formats

Reached from SKILL.md step 8 (report changes, ask lessons, approve rules); read on entering that step. Two formats: the report block and the rule-draft rendering.

## Report block

One block, in the user's language, of every bank change of the run, in this layout (headings UPPERCASE, `___` between sections, tree lines `├─`/`└─`):

````text
📚 KNOWLEDGE
**<scope>/**
├─ [+] <slug>
│    <what, one line, ≤8 words>
│    src: <log>
├─ [~] <slug>
│    <what, one line, ≤8 words>
│    src: <log>
└─ [-] <slug>
     invalidated
     src: <log>
___
📌 BACKLOG
├─ [+] <id>
└─ [-] <id>
___
⚠️ OFF-TOPIC (claims no note recorded)
└─ <claim id>: <claim, short> (src: <log>:<line>)
___
🗑️ DROPS: <n>
````

- KNOWLEDGE groups notes under a bold `**<scope>/**` heading, one group per scope (e.g. `**global/**`); each note is 3 lines: `[mark] slug`, the `what` line indented 4 spaces under the tree connector, then `src:`.
- Marks: `[+]` created or opened, `[~]` edited, `[-]` note invalidated or backlog item closed, `[x]` draft rule skipped (LESSONS).
- `what` is the summary compressed to ≤8 words in the user's language; `src` names the source log(s) shortened to the title part (drop the date prefix and `.md`, comma-separate several: `src: 1900-curate-split-modules, 1758-mixup-rescue`).
- Knowledge lines come from `summary.txt` (`created`=`[+]`, `updated`=`[~]`); backlog lines from `bank curate todos` output; OFF-TOPIC lines come from `summary.txt` lines starting `off-topic ` (copy id, claim and src verbatim into the report block); drops = count of `drops.json`.
- A skipped claim's id and text live only in `summary.txt` and the commit body, not in `knowledge/`; the user may record it by hand from the source log.
- An empty section says "none". Show the block even when there are no rule drafts.

## Rule drafts

Rendered from the `bank curate apply --run <id> --show` output and `<run dir>/drafts.json`; read nothing else for this.

- Map `NEW`→`[+] new`, `EDIT`→`[~] edit`, `move`→`[>] move` in the heading.
- Show the heading `💡 LESSONS` then `===` once above the drafts.

Template per draft:
````markdown
### [<i>/<n>] <[+] new|[~] edit|[>] move> `rules/<scope>/<slug>.md`
`+<added> -<removed>`

**What happened:** <1-2 lines in the user's language, written from summary, quote and diff>
*Source: <src from --show>, <quote>*

➡️ **Recommend: <y|n|e>** <one line: why, from the quote and diff>

```diff
<diff from --show; NEW: whole file, every line prefixed `+` so the diff block colours it>
```

> **y** write · **n** skip · **e** edit text
````
- `+<added> -<removed>` are the counts of `+` and `-` lines in the diff body, excluding the `+++` and `---` file header lines.
- The quote already starts with its origin (`user <date> "..."`): do not prefix `user` again.
