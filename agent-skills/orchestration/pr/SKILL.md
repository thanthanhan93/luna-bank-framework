---
name: pr
description: "PR body template. Use when writing a PR body."
metadata:
  credits:
    skill: show-me
    author: Dex Horthy
    organisation: Humanlayer
    url: "https://github.com/humanlayer/skills/blob/main/plugins/show-me/skills/show-me/SKILL.md"
---

Write the PR body from this template:

Before writing the body: `git fetch` and merge `origin/main` into the branch, resolve conflicts first (parallel sessions move `main` under long-running worktrees); the body describes the diff the reviewer will see.

```markdown
## Summary

<1-2 sentences: the problem, what you notice after merge, why this approach>

<diagram, diff-sketch, or tree>

## Asked vs delivered

Request: <the request in plain words>

| Asked | Result |
|---|---|
| <one item of the request, plain words> | <done / already done / not done, plain words> |

## Not asked, but done

- <extra change>. Why: <reason>. Decided by: <you / reviewer or thinker agents / this agent>

## Evidence

- **Success line:** <goal doc line the change moves, with path:line> - re-check: <check, or Todo on the item>
- **Before:** <screenshot/output/failing test run>
  **After:** <screenshot/output/passing test run>

## Merge Danger

**Door:** <one-way or two-way>

<optional: description>

**Blast Radius:** <one-word description>

<optional: **Breaking:** / **Migration:** first, then other ramifications of merge>
```

## Voice

The reader is a reviewer ("you") who audits the PR in 30 seconds before asking about details: write at the level of intent and behaviour, not code.
Use the user's domain language from `GLOSSARY.md`.
Open each section with its content.
Each bullet or row is one plain sentence that stands alone: replace internal codes (option E, G1, ticket shorthand) with a few plain words.
One idea per section; never pack several fields into one line.
Summary and "Asked vs delivered" always stay; drop any other section or line with nothing to say rather than writing "none".

## Sections

### Summary

Pick the smallest view(s) that make the key point clear; usually one, sometimes several, rarely all.

- Logic or an algorithm as pseudocode:

```text
on(save)
  if content is unchanged
    return cached result
  write new content
  return fresh result
```

- Runtime control flow as a call tree:

```text
submitForm
  createSession
    persistPrompt
    launchAgent
  navigateToSession
```

- UI structure as a component tree, including state and module boundaries that matter:

```text
<SessionPage> (apps/example/src/routes/session.tsx)
  useSessionEvents()
  <SessionToolbar>
    <RunSkillButton> (packages/ui)
```

- File responsibility or a broad refactor as a shallow file tree:

```text
src/
├── commands/       # parses user actions
├── sessions/       # owns session state
└── transport/      # sends API requests
```

- Component interaction, control flow, or data flow with Mermaid:

```mermaid
sequenceDiagram
    participant User
    participant UI
    participant Daemon
    User->>UI: choose command
    UI->>Daemon: send expanded prompt
    Daemon-->>UI: stream result
```

- A `diff` when the point is what changes and the surrounding shape already exists, shaped like the topic.

Component change:

```diff
 <SessionPage>
   useSessionEvents()
   <SessionToolbar>
+    <RunSkillButton />
   <SessionTimeline>
+    <SkillResultCard />
```

File-layout change:

```diff
 src/
 ├── commands/
+│   └── show-me.ts       # expands the slash command
 ├── sessions/
-└── transport.ts
+└── transport/
+    ├── client.ts
+    └── stream.ts
```

Call-tree or call-stack change:

```diff
 submitForm
   createSession
     persistPrompt
+    expandSkillMention
     launchAgent
-  navigateToSession
+  navigateToSession
+    subscribeToEvents
```

State or control-flow change:

```diff
 on(save)
-  write content
+  if content is unchanged
+    return cached result
+  write new content
+  invalidate cache
```

- The whole block when most of it is new, when omitted context would hide ownership or order, or when the reviewer needs a copyable target shape:

```ts
function expandSkill(command: string): string {
  const skillName = command.slice(1);
  return `use the ${skillName} skill`;
}
```

Place each visual next to the short text it supports.
Keep only the calls, files, props, states, and boundaries needed to make the PR's key point.

### Asked vs delivered

Find the request that started the work (user message, backlog item, ticket) and split it into its items.
One row per item, in plain words, with its result.
Items the request asked for but this PR does not deliver stay in the table as "not done".

### Not asked, but done

List every change the request did not ask for, each with why and who decided.
Required whenever the diff touches ADRs, specs, skills or a proposal's `Superseded by:` line that the request did not name.

### Evidence

First line: the success line of the repo's goal doc the change moves (`docs/goals.md` or the nearest goal file, cited `path:line`), and how it is re-checked: the check that ran, or a ` when ` Todo on the claimed item for a check that needs later data.
No goal doc in the repo: write `Success line: none (no goal doc)`.
Then show concrete before and after proof that the change works.
Best: screenshots, when the change is visual and the environment can take them.
Next: execution output (test results, console output), naming the exact test that failed before and passes now, in pseudocode.

### Merge Danger

**Door**: two-way when the change is cheap to roll back (lower risk); one-way when it involves destructive actions or hard-to-reverse decisions.
**Blast radius**: the scope the change can affect, considering every possibility (layout shift, breakage for consumers, mobile responsiveness).
Lead the ramifications with **Breaking:** (behaviour or contract a caller, user or other skill relies on that now changes) and **Migration:** (steps for existing data or setups), each in bold.
Include touched integrations here: other commands, skills, hooks, docs.

Done when every template section is filled or dropped by the rule in Voice, and every request item has a row.
