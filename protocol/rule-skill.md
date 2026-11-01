# Rule and skill body
Body = text after the frontmatter of `rules/<scope>/<slug>.md` and `skills/<scope>/<name>/SKILL.md`.

## Body
Both:
- One trigger: every line fires in the same situation; a second trigger is a second file.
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
