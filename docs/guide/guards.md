# Guard kiểm tra hành vi như thế nào?

!!! abstract "Tóm tắt trong 10 giây"
    **Guard** là bộ kiểm tra chạy tại các sự kiện trong phiên làm việc của agent để giữ một hành vi cụ thể bằng cách chặn (`block`) hoặc thêm hướng dẫn (`inject`).
    Mỗi guard quyết định theo thứ tự: đúng thời điểm, khớp điều kiện `match-*`, và chạy `check.mjs` (nếu có); khi gặp lỗi, guard **fail open** để không làm kẹt phiên.
    Nguồn chính thức: `docs/spec/memory/guards.md` và `prompts/protocol/guard.md`.

## Các thành phần chính

<div class="grid cards" markdown>

-   :material-shield-check-outline:{ .lg } **Guard là gì & phạm vi**

    ---

    Mỗi guard phục vụ một hành vi, kiểm tra dữ kiện liên quan và không cấp quyền cho hành động.
    Guard nằm theo scope `global` hoặc tên **project** (tên checkout dùng chung giữa các worktree); guard của project khác không chạy.

-   :material-filter-outline:{ .lg } **Ba điều kiện kích hoạt**

    ---

    Guard chỉ kích hoạt khi thỏa cả ba lớp lọc: đúng thời điểm (`event`), khớp mọi khóa `match-*` đã khai báo, và `check.mjs` trả về kích hoạt (nếu có).
    Guard có thể chỉ dùng `match-*`, chỉ dùng `check.mjs`, hoặc kết hợp cả hai.

-   :material-bell-alert-outline:{ .lg } **Cách phản hồi (`block` & `inject`)**

    ---

    Mỗi guard khai báo một hoặc nhiều thời điểm nhưng chỉ có một **effect**: `block` (chặn và đưa lý do) hoặc `inject` (thêm context).
    Khi nhiều guard cùng kích hoạt, thông điệp được gộp kèm ID guard và `block` luôn được ưu tiên.

-   :material-folder-cog-outline:{ .lg } **Cấu trúc thư mục guard**

    ---

    Mỗi guard là thư mục `guards/<scope>/<id>/` trong repo framework, gồm `GUARD.md` (bắt buộc), `check.mjs` (tùy chọn) và `fixtures/` (tùy chọn).
    Tạo và sửa guard trong repo dưới `guards/`, chạy `bank setup` để chép vào bank rồi chạy `bank check`; không sửa bản trong bank. `bank guard list|show` chỉ dùng để đọc.

</div>

## Guard quyết định và kích hoạt thế nào?

```mermaid
flowchart TD
    A["CLI phát sự kiện"]:::cli --> B["Chọn guard global và của project"]:::dispatch
    B --> C{"1. Đúng thời điểm event?"}:::decision
    C -->|"Không"| D["Không kích hoạt guard"]:::skip
    C -->|"Có"| E{"2. Khớp mọi điều kiện match-*?"}:::decision
    E -->|"Không"| D
    E -->|"Có"| F["3. Chạy check.mjs nếu có"]:::check
    F --> G{"Guard quyết định kích hoạt?"}:::decision
    G -->|"Không"| D
    G -->|"Có"| H["4. Thực thi effect: block hoặc inject"]:::fire
```

Khi một sự kiện đến, dispatcher xét từng guard thuộc `global` và project hiện tại theo đúng bốn bước trên.

1. **Thời điểm.** Guard chỉ được xét ở thời điểm nó khai báo, ví dụ `before-tool`.
2. **Điều kiện `match-*`.** Các điều kiện lọc sự kiện theo tool (`match-tool`), path (`match-path`), command (`match-command`) hoặc content (`match-content`).
   Nếu guard có nhiều điều kiện `match-*`, tất cả phải khớp (phép AND); một danh sách bên trong cùng một khóa khớp theo bất kỳ phần tử nào.
   Nếu một điều kiện không khớp, `check.mjs` không chạy và guard không kích hoạt.
3. **`check.mjs`.** Nếu guard có file này, kết quả của nó quyết định guard có kích hoạt hay không.
4. **Effect.** Khi kích hoạt, guard chặn hành động hoặc thêm context, theo effect đã khai báo.

**Witness** (`source:`) là căn cứ cho việc tạo guard: lệnh của người dùng, hoặc dòng `Lessons:` hay `Failures:` có trích lời người dùng.
Witness giải thích vì sao guard tồn tại và không ảnh hưởng đến lúc guard kích hoạt.

`bank check` kiểm tra khai báo và fixture, yêu cầu mỗi guard có ít nhất một fixture `fire` và một fixture `pass`.
`bank check` chỉ báo lỗi để bạn sửa, không tự sửa guard; quy cách viết guard nằm trong `prompts/protocol/guard.md`.

??? info "Chi tiết các file trong `guards/<scope>/<id>/`"
    | Phần | Vai trò |
    |---|---|
    | `GUARD.md` | Khai báo: hành vi cần giữ (`behaviour`), thời điểm (`event`), `effect`, điều kiện `match-*`, `fact`, `source` (witness) và thông điệp gửi khi kích hoạt. |
    | `check.mjs` (tùy chọn) | Kiểm tra bằng code. Đọc sự kiện và trạng thái riêng của guard để quyết định có kích hoạt hay không. Chạy trong process riêng, stdout và stderr bị bỏ, bị giới hạn ở 75% của `guard_dispatch_ms` (mặc định 4s thì 3s); `detail` có thể mang giá trị của fact (một số đếm, một đường dẫn) và bị cắt ở 200 ký tự. Guard cần đếm hoặc nhớ giữ file trong `ctx.state.dir`. |
    | `fixtures/` (tùy chọn) | Các sự kiện mẫu dạng JSON để kiểm tra guard kích hoạt (`fire`) hoặc bỏ qua (`pass`) đúng như dự kiến. |

## Ví dụ: vòng đời một guard chặn lệnh nguy hiểm

=== "1. Khai báo `GUARD.md`"

    Trong repo framework, tạo `guards/global/no-force-push/GUARD.md` với frontmatter khai báo thời điểm, effect và điều kiện `match-*`, còn phần thân là thông điệp gửi cho agent: <!-- example-path -->

    ```markdown
    ---
    id: no-force-push
    behaviour: Never force push to main
    fact: git_command
    source: user 2026-10-01 "never force push"
    created: 2026-10-01
    event: before-tool
    effect: block
    match-tool: Bash
    match-command: git\s+push\s+.*(--force|-f)
    ---
    Blocked: force push is not allowed.
    ```

=== "2. Thêm `check.mjs` (tùy chọn)"

    Nếu cần kiểm tra logic phức tạp hơn regex hoặc cần đếm trạng thái trong `ctx.state.dir`, thêm `check.mjs` cạnh `GUARD.md` (chỉ dùng `node:` builtins):

    ```js
    export default (event, ctx) => {
      const cmd = event?.tool_input?.command || '';
      return { fire: /\bmain\b/.test(cmd), detail: 'targets main branch' };
    };
    ```

=== "3. Tạo fixture `fire` & `pass`"

    Tạo ít nhất một mẫu `fire` và một mẫu `pass` trong `fixtures/` để `bank check` xác nhận guard hoạt động đúng:

    ```json
    {
      "expect": "fire",
      "event": { "tool_name": "Bash", "tool_input": { "command": "git push --force origin main" } }
    }
    ```

=== "4. Chép vào bank và kiểm tra bằng `bank check`"

    Chạy `bank setup` để chép guard từ repo vào bank, rồi chạy `bank check` để kiểm tra frontmatter, cặp `(event, effect)` và chạy thử các fixture trong thư mục tạm:

    ```sh
    node bin/bank.mjs setup
    node bin/bank.mjs check
    ```

=== "5. Kích hoạt khi sự kiện đến"

    Khi agent gọi `Bash` với lệnh khớp, hook gửi sự kiện tới `bank guard run`; dispatcher chạy guard, nhận kết quả `block` và trả lý do kèm `detail` từ `check.mjs` để chặn tool call:

    ```text
    no-force-push: Blocked: force push is not allowed.
    targets main branch
    ```

## Khi nào guard chạy và bạn thấy gì?

Một **hook** nhận sự kiện từ CLI và gọi guard ở những thời điểm được hỗ trợ.
Chỉ hook `guard run <moment>` đọc và chạy guard; `git-guard`, `agent-isolation` và các hook khác là code của framework, không hiện trong `bank guard list` (xem [Hooks](hooks.md)).
Một guard khai báo một hoặc nhiều thời điểm nhưng chỉ có một effect, tức cách phản hồi khi kích hoạt.

| Thời điểm | Effect có thể khai báo | Kết quả |
|---|---|---|
| `prompt-submit` | `block` hoặc `inject` | Chặn prompt hoặc thêm context cho agent. |
| `before-tool` | `block` | Chặn lời gọi tool và đưa lý do. |
| `after-tool` | `inject` | Thêm context sau tool. |
| `pre-compact` | `block` | Chặn compaction, tức việc nén hội thoại. |
| `subagent-start` | `inject` | Thêm context khi agent con bắt đầu. |

`block` đưa lý do cho agent hoặc người dùng theo khả năng của CLI; `inject` đưa thông điệp vào context của agent và không tự chặn hành động.
Nếu nhiều guard cùng kích hoạt, các thông điệp được gộp thành một phản hồi có ID guard và phản hồi không bao giờ là `allow`.
Nếu có cả `block` và `inject`, quyết định chặn được ưu tiên; mọi thông điệp vẫn được gộp vào phản hồi với thông điệp của guard `block` đứng trước.

Khả năng chuyển phản hồi khác nhau giữa các CLI (xem thêm [hooks và vòng đời phiên](hooks.md)):

- **Claude Code** đăng ký cả năm thời điểm trên.
- **opencode** không chạy guard `pre-compact`, và lý do chặn `prompt-submit` có thể không hiện cho người dùng.
- **agy** không chạy guard `pre-compact` hoặc `subagent-start`; guard `after-tool` vẫn chạy sau tool thành công và ghi tín hiệu, nhưng context của guard không được đưa vào agent.

!!! warning "Kiểm tra live trước khi dựa vào auto-compact và danh tính subagent"
    Khả năng chặn khi Claude Code tự động compact và danh tính agent con cần được kiểm tra live trước khi dựa vào chúng.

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

!!! danger "Khi nào không fail open?"
    Không phải mọi lỗi hệ thống đều được bảo đảm fail open.
    Cấu hình mặc định thiếu hoặc lỗi có thể khiến CLI thoát khác không.

## Xem guard và dấu vết ở đâu?

- Dùng `bank guard list` để xem hành vi, effect, số tín hiệu và ngày kích hoạt gần nhất của các guard.
- Dùng `bank guard show <id>` để xem khai báo, thông điệp, witness, fixture và tín hiệu của một guard (thêm `--scope <scope>` nếu ID trùng giữa các scope).
- Giao diện `bank ui` cũng có trang **Guards**.

!!! tip "Tín hiệu cục bộ, heartbeat và chu kỳ dọn dẹp"
    Dispatcher ghi tín hiệu cục bộ về lần chạy, lần kích hoạt và lỗi theo project và phiên.
    Nếu có guard được khai báo, sự kiện đầu tiên được chuyển đến dispatcher trong phiên còn ghi một heartbeat, kể cả khi không guard nào nhắm tới sự kiện đó.
    `bank check` có thể cảnh báo khi phiên đủ điều kiện thiếu heartbeat, nhưng cảnh báo không phân biệt được thiếu plugin với việc không có sự kiện được chuyển tới dispatcher.
    Số tín hiệu không phải số đếm tuyệt đối vì nơi lưu có thể không ghi được hoặc tín hiệu đến sau thời hạn xử lý bị loại; tín hiệu cũ hơn `windows.signal_days` ngày bị xóa khi phiên mới tạo file tín hiệu.

## Thuật ngữ

Guard
:   Bộ kiểm tra chạy tại một sự kiện hook để bảo vệ một hành vi bằng cách chặn (`block`) hoặc thêm hướng dẫn (`inject`).

Effect
:   Cách phản hồi duy nhất mà một guard khai báo (`block` hoặc `inject`).

Witness
:   Căn cứ tạo guard ghi trong `source:` (lệnh người dùng hoặc trích lời trong `Lessons:` / `Failures:`), chỉ giải thích lý do tồn tại và không ảnh hưởng lúc chạy.

Fail open
:   Cơ chế bỏ qua guard đang lỗi để hành động không bị chặn nhầm, trong khi các guard hợp lệ khác trên cùng sự kiện vẫn chạy.

Heartbeat
:   Tín hiệu ghi nhận ở sự kiện đầu tiên đi tới dispatcher trong một phiên khi có guard được khai báo.

## Nguồn

- Đặc tả hành vi guard: `docs/spec/memory/guards.md`.
- Quy cách viết và quản lý guard: `prompts/protocol/guard.md`.
