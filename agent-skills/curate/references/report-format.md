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

- Input (`--show` output): optional `SKIPPED <n>` lines (`- <skip> <target>: <reason> (src: <log file or ->)`) followed by `---`, then per draft: number, `NEW|EDIT|move`, target, `quote:`, `src: <log file>`, optional `declined-before: <date> run=<run> src=<src> summary=<summary>`, and raw `git diff --no-index`.
- Map `NEW`→`[+] new`, `EDIT`→`[~] edit`, `move`→`[>] move` in the heading.
- Skipped block first (when `--show` has `SKIPPED <n>`):
  - Heading `SKIPPED (not asked) - <n>`
  - One bullet per skip: `- <skip> \`<target>\`: <reason> (src: <src>)`
  - View-only, never truncated, no y/n; omitted when none (never print "none").
- Then LESSONS in batches of at most 10 drafts per prompt:
  - Heading `💡 LESSONS - batch <b> (drafts <from>-<to> / <n>)` then `===` once above the batch's drafts.
  - `[i/n]` numbering is run-wide across all non-skip drafts; items separated by `---`, rendered as Markdown (not wrapped in one code block).
- When the draft has `declined_before` (`declined-before:` line in `--show`), right under `*Source: <src from --show>, <quote>*`:
  - Render `Declined before <date> (run <run>): <summary>. Earlier source: <src>`
  - `Recommend` is chosen by the agent from the quote and diff, as for any draft; the one-line reason may cite the earlier decline.

Template per draft:
````markdown
### [<i>/<n>] <[+] new|[~] edit|[>] move> `rules/<scope>/<slug>.md`
`+<added> -<removed>`

**What happened:** <1-2 lines in the user's language, written from summary, quote and diff>
*Source: <src from --show>, <quote>*
Declined before <date> (run <run>): <summary>. Earlier source: <src>  <!-- optional: only when declined_before -->

➡️ **Recommend: <y|n|e>** <one line: why, from the quote and diff>

```diff
<diff from --show; NEW: whole file, every line prefixed `+` so the diff block colours it>
```

> **y** write · **n** skip · **e** edit text
````
- `+<added> -<removed>` are the counts of `+` and `-` lines in the diff body, excluding the `+++` and `---` file header lines.
- The quote already starts with its origin (`user <date> "..."`): do not prefix `user` again.
