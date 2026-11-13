---
label: wayfinder:grilling
priority: 1
blocked-by: []
---
# Identify the item governing a log

## Question

How does curate identify the one backlog item whose open state delays a session log when a log may mention multiple items, the stub's `item:` can change when a claim disappears, and an item can be done or dropped independently of the session?
Define the behavior for a missing or ambiguous item reference without holding unrelated logs indefinitely.
Keep the settled policy in [the map](map.md#notes) as the authority for eligibility and age.

## Resolution (closed 2026-11-13)

No item governs a log: curate drops backlog-item status from eligibility, so the question dissolves.
- Eligibility: a log or stub is eligible 4 hours after its own last update, whatever items it mentions or its stub names.
- After curate: the run moves each processed log and stub from `log/` to `log/archive/` once its outcomes are in the bank; a file still in `log/` is uncurated.
- Archive: read-only; no writer updates a file there, readers (`recent`, file history) may read it.
- Continued session: when the session's log or stub is no longer in `log/`, the writer starts a new file; nothing (backlog, plan) references a log path, so no pointer breaks.
- Removed by this: `logBacklogId()` as an eligibility input, the `curated:` stamp with its hash, and re-curation after a later edit.

Evidence (bank `work/luna-bank-framework/log/`, 2026-11-13): of 318 logs, 103 carry no `(backlog <id>)` tag, 137 one, 78 two to seven; only 10 have a same-session stub with `item:`, which comes from the branch's claim at the last stub write (`bin/entity/backlog.mjs:94-100`, `bin/feature/log-stub.mjs:232`) and differs from the `logBacklogId()` guess in 4 of them.
Source: user 2026-11-13 "đơn giản hơn log stub tăng lên 4h sửa lý curate xong xoá, session cũ cần viết viết log/stub mới"; "chuyển archive ko ai cho cập nhật chỉ đọc"; "khi ko thấy file thì tự động tự biết vik file mới vì log ko reference ở backlog hay plan".
Rejected: hold a log while any tagged item is open (keeps item lookup and holds logs that mention a long-lived parent); read the stub's `item:` (present on 74 of 827 stubs, one branch per session); delete after curate (loses `recent` history and the transcript pointer).
Follow-ups outside this ticket: `protocol/protocol.md:58` forbids moving a log or stub and `protocol/log.md` says to update the session's log, never a second one; both change in the implementation, not on this map.
