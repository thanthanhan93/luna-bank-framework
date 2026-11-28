# Orchestration và Orca

Orchestration là cách chia công việc giữa các agent và đưa kết quả về một session điều phối.
Orca khởi động worker, chuyển thông điệp và theo dõi các task.
Bạn giao mục tiêu cho session điều phối, nhận kết quả và quyết định những việc cần quyền của bạn, như duyệt merge PR.

## Nhìn nhanh một lượt làm việc

```mermaid
flowchart TD
    owner["Bạn giao mục tiêu"] --> dispatcher["Session điều phối<br/>Chia việc và theo dõi"]
    dispatcher --> worker["Worker thực hiện task"]
    worker --> result{"Kết quả"}
    result -->|"Cần quyết định"| question["Hỏi session điều phối"]
    question --> dispatcher
    result -->|"Thay đổi cần review"| review["Reviewer độc lập kiểm tra"]
    review -->|"Cần sửa"| worker
    review -->|"Đạt"| report["Báo kết quả và bằng chứng"]
    result -->|"Nghiên cứu hoặc tra cứu"| report
    report --> owner
```

Đây là luồng thường gặp.
Không phải task nào cũng sửa code, có PR hoặc cần một lead riêng.
Orca đưa kết quả về session điều phối; session đó vẫn phải đọc kết quả và kiểm tra bằng chứng trước khi báo bạn.

## Khi nào công việc được giao qua Orca?

| Tình huống | Điều xảy ra |
|---|---|
| Bạn yêu cầu dùng Orca hoặc một agent cụ thể. | Session điều phối giao việc cho worker Orca và nhận kết quả về. |
| Bạn muốn chia thay đổi chạy song song giữa agent, worktree hay branch. | Session điều phối giao qua Orca, mỗi phần một worker. |
| Tìm kiếm, đọc hoặc nghiên cứu trong workspace hiện tại, và bạn không yêu cầu Orca hay agent cụ thể. | Việc có thể chạy bằng subagent trong session. |
| Bạn chỉ muốn bàn giao cho một chat khác và không cần kết quả gửi lại. | Đó là bàn giao workspace, không phải một lượt chờ worker báo kết quả. |

Vì vậy, trong một công việc bạn có thể thấy cả subagent trong session lẫn worker Orca cùng tham gia.

## Ai làm gì?

| Vai trò | Bạn có thể chờ điều gì |
|---|---|
| Bạn | Giao mục tiêu, trả lời quyết định cần thiết và duyệt từng PR trước khi merge. |
| Session điều phối | Chia việc, giao task, theo dõi kết quả và hỏi bạn khi không thể tự quyết theo yêu cầu đã giao. |
| Lead | Khi một backlog item có lead, lead điều phối phần việc của item, xem kết quả và mở PR; lead không tự merge. Lead chỉ sửa backlog item, session log và merge nhánh mặc định vào nhánh item; item quá nhỏ hoặc `worker-start` lỗi thì lead hỏi session điều phối thay vì tự code. |
| Worker | Thực hiện task được giao và báo kết quả hoặc lỗi. Worker có thể là implementer, reviewer, researcher hoặc vai trò khác. |
| Reviewer | Đối chiếu thay đổi với mục tiêu và báo những điểm cần sửa. Reviewer của thay đổi implementer phải độc lập với người viết. |

Một agent cũng có thể điều phối worker khác.
Ví dụ, session của bạn giao một item cho lead, rồi lead giao implementation và review cho các worker.
Backlog item theo dõi công việc; worktree là checkout riêng giữ thay đổi trên branch của item.

## Trong lúc chạy, bạn sẽ thấy gì?

Bạn không nhận từng thông điệp nội bộ giữa các agent.
Session điều phối báo cho bạn theo các mốc sau.

| Mốc | Bạn thấy |
|---|---|
| Giao việc | Session điều phối cho biết việc được chia thành những task nào và giao cho vai trò nào. |
| Cần quyết định | Câu hỏi hoặc blocker chỉ đến bạn khi nằm ngoài mục tiêu và quyền đã giao. |
| Review | Thay đổi của implementer được reviewer độc lập kiểm tra trước khi báo xong hoặc mở PR. |
| Kết quả | Báo cáo gồm kết quả, bằng chứng và các blocker còn lại. Với PR, báo cáo có đường dẫn PR, verdict, head SHA và session log. |
| Merge | Bạn duyệt riêng từng PR trước khi merge. |

Một **run** là một lượt điều phối.
Trong run, mỗi **task** là một việc cần làm; **dispatch** là một lần giao task cho worker.
Một task có thể được giao lại, nên task và dispatch không phải lúc nào cũng là một.

### Worker hỏi hoặc báo kết quả

```mermaid
sequenceDiagram
    participant W as Worker
    participant D as Session điều phối
    participant U as Bạn
    W->>D: Hỏi (ask), kết thúc lượt
    alt Nằm trong mục tiêu và quyền đã giao
        D->>W: Trả lời (reply), Orca đánh thức worker
    else Cần quyết định của bạn
        D->>U: Chuyển câu hỏi
        U->>D: Quyết định
        D->>W: Trả lời
    end
    W->>D: worker_done kèm kết quả hoặc lỗi
    D->>D: Đọc báo cáo, làm tiếp hoặc sửa
```

- **Worker hỏi.** Worker gửi câu hỏi cho session điều phối rồi kết thúc lượt hiện tại. Orca đánh thức worker khi có câu trả lời.
- **Session điều phối trả lời** nếu câu trả lời nằm trong mục tiêu và quyền đã giao. Nếu cần quyết định của bạn, session hỏi bạn.
- **Worker xong.** Worker gửi `worker_done` kèm kết quả hoặc lỗi. Một báo cáo thất bại không được tính là thành công.
- **Sau báo cáo.** Session điều phối đọc báo cáo và có thể yêu cầu làm tiếp hoặc sửa.

### Thay đổi được review

1. Reviewer độc lập với người viết kiểm tra thay đổi của implementer.
2. Nếu review yêu cầu sửa, công việc quay lại bước sửa rồi được kiểm tra lại.
3. Sau hai lần review không đạt, playbook chuyển implementation sang model escalation.
4. Khi có PR, session điều phối kiểm tra báo cáo của lead. Lead thiếu đường dẫn session log thì bị từ chối và phải ghi log rồi báo lại.

### Session điều phối làm gì ở phía sau?

Phần này giúp bạn hiểu vì sao kết quả có hình dạng như trên.
Bạn không cần thao tác gì ở đây.

- **Chạy song song.** Task độc lập chạy cùng lúc. Task phụ thuộc chờ việc trước hoàn thành và Orca báo task sẵn sàng.
- **Worktree riêng.** Khi nhiều worker cùng sửa file, mỗi worker có worktree riêng để tránh ghi đè nhau.
- **Tạo run trước.** `run-create` phải thành công trước `worker-start` đầu tiên, vì run tạo lỗi mà vẫn start worker sẽ sinh worker trùng.
- **Chọn effort.** Session điều phối chọn effort cho từng đơn vị, ghi một comment `DEFAULT:` vào backlog item và tổng hợp các comment đó một lần ở báo cáo cuối.
- **Đăng ký role tự động.** `bank ledger-hook` tự ghi role của terminal từ dòng `Read .../prompts/agents/<role>.md` trong spec ngay sau `worker-start`. Role này quyết định worker nhận context nào và cách audit quy kết session.
- **Cảnh báo với `agy`.** Preset mặc định giao nhiều vai trò cho `agy`, nên worker dưới Orca có thể nhận bộ context đầy đủ hoặc không nhận gì.
- **Biết ai chạy gì.** Muốn nói agent hay model nào chạy một đơn vị, session điều phối đọc `worker.startOptions.launch.effective`, không nói theo trí nhớ.
- **Việc theo sau trên dispatch Claude.** Session điều phối không dùng `orca orchestration send`, vì lệnh này mở lại session Claude và không nhận cờ model.

## Hệ thống nối dispatch với session thế nào?

Mỗi lần giao worker qua Orca đi qua một chuỗi nối bốn bước để session mới nhận đúng role, đúng context và được tính đúng trong audit.

```mermaid
flowchart LR
    spec["Spec worker-start<br/>có dòng prompts/agents/&lt;role&gt;.md"] --> guard{"Guard orca-worker-role"}
    guard -->|"Thiếu role"| block["Chặn trước khi chạy"]
    guard -->|"Hợp lệ"| ledger["Action ledger<br/>dòng dispatch"]
    ledger --> handle["Terminal handle<br/>ORCA_TERMINAL_HANDLE"]
    handle --> rolemap["Role-map<br/>.cache/role-map/&lt;handle&gt;.json"]
    rolemap --> start{"SessionStart tra role-map"}
    start -->|"Tìm thấy"| mark["Ghi session_id và role<br/>.cache/role-map-worker-sessions"]
    start -->|"Miss sau 5 giây"| failopen["Ghi miss, chạy chế độ main"]
```

### Ai ghi từng mắt xích?

- **Dòng `dispatch` trong action ledger và terminal handle.** Ngay sau `PostToolUse` của `orca orchestration worker-start`, `bank ledger-hook` đọc dòng `Read .../prompts/agents/<role>.md` trong spec, lấy `ORCA_TERMINAL_HANDLE` từ output của lệnh (hoặc gọi `orca orchestration worker-show` nếu output thiếu), rồi ghi dòng `dispatch` vào `work/<project>/ledger/<YYYY-MM>.jsonl`.
- **Mục role-map (`.cache/role-map/<handle>.json`).** Cùng lúc đó, `bank ledger-hook` ghi file `.cache/role-map/<handle>.json` cho handle vừa tạo. Agent không còn chạy `bank role-register` theo prompt; lệnh đó chỉ giữ lại để dùng tay khi cần.
- **Đánh dấu `session_id` (`.cache/role-map-worker-sessions`).** Khi worker mở session, hook `SessionStart` đọc `ORCA_TERMINAL_HANDLE`, tra `.cache/role-map/<handle>.json` và ghi cặp `<session_id>` cùng `<role>` vào `.cache/role-map-worker-sessions` cho mọi role đã đăng ký (kể cả `lead`). Từ đó `lead` giữ bộ context chính và vẫn ghi log, còn các worker role (`implementer`, `reviewer`, `researcher`, `thinker`, `dumbee`) dùng bộ context subagent và bỏ qua stub hoặc log.

### Chuỗi nối có thể đứt ở đâu?

- **Spec không có dòng role.** Guard `orca-worker-role` (`PreToolUse` trên `Bash`) chặn `orca orchestration worker-start` trước khi worker khởi động nếu spec thiếu dòng `prompts/agents/<role>.md` hợp lệ (trừ lệnh truyền `--task` hoặc `--retry-of` mà không gửi spec).
- **Miss role-map lúc `SessionStart`.** Nếu `.cache/role-map/<handle>.json` chưa tồn tại khi worker khởi động (ví dụ mở tay không đăng ký hoặc hook ghi trễ), hook chờ tối đa 5 giây (`BANK_ROLE_MAP_WAIT_MS` khi `ORCA_AGENT_LAUNCH` được đặt). Quá 5 giây mà vẫn chưa có, hook ghi miss vào `.cache/role-map-misses.jsonl`, chuyển về chế độ `main` và không ghi `session_id` vào `.cache/role-map-worker-sessions`.
- **Giới hạn hiện tại trên `agy`.** Adapter `agy` đã tách context cho Orca worker qua `context role` ở `SessionStart` (nhận `rules` và `skills`) và tự cộng thêm `role_map_wait_ms` vào timeout khi `ORCA_AGENT_LAUNCH` được đặt, nhưng không có `SubagentStart` nên subagent con (`invoke_subagent`) bị bỏ qua. Ngoài ra, sự kiện `PostToolUse` của `agy` không trả `tool_response`, nên các lệnh `worker-start` hoặc mở PR xuất phát từ `agy` không lấy được `dispatchId` hay số PR để ghi ledger hoặc role-map (`docs/spec/memory/adapters.md`).

## Nếu công việc bị gián đoạn

| Tình huống | Điều bạn có thể chờ |
|---|---|
| Worker cần quyết định của bạn | Session điều phối chuyển câu hỏi hoặc blocker cho bạn, rồi tiếp tục theo câu trả lời. |
| Worker báo lỗi | Session điều phối đọc lỗi và quyết định bước tiếp theo trong phạm vi được giao, hoặc báo bạn khi cần. |
| Worker dừng mà không báo xong | Orca có thể gửi escalation. Session điều phối kiểm tra trạng thái trước khi hướng dẫn tiếp, thử lại hoặc báo bạn. |
| Timeout hoặc trạng thái `unverifiable` | Chưa đủ bằng chứng để kết luận worker đã thoát. Session điều phối không tự thu hồi hay chạy lại chỉ vì im lặng. |
| Worker không khởi động được | Session điều phối đọc giai đoạn lỗi và hướng dẫn recovery trước khi thử tiếp. Sau ba lần khởi động thất bại trong cùng chuỗi retry, retry tự động bị chặn. |
| `agy` hết quota hoặc gặp lỗi đổi account | Theo playbook dự án, dispatcher chọn account đủ điều kiện, xác nhận account active và khởi động lại cùng đơn vị trên cùng worktree. Worker đang chạy giữ account cũ. |
| Review không đạt | Reviewer nêu vấn đề; implementation được sửa và review lại. Sau hai lần không đạt, playbook chuyển sang model escalation. |

## Kết quả được giữ ở đâu?

- **Backlog item** giữ trạng thái, Todo và comment của công việc kéo dài. Khi worker bắt đầu, dispatcher chuyển item sang `running`; sau khi PR được mở, chuyển sang `review`.
- **Worktree và branch** giữ thay đổi của item trong khi làm việc.
- **Session log** giữ bối cảnh và kết quả để tiếp tục hoặc bàn giao.
- **PR** là nơi xem thay đổi và review trước khi bạn quyết định merge.

Khi chờ bạn duyệt hoặc lựa chọn, dispatcher chuyển item sang `blocked` và ghi rõ điều đang chờ.
Sau merge, `backlog sync` đóng item theo protocol.
Xem thêm [Backlog và Kanban](backlog.md) để hiểu các làn và cách theo dõi mục.

## Xem tiến độ

- `orca orchestration worker-list` liệt kê worker và trạng thái.
- `bank backlog show <id>` xem item, Todo và tiến độ đã ghi.
- `bank backlog list` xem các item theo làn.
- Báo cáo PR cho biết đường dẫn PR, verdict, head SHA và session log.

Orca đánh thức session điều phối khi có thông báo; session không cần chạy vòng lặp để chờ.
Các lệnh Orca ở đây dùng executable `orca`; skill orchestration quy định cách chọn executable phù hợp với môi trường.

## Nguồn

- Điều kiện dùng Orca, giao tiếp, worker và an toàn: hướng dẫn của binary qua `orca skills get orchestration`.
- Task phụ thuộc: `orca skills get orchestration --reference references/coordinator-loop.md`.
- Worktree, review, quota và báo cáo: `prompts/pstack/orca.md`.
- Preset và điều phối CLI: `prompts/protocol/dispatch.md`; model: `prompts/pstack/models.md`.
- Chuỗi nối role-map, context theo role và guard chặn spec thiếu role: `docs/spec/memory/role-context.md`, `guards/global/orca-worker-role/GUARD.md`.
- Trạng thái backlog và quyền merge: `prompts/pstack/bank.md`, `prompts/protocol/kanban.md`.
- Vai trò: `prompts/agents/lead.md`, `prompts/agents/implementer.md`, `prompts/agents/reviewer.md`, `prompts/agents/researcher.md`.
