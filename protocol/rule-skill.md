# Rule and skill body
Body = text after the frontmatter of `rules/<scope>/<slug>.md` and `skills/<scope>/<name>/SKILL.md`.

## Name
- A rule file name states the behaviour as a short verb phrase (`confirm-project-mismatch`, not `project-mismatch-policy`).
- A skill folder name states the procedure as an imperative (`check-cases-before-narrowing`).

## Body
Both:
- Body is imperative and checkable: rationale, history and quoted debate stay out; a clause the reader cannot verify is dropped.
- Top line is the main order, phrased "when X, do Y", not a topic label like "# Pushback".
- Each bullet opens with its condition and verb; a reason follows after `:`, one clause at most.
- One instruction per bullet.
- No incident story, run numbers, task or commit names, or inline `(source: ...)`: provenance lives in frontmatter `source:`.
- Keep an instance that defines the trigger itself (exact user wording, a literal token like `=word`), a reason that sets scope (when the order does not apply), and concrete values the reader acts on (env names, commands, paths).
- A line another rule or skill already holds is removed from one of them: state each thing once.

Rule only:
- Every line passes Rules condition (4) in protocol.md: a line that fires at a moment a skill description could name moves to a skill.

Skill only:
- Steps in run order; a long body groups them under headings by phase (before / while / after).
- Do not restate the trigger: the `description` carries it.

## Description
A learned skill's `description:` holds the glossary's trigger line and index line. Good iff all hold:
- Moment-first: the first clause answers "when?" with the situation the agent is in ("Editing a CLAUDE.md", "The user asks about all open PRs", "A failed eval", "Before merging a pipeline change", "Use when ..."), never "about what?" ("Compression checks for prompt files", "PR body template"), and does not restate the `name`.
- Cue-naming: when `source:` or the body quotes the user's words, an error string or a literal token that marks the moment, the line names one ("Access Denied bigquery.jobs", "`/orchestrate auto`").
- Remedy-free: the line holds no step, command, path, value or reason the body acts on; a "Use to <verb>" tail, a "<moment>: <do X>" tail and a "never X" tail are remedies.
- Indexed: after the moment, the line names the body's topics as nouns; a body topic with its own trigger is named there or split per File boundaries.
- Neighbour-separable: when a skill in the same scope, `global`, or `agent-skills/` fires on an overlapping moment, the line holds one exclusion sentence naming the case that does not fire it ("Not for questions or discussion").
- Bounded: one quoted line within the glossary's Learned skill cap.

## File boundaries
- One triggered behavior per file: one triggering situation, one observable outcome; every line serves it.
- Merge files with the same trigger and outcome; split a line that triggers independently or serves another outcome: shared entities or vocabulary never justify merging.
- A split part is its own file only when it reads alone, has its own trigger, outcome and witness, passes the Rules membership conditions in protocol.md, and no protocol, skill or rule already owns it: otherwise it stays with its parent or joins that owner.
