# Human docs standards

Read this standard before adding or editing a doc whose reader is a human: `README.md`, a page under `docs/guide/`, or the guide navigation in `mkdocs.yml`.

## Purpose

A human doc helps the owner understand how the system behaves, or how to set it up and use it, without reading code or the full spec.
A reader can grasp the main idea quickly, then follow every relevant behavior and failure branch when they need depth.
A human doc is for reference, not a procedure the owner must follow completely.

## Organize for the reader

- Start with what the topic does and a compact overview of the main parts or flow.
- Organize the next layer by questions the reader would ask, not by source-file order.
- Explain each term at first use, keeping established English technical names.
- Describe normal behavior, alternatives, blocked or failed paths, and what happens next.
- When relevant, explain what the owner sees or decides, what the system leaves behind, and how to check it.
- Keep detailed conditions, commands, paths, and measures easy to find without making them prerequisites for the overview.
- Cover the topic's relevant spec-defined behavior and branches; brevity must not omit behavior needed for understanding.
- Fit the structure to the topic: a process follows its flow, a structure explains its parts, and a collaboration explains its roles and handoffs.
- Do not impose the same section template or repeated table on every topic.

## Show behavior visually

- Use a compact diagram when it helps the reader understand a flow, structure, decision, or relationship faster than prose.
- Use a decision tree for a branching choice when its branches are clearer in a picture.
- Split large diagrams into smaller ones and place each beside the explanation it supports.
- Prefer a table or text when a diagram adds no clarity.
- Make diagrams legible at normal size, without overlapping labels or requiring horizontal scrolling at the intended desktop width.

## Sources and boundaries

- Verify claims against the current owning spec, protocol, or implementation.
- If a claim cannot be verified, mark it as unverified rather than presenting it as fact.
- Spec and protocol own normative definitions; a human doc explains their meaning for a human and points to the owner for authoritative detail.
- Distinguish intended behavior from observed implementation when they disagree; do not silently choose one.
- Do not add history, commit numbers, implementation symbols, or file lists unless they help the reader understand or check behavior.

## Verification

- Have someone other than the writer spot-check behavior against its sources before merge.
- Ask the owner to read the doc before treating its presentation as accepted.

## Guide pages (`docs/guide/`)

- Write body text in Vietnamese in the default `<topic>.md` page; provide an English sibling `<topic>.en.md` with the same structure and headings, and keep the two in sync when behavior changes. Keep paths, commands, identifiers, and English technical terms verbatim in both.
- Use Vietnamese labels with diacritics in diagrams of default pages, and translate the labels in `<topic>.en.md` siblings; preserve technical identifiers.
- Link only between guide pages; cite specs, protocols, and code by path in code font, because MkDocs publishes only `docs/guide/` and a link outside it fails `mkdocs build --strict`.
- Publish topic pages under `docs/guide/<topic>.md`, add their navigation to `mkdocs.yml`, and add a row for them to the table in `docs/guide/index.md`.
- Build with `uvx --with mkdocs-material --with mkdocs-static-i18n mkdocs build --strict` (the `i18n` plugin is not part of mkdocs; plain `mkdocs build --strict` fails on the plugin config).
- Inspect the rendered page and each new or changed diagram in a browser for legibility and layout.
