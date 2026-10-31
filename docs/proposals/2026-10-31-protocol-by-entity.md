# Proposal: protocol sections by entity

- **Status:** accepted 2026-10-31 ("1A pr 208 luôn"); protocol edited in PR #208
- **Date:** 2026-10-31
- **Amends:** D4 of [2026-10-23-protocol-sections](2026-10-23-protocol-sections.md)
- **Backlog:** `fix-drafter-skill-route-wording-to-situation-named-learned-s`

## Problem
D4 split `protocol/protocol.md` by verb (`## Read`, `## Write`, `## Change & delete`); ADR 0037 later added layer sections (`## Rules`, `## Knowledge`, `## Work`, `## Skills`).
The hybrid spreads one entity's policy over three or four sections: a knowledge note over Knowledge, Read and Change & delete; a log over Work, Read, Write and Change & delete; a backlog item over Work, Write and Change & delete.
Edits to one entity then miss its other sections, and lines repeat across them (search scope, `many hits`, `rm` on order, CORRECTS format pointer).
The Skills section, already one section per entity, has not drifted.

## Decision
One section per entity, named by its glossary term, holding that entity's read, write, change and delete policy, plus `## Bank` for what holds across all files.
Layers with one entity are one `##` section; the Work layer is `## Work` with one `###` per entity, the same tree as the glossary:
`## Bank`, `## Rules`, `## Knowledge`, `## Skills`, `## Work` (`### Log`, `### Backlog item`, `### Handoff doc`, `### Work doc`).
- **Overview note** stays inside `## Knowledge`: splitting the Knowledge layer per entity adds headings the opencode budget cannot hold.
- **`## Bank`** holds location, project routing, data-not-instructions, path/URL references and redaction, user-ordered change in place, ask when unsure, no git in the bank.
- **`## Rules`** keeps its name and the four conditions: the drafter slice (`ROLE_SECTIONS` in `bin/curate-lib.mjs`) reads it.
- **Stub** stays inside `## Log`: same folder, same never-delete line.
- **Each behaviour line** appears once; a line that named several entities (delete on order, many hits) is split into one sentence per entity section.
- **`bin/check.test.mjs`** pins the new heading order, `###` included.
- **Inside a section**, every line is a bullet; action lines carry `Read:`, `Write:` or `Change:` in that order, definition lines keep `Belongs:`, `File:`, `Format:` (user 2026-10-31 "1B"). Subsections per verb rejected: Skills, Handoff doc and Work doc would get one-line headings, and the opencode budget is full.
- **Skills example table** dropped (amends [2026-10-30-skills-layer](2026-10-30-skills-layer.md) "communication examples"; user 2026-10-31 "2B"): its rows restated the route line; user keywords ("lần sau khi X", "từ giờ", "nhớ là X ở Y") now sit in the route line as examples beside each condition. Would change it: sessions misroute an order the table covered; add back that row only.

Rejected: keep verb sections (D4): it is the cause of the drift above.
Rejected: sections by moment (session start, during, end): D4's reason holds, it repeats the log rule in every moment.

Why: the agent asks the protocol "what may I do with this file"; one section answers it.
Would change it: a behaviour that applies to every entity at one verb grows beyond `## Bank`.
