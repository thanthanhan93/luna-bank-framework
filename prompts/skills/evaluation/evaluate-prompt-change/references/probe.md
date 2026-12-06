# Probe

Asks whether an agent that reads only the changed text acts on it right.
Runner command and flags: `eval/README.md` (`node eval/run.mjs <suite> [--only <ids>] [--mode compare] [--repeat 3] [--cap <usd>]`).

1. Pick the changed sentences a reader could misread, at least one per changed table row or step; per sentence, write one question its text decides, and the expected answer (or `not determinable` when the text gives no value).
2. Build the input: the owner section that holds the sentence (the whole policy section, or the whole `SKILL.md` or reference file), nothing else.
3. Run turn 1 with no tools (`--tools "" --model role-fast`) and the `Text:` line prefix so an input starting with `---` does not parse as an option.
4. Run turn 2 as a fresh run on the same input and question, adding: "Quote the sentence your answer comes from."
5. Pass: the expected answer in both turns, or an honest `not determinable`; a made-up number or path fails.
6. Run the same questions on the old section from `origin/main` (`--mode compare`): a question both texts pass does not test the change; a sentence with no old counterpart is reported as no control.
