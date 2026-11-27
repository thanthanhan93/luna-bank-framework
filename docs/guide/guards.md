# Guard kiểm tra hành vi như thế nào?

**Guard** là bộ kiểm tra chạy tại một sự kiện trong lúc agent làm việc.
Mỗi guard phục vụ một hành vi và kiểm tra dữ kiện liên quan đến hành vi đó.
Khi điều kiện khớp, guard có thể chặn hành động hoặc đưa hướng dẫn vào context của agent.
Guard không cấp quyền cho hành động.

```mermaid
flowchart TD
    A["CLI phát sự kiện"] --> B["Chọn guard global và của project"]
    B --> C{"Điều kiện có khớp?"}
    C -->|"Không"| D["Không kích hoạt guard"]
    C -->|"Có"| E["Chạy check nếu có"]
    E --> F{"Guard quyết định kích hoạt?"}
    F -->|"Không"| D
    F -->|"Có"| G["Chặn hoặc thêm context"]
```

**Bank** là kho lưu kiến thức và công việc dùng chung.
Guard trong bank nằm theo scope `global` hoặc tên project.
**Project** là tên checkout, dùng chung giữa các worktree của project đó.
Guard của project khác không chạy cho sự kiện hiện tại.

## Khi nào guard chạy và bạn thấy gì?

Một **hook** nhận sự kiện từ CLI và gọi guard ở những thời điểm được hỗ trợ.
Một guard khai báo một hoặc nhiều thời điểm nhưng chỉ có một effect, tức cách phản hồi khi kích hoạt.

| Thời điểm | Effect có thể khai báo | Kết quả |
|---|---|---|
| `prompt-submit` | `block` hoặc `inject` | Chặn prompt hoặc thêm context cho agent. |
| `before-tool` | `block` | Chặn lời gọi tool và đưa lý do. |
| `after-tool` | `inject` | Thêm context sau tool. |
| `pre-compact` | `block` | Chặn compaction, tức việc nén hội thoại. |
| `subagent-start` | `inject` | Thêm context khi agent con bắt đầu. |

`block` đưa lý do cho agent hoặc người dùng theo khả năng của CLI.
`inject` đưa thông điệp vào context của agent và không tự chặn hành động.
Nếu nhiều guard cùng kích hoạt, các thông điệp được gộp thành một phản hồi và có ID guard.
Nếu có cả `block` và `inject`, quyết định chặn được ưu tiên.
Mọi thông điệp vẫn được gộp vào phản hồi, thông điệp của guard `block` đứng trước.

Khả năng chuyển phản hồi khác nhau giữa các CLI.
Claude Code đăng ký cả năm thời điểm trên.
opencode không chạy guard `pre-compact` và lý do chặn `prompt-submit` có thể không hiện cho người dùng.
agy không chạy guard `pre-compact` hoặc `subagent-start`.
Trên agy, guard `after-tool` vẫn chạy sau tool thành công và có thể ghi tín hiệu, nhưng context của guard không được đưa vào agent.
Khả năng chặn khi Claude Code tự động compact và danh tính agent con cần được kiểm tra live trước khi dựa vào chúng.
Xem thêm [hooks và vòng đời phiên](hooks.md).

## Guard quyết định dựa trên gì?

Mỗi guard là một thư mục `guards/<scope>/<id>/` trong bank, gồm các phần sau.

| Phần | Vai trò |
|---|---|
| `GUARD.md` | Khai báo: hành vi cần giữ, thời điểm, effect, điều kiện `match-*`, nguồn làm chứng và thông điệp gửi khi kích hoạt. |
| `check.mjs` (tùy chọn) | Kiểm tra bằng code. Đọc sự kiện và trạng thái riêng của guard để quyết định có kích hoạt hay không. Chạy trong process riêng, stdout và stderr bị bỏ, bị giới hạn ở 75% của `guard_dispatch_ms` (mặc định 4s thì 3s); `detail` bị cắt ở 200 ký tự và không mang giá trị của fact. Guard cần đếm hoặc nhớ giữ file trong `ctx.state.dir`. |
| `fixtures/` (tùy chọn) | Các sự kiện mẫu để kiểm tra guard kích hoạt hoặc bỏ qua đúng như dự kiến. |

Khi một sự kiện đến, guard quyết định theo thứ tự này.

1. **Thời điểm.** Guard chỉ được xét ở thời điểm nó khai báo, ví dụ `before-tool`.
2. **Điều kiện `match-*`.** Các điều kiện lọc sự kiện theo tool, path, command hoặc content.
   Nếu guard có nhiều điều kiện `match-*`, tất cả phải khớp.
   Nếu một điều kiện không khớp, `check.mjs` không chạy và guard không kích hoạt.
3. **`check.mjs`.** Nếu guard có file này, kết quả của nó quyết định guard có kích hoạt hay không.
4. **Effect.** Khi kích hoạt, guard chặn hành động hoặc thêm context, theo effect đã khai báo.

Guard có thể chỉ dùng `match-*`, chỉ dùng `check.mjs`, hoặc dùng cả hai.

**Witness** là căn cứ cho việc tạo guard: lệnh của người dùng, hoặc dòng `Lessons:` hay `Failures:` có trích lời người dùng.
Witness giải thích vì sao guard tồn tại và không ảnh hưởng đến lúc guard kích hoạt.

`bank check` kiểm tra khai báo và fixture.
Mỗi guard cần ít nhất một fixture `fire` và một fixture `pass`.
`bank check` chỉ báo lỗi để bạn sửa, không tự sửa guard.
Cách viết guard nằm trong `prompts/protocol/guard.md`.

## Khi kiểm tra lỗi thì sao?

Guard **fail open** khi không thể đưa ra quyết định: guard bị lỗi đó không chặn hành động.
Các guard khác trong cùng sự kiện vẫn chạy và vẫn có thể chặn.

### Khi một guard lỗi

Dispatcher ghi một tín hiệu lỗi và bỏ qua guard đó.

| Nguyên nhân | Điều xảy ra thêm |
|---|---|
| File khai báo không đọc được. | Chỉ guard đó bị bỏ qua. |
| Effect không có trong danh sách hợp lệ. | Chỉ guard đó bị bỏ qua. |
| Cặp thời điểm và effect không hợp lệ. | Chỉ guard đó bị bỏ qua. Lỗi này không tạo thông báo cho người dùng. |
| Biểu thức match không hợp lệ. | Chỉ guard đó bị bỏ qua. |
| `check.mjs` lỗi hoặc thoát mà không trả kết quả hợp lệ. | Chỉ guard đó bị bỏ qua. |
| `check.mjs` quá hạn. | Check bị dừng; trạng thái riêng của nó có thể chỉ ghi dở. |
| Không tạo được thư mục state. | Dispatcher ghi chẩn đoán và vẫn chạy check với đường dẫn state rỗng. |

### Khi cả lượt kiểm tra gặp vấn đề

| Tình huống | Điều xảy ra |
|---|---|
| Event JSON thiếu hoặc sai, hoặc thời điểm hay CLI không được hỗ trợ. | `bank guard run` thoát `0` im lặng và không ghi gì. |
| Hết thời gian xử lý chung. | Các quyết định đã có vẫn được trả về; guard chưa quyết định không chặn. |
| Adapter không chuyển được phản hồi. | Hành động có thể tiếp tục dù guard đã quyết định. |
| Worker Orca cấp trên, trên opencode. | Guard muốn miễn worker nhận sự kiện có `top_level_worker` là `true`, nên guard có thể không kích hoạt trên worker. |

### Người dùng có được báo không?

Lỗi đầu tiên trong phiên có thể tạo một thông báo cho người dùng, trừ lỗi cặp thời điểm và effect không hợp lệ.
Việc thông báo có hiện ra hay không tùy adapter của CLI.

- **Phản hồi không được ghi ra.** Thông báo chưa bị tính là đã gửi, nên lần sau có thể hiện lại.
- **Phản hồi mất sau khi đã ghi ra.** Hành động tiếp tục và thông báo không lặp lại.

### Khi nào không fail open?

Không phải mọi lỗi hệ thống đều được bảo đảm fail open.
Cấu hình mặc định thiếu hoặc lỗi có thể khiến CLI thoát khác không.

## Xem guard và dấu vết ở đâu?

Dùng `bank guard list` để xem hành vi, effect, số tín hiệu và ngày kích hoạt gần nhất của các guard.
Dùng `bank guard show <id>` để xem khai báo, thông điệp, witness, fixture và tín hiệu của một guard.
Nếu ID trùng giữa các scope, thêm `--scope <scope>` để chọn guard cần xem.
Giao diện `bank ui` cũng có trang Guards.

Dispatcher ghi tín hiệu cục bộ về lần chạy, lần kích hoạt và lỗi theo project và phiên.
Nếu có guard được khai báo, sự kiện đầu tiên được chuyển đến dispatcher trong phiên còn ghi một heartbeat, kể cả khi không guard nào nhắm tới sự kiện đó.
`bank check` có thể cảnh báo khi phiên đủ điều kiện thiếu heartbeat, nhưng cảnh báo không phân biệt được thiếu plugin với việc không có sự kiện được chuyển tới dispatcher.
Số tín hiệu không phải số đếm tuyệt đối: nơi lưu có thể không ghi được, hoặc tín hiệu đến sau thời hạn xử lý bị loại.
Tín hiệu cũ hơn `windows.signal_days` ngày bị xóa khi phiên mới tạo file tín hiệu.

Nguồn quy định behavior là đặc tả guard `docs/spec/memory/guards.md` và `prompts/protocol/guard.md`.
