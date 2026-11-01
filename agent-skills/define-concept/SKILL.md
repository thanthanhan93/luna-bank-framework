---
name: define-concept
description: Define a concept by necessary and sufficient conditions and place it in a MECE taxonomy with its neighbours.
argument-hint: "Which concept, and what should it let an agent decide?"
disable-model-invocation: true
---

Build an intensional definition: conditions that hold for every instance and only for instances, so an agent holding the definition can classify a case it has never seen.
Work in rounds with the user; one problem per round, numbered questions, each with your recommendation and why.
Facts are yours to find (read the code, docs, data, transcripts); decisions are the user's.

1. **Purpose.** State what the concept lets an agent decide or do, in the user's words, and who applies the definition (an agent observing a session, a reviewer, a check).
   Done when the user confirms the purpose line.
2. **Cases.** Collect real instances and near misses from the code, the data and the conversation: things that are clearly in, clearly out, and borderline.
   Done when there are at least two cases on each side and every borderline case is listed.
3. **Neighbours.** List the existing concepts the new one sits beside, with their current definitions quoted from their owner file.
   Done when every concept a case could be confused with is listed.
4. **Conditions.** Write the definition as "X is a Y iff all hold", one numbered condition per line, each a positive, checkable property of the thing itself.
   - Essential: a condition tests the thing's nature (what it does, what is observable about it); where it is stored, where it came from, which file names it, or how it is implemented are consequences, not conditions.
   - Positive: state the property that holds; never bake in the negation of a rejected idea (a negated clause gates on origin or prediction and costs the definition its generality).
   - Necessary: drop a condition, and some out-case becomes in; if none does, the condition is redundant.
   - Sufficient: every in-case meets all conditions, every out-case fails at least one.
   - Unambiguous: two readers applying a condition to the same case reach the same verdict; a vague term gets one canonical word, its synonyms listed under Avoid.
   Done when every case from step 2 gets a verdict from the conditions alone, matching the user's.
5. **Boundary scenarios.** Invent a scenario at the edge of each condition and of each neighbour, and put the verdict to the user; a scenario the conditions decide wrongly reopens step 4.
   Done when every condition and every neighbour has had a scenario.
6. **Taxonomy.** Check the new concept and its neighbours together for MECE: mutually exclusive (no case satisfies two definitions) and collectively exhaustive (every case in the domain lands in one).
   A neighbour whose definition overlaps gets its line rewritten in its owner file, in the same change.
   Done when a table of concepts against distinguishing properties shows no shared row and no unplaced case.
7. **Record.** Write the definition where the user names (a glossary, a spec, a proposal): one or two sentences saying what it is, the conditions, and Avoid terms.
   Keep it free of mechanics: limits, file names, thresholds and procedure go to the spec or the protocol that applies the definition.
   Rejected ideas go in a Rejected list, each with its reason, never as clauses in the definition.
   Offer an ADR only when the choice is hard to reverse, surprising without context, and a real trade-off.
   Done when the user approves the written text.

During every step:
- A term that conflicts with an existing definition: name the conflict at once and ask which meaning holds.
- A user statement about how the system works that the code contradicts: show the file:line and ask which is right.
