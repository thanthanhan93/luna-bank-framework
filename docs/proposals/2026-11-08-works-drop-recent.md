# Proposal: drop the recent-sessions block from `works`

- Date: 2026-11-08
- Item: drop-recent-from-works
- Artifact: `bin/feature/context.mjs`, `bin/entity/log-list.mjs`
- Evidence: `/Users/than.an/bank/docs/luna-bank-framework/reports/2026-11-08-session-start-works-injection-report.md`, section `## Decision`.

## Problem

User, 2026-11-08: "tôi muốn đánh giá việc bỏ vào context đầu session đáng ko hay nên bỏ hay để agent tự gọi hàm để dùng".
The report's Decision: the recent part is about 45% of the `works` block and duplicates `bank recent`.
`protocol/protocol.md:54` (injected at session start) already orders `bank recent` first when asked about activity or task state.

## Change

1. `bin/feature/context.mjs` `worksOutput()` (lines 59-87): stop calling `recentLine()` (line 84) and drop its import (line 13).
2. Claimed item, uncurated count, backlog list and cleanup block stay, on every matcher (startup, resume, clear, compact).
3. Falsy project (non-git cwd): print nothing (today it prints heading plus recent block only).
4. Heading line 86 becomes `# Bank works: claimed item, open backlog and cleanup of this project`; update the comment at line 59.
5. `bin/entity/log-list.mjs`: delete `recentLine()` (lines 71-76) and `RECENT_LIMIT` (line 38), whose only consumer is `context.mjs`.
6. Keep `recentLines()` for `bank recent`; update the file comment at line 1.
7. No pointer line to `bank recent` in works: `protocol/protocol.md:54` already covers it.

## Consumers

- Adapters unchanged: opencode (`adapters/opencode/bank.js:75`), pi (`adapters/pi/bank.ts:147`), `hooks/hooks.json` and `eval/run.mjs:76` call `context works` and keep working.
- No eval case depends on the recent block (only `recent --file` in `eval/questions.mjs:166`).
- Docs to update: `docs/map.md` lines 29, 114, 122, 153; `docs/spec/memory/README.md` lines 60 and 130 (line 26 needs no change); `docs/spec/memory/adapters.md` lines 15, 34 (names `RECENT_LIMIT` 10 logs in the works bound) and 38; `README.md` lines 8 and 19.

## Tests

- `bin/feature/context.test.mjs` lines 87-102: order assert drops the recent index; assert `Recent session logs` is absent from works.
- `bin/feature/context.test.mjs` lines 128-135: non-git cwd, works prints empty stdout, exit 0.
- `bin/feature/context.test.mjs` lines 491-495: drop `'Recent session logs ('` from the works-must-contain list.
- `bin/feature/recent.test.mjs`: the `block()` helper (line 74) and `HEAD` (line 73) read the recent block from `context works`.
- Rewrite the tests at lines 77-147 to assert the same lines on `bank recent` output only.
- Delete the 10-log-cap/`…N more` test and the "context block shows the same text as bank recent" test (no block left).
- Add one assert that `context works` never prints `Recent session logs`.

## Out of scope

- Matcher split (startup-only backlog).
- Shrinking cleanup.
- The open-with-current-state bank rule (reads `bank recent` via `protocol/protocol.md:54`).
