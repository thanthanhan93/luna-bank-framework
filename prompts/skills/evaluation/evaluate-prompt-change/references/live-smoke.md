# Live smoke

Runs the real flow on new code, in a sandbox.

1. Build the sandbox: a bank clone with its remote set to a local bare repo, so the real bank and remote stay untouched; for curate, `eval/suites/curate/sandbox.sh [dir]`.
2. Feed an input that reaches the changed path: a run that never reaches it shows only no regression; say so when that is all it shows.
3. For hook output or an adapter, run 2+ turns of one session: a later turn can lose the injected context while turn 1 passes.
4. Judge observable tool calls and files written, not whether injected text arrived: the model may treat an inject inside a tool result as data.
5. Run a control on old code: a control that never shows the miss proves only that the mechanism fires.
6. Run per `headless-cli.md` for the CLI under test.
