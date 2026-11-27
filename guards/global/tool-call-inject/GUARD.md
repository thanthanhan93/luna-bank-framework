---
id: tool-call-inject
behaviour: tell a subagent at spawn how many tool calls it has and that it must report done and not-done work when blocked
fact: agent type of the spawning subagent
source: user order: 2026-11-07 "thêm tool-call-inject để inject vào đầu turn subagent từng loại để họ biết số lượng tool-call agent có và họ sẽ bị block và phải report về, nhưng phần đã xong và chưa làm xong"
created: 2026-11-07
event: subagent-start
effect: inject
---
You have a fixed tool-call budget. When it is spent, every further tool call is blocked. Plan to finish inside it. When blocked or near the end, report what is done and what remains, then stop: do not retry blocked calls.
