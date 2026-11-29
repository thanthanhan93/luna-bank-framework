# Hooks và vòng đời phiên

**Hook** là lệnh tự chạy khi CLI phát ra một sự kiện, chẳng hạn mở phiên hoặc gọi công cụ.
Hook đưa ngữ cảnh từ **bank**, kho lưu kiến thức và công việc, vào phiên AI.
Hook cũng chạy **guard**, tức bộ kiểm tra có thể nhắc hoặc chặn một hành động, và ghi dấu vết để [curate](curate.md) xử lý sau.

Sơ đồ dưới đây lấy Claude Code làm ví dụ.
Các nhánh khác của opencode và agy nằm ở [phần so sánh CLI](#khac-nhau-gi-giua-cac-cli).

```mermaid
flowchart TD
    A["Mở phiên<br/>Nạp context và khởi chạy việc nền"] --> B["Làm việc<br/>Gửi yêu cầu, gọi tool, tạo agent con"]
    B --> C{"Nén hội thoại?"}
    C -->|"Có"| D["Ghi stub và chuẩn bị context sau nén"]
    D --> B
    C -->|"Chưa"| B
    B --> E["Đóng phiên<br/>Ghi stub, đồng bộ bank"]
```

Bạn có thể thấy context được đưa vào agent, lời nhắc viết log, cảnh báo context lớn, hoặc lý do một hành động bị chặn.
Không phải việc nền nào cũng tạo thông báo trong phiên.

## Đầu phiên agent nhận gì?

**Context** là thông tin được đưa vào phiên để agent dùng khi làm việc.
Nội dung đầu phiên phụ thuộc CLI, loại phiên, công tắc context và dữ liệu bank hiện có.

```mermaid
flowchart TD
    A["SessionStart của Claude Code"] --> B{"Loại mở phiên"}
    B -->|"startup, clear, compact"| C["glossary + protocol"]
    B -->|"resume, fork"| D["Không nạp lại nhóm trên"]
    C --> E["rules + skills"]
    D --> E
    E --> F["Agent nhận các phần được bật<br/>và có dữ liệu"]
    A --> G["Việc nền: skills-sync, log-sweep,<br/>backlog sync, audit, curate-bg"]
```

Sơ đồ mô tả nhóm lệnh được đăng ký, không khẳng định thứ tự hoàn thành giữa các hook.
Với `resume` hoặc `fork`, các lệnh `glossary` và `protocol` không được gọi lại; trên opencode, adapter nạp `glossary`, `protocol`, `rules` và `skills` (chỉ adapter agy còn gọi thêm `index` ở `SessionStart`).

Các phần có ý nghĩa như sau.

- **`glossary`** giải thích thuật ngữ dùng trong bank.
- **`protocol`** hướng dẫn agent dùng bank và ghi lại công việc.
- **`rules`** chứa các quy tắc áp dụng cho dự án.
- **`index`** là mục lục các knowledge note của dự án và global, không phải toàn bộ nội dung note.
- **`skills`** là danh mục learned skill của dự án, gồm mô tả và đường dẫn để agent đọc khi cần.

Trên Claude Code, global rules được nạp qua `~/.claude/rules/bank`, không qua lệnh `context rules` mặc định.
Trên opencode và agy, adapter gọi `context rules --global` để đưa cả global rules vào context.
Ngoài nhóm context, `skills-sync` cập nhật liên kết skill, `log-sweep` tìm phiên cũ cần ghi bù, `backlog sync` đối chiếu backlog, còn `audit snapshot` và `curate-bg` kiểm tra điều kiện chạy nền.
Các lệnh được gọi không có nghĩa là mỗi việc nền đều thực sự chạy hoặc hoàn tất.

### Agent con và worker nhận gì?

**Subagent** là agent con do phiên hiện tại tạo.
Trên Claude Code, `SubagentStart` gửi project rules và danh mục project skills theo công tắc riêng của subagent, rồi chạy guard `subagent-start`.
Global rules của Claude Code đến qua liên kết rules của CLI.
Trên opencode, child session nhận nhóm subagent gồm cả global rules, project rules và project skills, cùng guard `subagent-start` một lần.
Trên agy, agent con `invoke_subagent` được nhận diện tại `SessionStart` và nhận nhóm subagent (global rules, project rules và project skills), không chạy việc nền hay guard `subagent-start`.

Orca có thể mở một **worker** ở phiên riêng để thực thi công việc.
Khi role map nhận diện worker, worker nhận nhóm rules và skills thay vì bộ context phiên chính, đồng thời bỏ các công việc như ghi stub và curate nền.
Role `lead` nhận context và các việc nền của phiên chính.
Nếu không tìm được role map, hệ thống có thể dùng chế độ `main`, nên phiên có thể nhận context đầy đủ hơn dự kiến.
Kiểm tra vai trò đang nhận diện bằng `node bin/bank.mjs context role`.

### Bật, tắt và kiểm tra context

`node bin/bank.mjs context status` cho biết nhóm nào đang bật hoặc tắt.
Dùng `node bin/bank.mjs context off <tên>` hoặc `node bin/bank.mjs context on <tên>` để đổi nhóm phiên chính.
Thêm `--subagent` để đổi công tắc riêng của agent con.
Nếu không đưa tên, lệnh đổi tất cả nhóm có thể chuyển trong phạm vi đã chọn.

Phiên chính chuyển được `rules`, `index` và `skills`.
Agent con chuyển được `rules` và `skills`.
`glossary` và `protocol` không có công tắc này.
Thay đổi áp dụng ở lần bắt đầu phiên, `/clear` hoặc `/compact` tiếp theo, hay lần tạo agent con tiếp theo.
Công tắc không tắt global rules của Claude Code hoặc global, framework và system skills trong thư mục skills của CLI.

## Giới hạn context được xử lý thế nào?

Có hai loại giới hạn, đo bằng đơn vị khác nhau:

- **Giới hạn đầu ra context:** tính theo ký tự hoặc dòng, áp dụng khi bank tạo từng phần của context đầu phiên.
- **Cảnh báo kích thước phiên:** tính theo token của hội thoại đang chạy, không liên quan đến tổng ký tự của các phần đầu phiên.

Các con số dưới đây là mặc định trong `config/defaults.json`; đổi bằng biến môi trường ghi tại đó.

### Khi tạo context đầu phiên

```mermaid
flowchart TD
    A["Tạo context đầu phiên"] --> B{"Phần nào quá lớn?"}
    B -->|"rules"| C["Giữ rule nguyên vẹn<br/>liệt kê đường dẫn rule còn lại"]
    B -->|"skills"| E["Bỏ bớt mục cuối<br/>ghi số mục chưa liệt kê"]
    B -->|"subagent Claude Code"| F["Nếu tổng chạm ngưỡng<br/>bỏ skills, giữ rules"]
```

| Phần | Ngưỡng mặc định | Khi chạm ngưỡng |
|---|---|---|
| `rules` | `20.000` ký tự | Không cắt giữa một rule; các rule không vừa được liệt kê bằng đường dẫn để agent đọc tiếp. |
| `rules --global` | Không dùng ngưỡng của `rules` | Không áp dụng. |
| `skills` | Cảnh báo ở `16.000` ký tự (`80%` của `20.000` trong `context.slice_max_chars`); không giới hạn số mục | Bỏ các mục cuối, kèm dòng báo số mục bị bỏ. |
| `index` | Không có | Không áp dụng; xem ghi chú dưới bảng. |
| Subagent Claude Code | `20.000` ký tự cho rules project và learned skills project cộng lại | Bỏ skills, chỉ gửi rules, báo qua stderr. |

Ngưỡng của `rules` không phải bảo đảm tuyệt đối: danh sách đường dẫn các rule còn lại vẫn chiếm chỗ.
Ngưỡng của subagent chỉ tính phần bank nạp: rules project và learned skills project.
Global rules của Claude Code và skills trong thư mục skills của CLI do Claude Code tự nạp, không qua ngưỡng này.

`index` không còn được nạp tự động ở đầu phiên (trừ adapter agy) và không có logic thu gọn hay giới hạn dòng.
`bank context index` trả về toàn bộ các mục, và `bank check` bỏ qua kiểm tra ngưỡng cho `index`.
Khi cần duyệt mục lục note, agent dùng `bank search --index` (xem `prompts/protocol/protocol.md`).

`bank check` cảnh báo khi tổng context đầu phiên lớn và kiểm tra kích thước các phần riêng, nhưng cảnh báo này không tự ngăn nạp context.
Xem kết quả bằng `node bin/bank.mjs check`.

### Khi phiên đang dài

Mặc định `context-check` cảnh báo ở `185.000` token và yêu cầu agent viết log, rồi đề nghị người dùng chạy `/handoff` và `/clear`.
Đây là ngưỡng cảnh báo cấu hình của bank, không phải giới hạn context của model.
Claude Code đọc lượng input và cache input của lần gọi model gần nhất trong transcript; nếu transcript chưa có hoặc không đọc được thì lượt kiểm tra đó không cảnh báo.
Trên Claude Code, `UserPromptSubmit` kiểm tra khi gửi yêu cầu, `PreCompact` cũng chạy `context-check`, còn `Stop` có điều kiện và dùng cờ để tránh cảnh báo lặp tại `Stop`.
Trên opencode, adapter lấy token từ bước gần nhất, kiểm tra khi lượt hoàn tất và giữ lời nhắc cho lần gọi context tiếp theo.

Mặc định sau mỗi `10` lượt người dùng được đếm, nếu dự án chưa có log thực được sửa từ khi bắt đầu đếm, agent nhận lời nhắc ghi log khi đã chốt quyết định hoặc hoàn thành việc.
Stub không thay cho log thực trong kiểm tra này.
Worker Orca được nhận diện bỏ qua `context-check`.

### Khi nén hội thoại

**Compaction** là việc CLI tóm tắt lịch sử hội thoại để giải phóng context.
Trước khi nén trên Claude Code, hook gọi `log-stub`, xóa cờ cảnh báo context cũ, ghi mốc nén và yêu cầu bản tóm tắt bỏ cảnh báo token trước nén.
Guard `pre-compact` cũng được gọi và có thể chặn theo cấu hình guard.
Sau nén, matcher `compact` đăng ký nạp lại các nhóm context đầu phiên.
Đặc tả adapter lưu ý hành vi host khi Claude Code tự nén vẫn cần live probe hiện tại trước khi dựa vào nó.

## Guard có thể làm gì?

**Guard** là bộ kiểm tra chạy tại một thời điểm trong phiên.
Guard có thể đưa hướng dẫn vào context hoặc chặn hành động kèm lý do.
Một lời nhắc không có nghĩa là hành động bị chặn.
Thời điểm gồm gửi prompt, trước tool, sau tool, tạo agent con và trước compaction, tùy CLI hỗ trợ.
Cách guard quyết định và các nhánh lỗi nằm ở trang [Guards](guards.md).

Các guard có sẵn trong framework gồm:

| Thời điểm | Guard | Điều bạn thấy |
|---|---|---|
| Trước tool `Bash` | `git-guard` | Chặn đổi branch tại main checkout. Chặn push branch có PR đã merge mà không có PR mở. |
| Trước tool `Bash` | `git-guard` khi tạo worktree | Nếu branch chưa gắn backlog item, chỉ nhắc, không chặn. |
| Trước tool `Agent` (Claude Code) | `agent-isolation` | Bỏ trường `isolation` trong các trường hợp đã nhận diện, để tránh worktree lồng nhau. |
| Sau tool thành công | các guard `after-tool` | Có thể đưa hướng dẫn tiếp theo vào context. |

Lệnh xem guard:

- `node bin/bank.mjs guard list` liệt kê guard và tín hiệu hoạt động.
- `node bin/bank.mjs guard show <id>` xem một guard.

Khi một guard hoặc adapter lỗi hay quá hạn, lần kiểm tra đó thường không chặn hành động.
Một guard khác vẫn có thể chặn.
Điều này không bảo đảm mọi lỗi hệ thống đều cho hành động đi tiếp: cấu hình `config/defaults.json` thiếu hoặc lỗi làm CLI exit 1, kể cả với hook (`docs/spec/memory/README.md`, mục `Code versus intent`).
Hook không thay quyền của người dùng bằng quyết định `allow`.

## Khi đóng phiên, bank lưu gì?

**Stub** là bản ghi có cấu trúc dựng từ transcript.
Stub giúp tìm lại phiên và cung cấp tín hiệu cho [curate](curate.md).
Stub không phải log do agent viết.

| Stub có | Stub không có |
|---|---|
| Lời người dùng đã lọc bí mật. | Câu trả lời của assistant. |
| Đường dẫn file, tool và lệnh bị từ chối. | |
| Tín hiệu lỗi. | |

```mermaid
flowchart TD
    A["Phiên kết thúc"] --> B["log-stub ghi stub"]
    B --> C["log-stub đóng dấu log thực<br/>closed, session, cwd"]
    C --> D["sync --bg đồng bộ bank ở nền"]
    X["Phiên bị dừng đột ngột"] -.-> S["Lần mở sau: log-sweep<br/>ghi bù phiên đủ điều kiện"]
```

Trên Claude Code, `SessionEnd` chạy theo thứ tự sau.

1. `log-stub` ghi stub. Stub có thể đã được cập nhật trước đó khi nén hội thoại.
2. `log-stub` đóng dấu log thực. Với log phiên ghi bằng `Write` hoặc `Edit`, nó thêm `closed:`, `session:` và `cwd:`. Log tìm thấy qua Bash hoặc heading không được thêm `closed:`.
3. `sync --bg` đồng bộ bank ở nền.

Đọc thêm về [memory bank](memory-bank.md).

### Khi phiên bị dừng đột ngột

Nếu tiến trình dừng trước sự kiện kết thúc, `log-sweep` ở lần mở sau có thể ghi bù phiên đủ điều kiện.
Mặc định sweep xét phiên trong `7` ngày gần đây, tối đa `20` phiên mỗi lần.
Phiên còn sống hoặc đã đóng không được xử lý lại.

### Khi nào không có stub?

- Thiếu bank hoặc không xác định được project.
- Phiên không có user text hợp lệ.
- Cwd nằm trong thư mục tạm trong khi bank không nằm ở đó.
- Phiên là worker được nhận diện.

## Khác nhau gì giữa các CLI?

| Chủ đề | Claude Code | opencode | agy |
|---|---|---|---|
| Đầu phiên | `SessionStart`; `resume` và `fork` chỉ gọi nhóm động | Context được gom và cache theo session; lỗi tra session dùng thư mục dự phòng và thử lại; lần gọi đó bỏ qua backlog sync, curate và audit | `SessionStart` nạp context; không chạy khi `--resume` |
| Agent con | `SubagentStart` nạp context và guard | Child nhận context rút gọn và guard ở lần context đầu | Không có `SubagentStart`; child được nhận diện tại `SessionStart` qua `lastUserInput` rỗng và transcript, nhận nhóm subagent (global rules, project rules, project skills), không chạy guard `subagent-start` hay việc nền, và chỉ chạy `ledger-hook` tại `Stop` |
| Prompt và tool | Guard ở prompt, trước và sau tool | Guard ở prompt, trước và sau tool; lỗi prompt block có thể không hiện lý do rõ ràng; prompt rỗng hoặc thiếu thì không chạy guard; verdict block của before-tool được cache và deny đặt qua `permission.evaluate` | Guard prompt chỉ ở `PreInvocation` số 0; không có kênh inject trước hoặc sau tool |
| Nén | Ghi stub, dọn cảnh báo, chạy guard trước nén | Xóa cache context và cảnh báo, ghi stub; không chạy guard `pre-compact` | Không có `PreCompact` |
| Kết thúc | `SessionEnd` ghi stub rồi sync | Ghi stub cuối lượt và nén; khi shutdown ghi stub kết thúc rồi sync | `Stop` gọi `log-stub` và sync; `Stop` không tương đương kết thúc tiến trình |

Dưới lệnh mở của Orca, agy có thể không nhận được context bank vì chờ role map quá thời gian của adapter.
Preset `cheap` mặc định giao implementer, reviewer, thinker và researcher cho agy, nên worker được giao có thể nhận bộ context đầy đủ của phiên chính hoặc không nhận gì (`docs/spec/memory/role-context.md`, mục Code versus intent).

Với agy, `Stop` có thể xảy ra cuối mỗi lượt tương tác khi tiến trình vẫn sống, và không xảy ra ở nhánh headless `denied_actions`.
Adapter dùng trạng thái sống của tiến trình để hỗ trợ xác định phiên đã kết thúc, thay vì coi mọi `Stop` là kết thúc phiên.
Adapter hiện có nhánh đọc transcript agy và gọi `log-stub` tại `Stop`; kết quả cụ thể vẫn phụ thuộc transcript và điều kiện ghi stub.
Chi tiết event và giới hạn của agy nằm trong `adapters/agy/README.md`.

## Khi thiếu context hoặc không thấy kết quả

- **Thiếu bank.** Các lệnh context hook thường không đưa nội dung bank vào phiên và phiên tiếp tục; `context rules` báo `NO_BANK` qua stderr.
- **Công tắc tắt.** `context status` cho biết phần nào bị tắt; bật lại và đợi lần nạp tương ứng.
- **Ngoài Git project.** Project rules và skills không có project để nạp; `index` vẫn có thể đưa phần global.
- **File không đọc được.** File bị bỏ qua và có thể có thông báo stderr; các file khác vẫn được xử lý.
- **Context sub báo lỗi.** Dòng `bank: context <sub> failed: <msg>` được đưa vào context thay cho nội dung của phần đó.
- **Role map không tìm thấy.** Phiên có thể rơi về `main`; dùng `context role` để kiểm tra vai trò hiện tại.
- **Việc nền không chạy hoặc lỗi.** Phiên vẫn tiếp tục; kiểm tra thông báo curate hoặc sync và chạy `bank check` để xem cảnh báo liên quan.

## Nguồn và phạm vi

`docs/spec/memory/README.md` sở hữu định nghĩa các phần context, log, stub và sync.
`docs/spec/memory/adapters.md` mô tả các event, nhánh lỗi và parity giữa CLI.
`docs/spec/memory/role-context.md` mô tả context theo vai trò.
Cấu hình event Claude Code nằm tại `hooks/hooks.json`, còn giá trị mặc định nằm tại `config/defaults.json`.
Hành vi thực tế phụ thuộc phiên bản CLI, cấu hình và dữ liệu bank; trang này không khẳng định mọi nhánh đã được live probe.
