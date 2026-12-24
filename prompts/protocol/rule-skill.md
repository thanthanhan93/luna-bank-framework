# Rule and skill body
Body = text after the frontmatter of `rules/<scope>/<slug>.md` and `skills/<scope>/<name>/SKILL.md`.

## Frontmatter
- Rule: `source:` (required; glossary `source:` on a rule), `created:`, optional `summary:`.
- Learned skill: `name` (= folder), `description` (trigger line and index line, at most 250 chars), `source`, `created`, optional `match-command` (regex over a shell command at which the skill should already be loaded; a guard's key of the same name follows its own rule, `guard.md` `GUARD.md`).
- `source:`: append a new witness to the existing ones; when moving or splitting a file, copy the citation from the original.

## Name
- A rule file name states the behaviour as a short verb phrase (`confirm-project-mismatch`, not `project-mismatch-policy`).
- A skill folder name is an imperative.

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
- When `bank check` warns that a scope's rule bodies are too long, trim the bodies or move skill-reachable lines to skills.

Skill only:
- Steps in run order; steps spanning several phases group under phase headings (before / while / after).
- Do not restate the trigger: the `description` carries it.

## Description
Skill only: the frontmatter line the agent matches to decide whether to invoke the skill.
- Format: `description: "<cues>. Use to <outcome>."`: one line, in double quotes, within the Frontmatter `description` cap, no `"` or `\` inside.
- Cues first: what the agent is doing or sees at the moment: an action on a concrete object (`Running gh pr merge`, `Editing a file under bin/`), the user's wording, or an observable state (`After merging origin/main`); an abstract noun (mechanism, layer, state) is not a cue.
- One cue per case the body handles: a case with no cue never fires; synonyms of one case are one cue.
- `Use to` names what the agent gets that it would not do unaided (a project convention, a non-obvious check); the steps stay in the body.
- Leave out: orders to the agent (MUST, ALWAYS, Load BEFORE), the body's steps, another skill's name or a bank path.
- Every body edit rewrites the description from the whole new body.
- A cue that is a shell command (`git worktree add`, `backlog add`) also goes in `match-command: '<regex>'`, anchored on the subcommand with `\b` (`\bbacklog add\b`, matching `node ".../bank.mjs" backlog add`); text inside quotes or a heredoc never matches, so `bash -c '...'` is not seen.
- Cues exceed the Frontmatter `description` cap: split the skill. No observable cue exists: the description cannot carry the skill; another skill names it at its step, a guard fires it, or it becomes a rule.

## File boundaries
- One triggered behavior per file: one triggering situation, one observable outcome; every line serves it.
- Merge files with the same trigger and outcome; split a line that triggers independently or serves another outcome: shared entities or vocabulary never justify merging.
- A split part is its own file only when it reads alone, has its own trigger, outcome and witness, passes the Rules membership conditions in protocol.md, and no protocol, skill or rule already owns it: otherwise it stays with its parent or joins that owner.
