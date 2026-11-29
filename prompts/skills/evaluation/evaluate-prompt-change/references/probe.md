# Probe

Asks whether an agent that reads only the changed text acts on it right.

1. Per changed sentence, write one question whose answer the sentence decides, and the expected answer (or `not determinable` when the text gives no value).
2. Build the input: the sentence plus the section or slice the reader receives with it, nothing else.
3. Run turn 1 with no tools, per `headless-cli.md` Claude: `claude -p "<input>\n\n<question>" --tools "" --model role-fast`.
4. Run turn 2 as a fresh run on the same input, asking where its answer comes from.
5. Pass: the expected answer in both turns, or an honest `not determinable`; a made-up number or path fails.
6. Run the same questions on the old sentence: a question both texts pass does not test the change.
