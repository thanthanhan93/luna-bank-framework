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

## File boundaries
- One triggered behavior per file: one triggering situation, one observable outcome; every line serves it.
- Merge files with the same trigger and outcome; split a line that triggers independently or serves another outcome: shared entities or vocabulary never justify merging.
- A split part is its own file only when it reads alone, has its own trigger, outcome and witness, passes the Rules membership conditions in protocol.md, and no protocol, skill or rule already owns it: otherwise it stays with its parent or joins that owner.
