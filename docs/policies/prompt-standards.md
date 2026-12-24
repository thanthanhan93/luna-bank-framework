# Prompt standards

Lessons from writing prompts.
Read before editing text an agent reads; check the diff against them when done.

## What to write

1. **Removing A means deleting A.**
   When the owner drops or rejects A, delete its text, then grep for its other mentions and delete those.
   The new text, definitions included, reads as if A had never been there.
   - Wrong: "The bot sends `/lead <id>` and holds no copy of the lead steps."
   - Right: "The bot sends `/lead <id>`."
   - Wrong, after the owner rejected reminders: "A guard is a check that runs on an event, not a reminder."
   - Right: "A guard is a check that runs on an event."

   Keep a "not" when the reader would get it wrong without it: "fix with a commit on top, never amend"; "Project: the checkout folder, not the remote repo name".

2. **Write a line only if it changes what the reader does.**
   Keep a constraint whose violation caused harm; delete one that was broken harmlessly.
   History and background go to the PR or the log.
   - Wrong: "Presets were simplified, so pick the CLI from the `Presets` table."
   - Right: "Pick the CLI from the `Presets` table."

3. **Convert old data instead of adding a fallback for it.**
   When old data does not fit the new instruction, convert it in the same change; the prompt describes only the new shape.
   - Wrong: "Use the item key; if the item has no key, use its old id."
   - Right: "Use the item key." The items without a key get one in the same change.

## Where to write it

4. **Say each thing once.**
   One line in one file owns it; another file that needs it names the owner.
   Before replacing text with a pointer, open the owner and confirm the text is there.
   - Wrong: the opening of `/lead` and its limits both say "never merge".
   - Right: its limits say it.

5. **Put an instruction where the reader is when they need it.**
   A step used at one moment goes in the skill or command loaded at that moment.
   Text every session loads holds what any session may need.
   - Wrong: the steps to publish a Confluence page sit in the global `CLAUDE.md`.
   - Right: they sit in the skill that loads when a page is published.

6. **Write `Read <file>` at the step that needs the file.**
   Naming a file does not make the agent open it.
   - Wrong: "Format per `backlog.md`."
   - Right: "Read `backlog.md`, then write the item."

## How to edit

7. **Open with the condition, then the verb.**
   One instruction per bullet.
   - Wrong: "Run the full suite and get a review, if this is the final head."
   - Right: "On the final head: run the full suite." and "On the final head: get a review."

8. **Read before adding.**
   Read the whole file and the files its reader loads with it.
   Skip a point already there; when the new line contradicts an old one, fix both in the same change.
   When a reader misread a line, rewrite that line instead of adding one that explains it.
   - Wrong: adding "ask before merging" to a file that already says "merge once CI is green".
   - Right: replacing the old line with "merge once CI is green and the owner approves".

## Special cases

9. **Offer an optional ability as an ability.**
   - Wrong: "Hire a researcher before planning."
   - Right: "You can hire a researcher when a fact is missing."

10. **Keep settled text whole.**
    When text the owner settled exceeds a context limit, ask the owner: raise the limit or cut the text.
    - Wrong: shortening three settled rules to get under the limit.
    - Right: "These rules exceed the limit by 300 tokens: raise it, or cut which one?"
