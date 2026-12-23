# Orchestration và Orca

!!! abstract "Tóm tắt trong 10 giây"
    Orchestration chia công việc cho các agent qua **Orca**, luân chuyển thông điệp bằng hộp thư bất đồng bộ và gom kết quả về một bot dự án (hoặc session điều phối).
    Mỗi lần giao việc đi qua **worktree riêng**, **chuỗi nối role-map** và **review độc lập** trước khi mở PR để bạn duyệt merge từng cái một.
    Nguồn chính thức: `prompts/protocol/dispatch.md`, `prompts/bots/bot.md`, `prompts/commands/lead/SKILL.md`, `docs/spec/memory/role-context.md` và `docs/spec/orchestrate/README.md`.

## Các thành phần chính

<div class="grid cards" markdown>

-   :material-account-tie:{ .lg } **Bạn & Bot dự án (`prompts/bots/bot.md`)**

    ---

    Bạn trao đổi mục tiêu, chốt ticket và duyệt riêng từng PR trước khi merge.
    Bot dự án (render từ `prompts/bots/bot.md` và `bank-bot.json` gồm tên, danh sách repo và preset) thảo luận, viết ticket một repo mỗi ticket, mở một lead cho mỗi ticket trong terminal và kiểm tra PR, review verdict cùng session log trước khi báo bạn.

-   :material-identifier:{ .lg } **Run, Task & Dispatch ID**

    ---

    Một **run** là một lượt điều phối; bên trong gồm các **task** (đơn vị việc) và mỗi lần giao task là một **dispatch** (`dispatchId`).
    Một task có thể được giao lại nhiều lần nên `taskId` và `dispatchId` không phải lúc nào cũng là một-một.

-   :material-email-outline:{ .lg } **Hộp thư Orca (`check`, `ask`, `send`)**

    ---

    Worker đọc tin qua `check`, hỏi khi vướng qua `ask` (kết thúc lượt chờ đánh thức) và chốt việc đúng một lần bằng `worker_done`.
    Bên điều phối (bot dự án hoặc coordinator) không chạy vòng lặp chờ; Orca tự đánh thức khi có thông báo mới.

-   :material-source-branch:{ .lg } **Item lead (`/lead`)**

    ---

    Mỗi backlog item có một **lead** chạy trọn vòng trong worktree `.worktrees/<id>`, chia unit và thuê `implementer`, `reviewer`, `researcher` dưới dạng **subagent ngay trong session** (không mở Orca worker con).
    Lead chạy qua `poteto-mode`, tự chạy kiểm tra, mở PR (không merge) rồi gửi `worker_done` về bên điều phối.

-   :material-folder-multiple-outline:{ .lg } **Worktree & Backlog item**

    ---

    Mỗi item có một nhánh và worktree độc quyền `.worktrees/<id>` tách từ `origin/main`, gắn với item qua `bank backlog claim`.
    Backlog item giữ trạng thái (`ready`, `running`, `review`, `blocked`, `done`), Todo và comment `DEFAULT:`.

-   :material-robot-outline:{ .lg } **Worker & Reviewer**

    ---

    Worker (`implementer`, `researcher`, `thinker`) thực thi task và báo kết quả hoặc lỗi.
    Reviewer luôn độc lập với người viết; khi cần làm rõ `Intent` kiểm tra được đúng/sai trước khi giao lead, bot dự án (`prompts/bots/bot.md`) thảo luận với bạn và viết ticket (hoặc gọi `researcher`, `thinker`, `reviewer` để đọc sâu).

</div>

Không phải công việc nào cũng đi qua Orca: việc chọn giữa Orca worker, subagent trong session hay bàn giao workspace phụ thuộc vào yêu cầu và phạm vi file.

| Tình huống | Hình thức chạy | Kết quả trả về |
|---|---|---|
| Bạn yêu cầu dùng Orca hoặc một agent/CLI cụ thể | Orca worker | Trả về bot hoặc coordinator để đọc và kiểm tra bằng chứng |
| Chia thay đổi chạy song song giữa nhiều agent, worktree hoặc branch | Orca worker (mỗi phần một worktree riêng) | Gom về nhánh item hoặc bên điều phối |
| Tìm kiếm, đọc hoặc nghiên cứu trong workspace hiện tại (cùng CLI) | Subagent trong session (`no-comments`, `/thermos` luôn trong session) | Trả trực tiếp trong session |
| Chỉ muốn bàn giao sang chat khác và không cần kết quả gửi lại | Bàn giao workspace (handoff) | Không chờ `worker_done` |

## Công việc được giao và quay về thế nào?

Bên điều phối chỉ khởi động worker sau khi `orca orchestration run-create` thành công.
Các task độc lập chạy song song, còn task phụ thuộc chờ việc trước hoàn thành để Orca báo sẵn sàng.
Trước khi báo xong hoặc mở PR, mọi thay đổi của `implementer` phải qua **reviewer độc lập** kiểm tra trên khoảng commit SHA đã resolve (`<base-sha>..<head-sha>`).

```mermaid
flowchart TD
    O["Bạn<br/>Giao mục tiêu & duyệt PR"]:::owner --> D["Bên điều phối<br/>run-create & chọn effort"]:::dispatcher
    D --> W["Worker (implementer / researcher)<br/>Thực hiện unit trong worktree"]:::worker
    W -->|"Cần quyết định"| A["Hỏi (ask) & kết thúc lượt"]:::dispatcher
    A -->|"Trong thẩm quyền"| D
    A -->|"Ngoài thẩm quyền"| O
    W -->|"Nghiên cứu / tra cứu"| RPT["Báo kết quả & bằng chứng"]:::dispatcher
    W -->|"Thay đổi code"| REV["Reviewer độc lập<br/>Kiểm tra SHA range"]:::reviewer
    REV -->|"CHANGES / REJECT (lần 1)"| W
    REV -->|"Fail review 2 lần"| ESC["Escalation model<br/>(models.md escalation row)"]:::worker
    ESC --> REV
    REV -->|"APPROVE"| RPT
    RPT --> O
```

Trong lúc chạy, bạn chỉ nhận báo cáo ở 5 mốc chính: **Giao việc** (chia task và vai trò), **Cần quyết định** (chỉ khi vượt thẩm quyền đã giao), **Review** (kết quả kiểm tra độc lập), **Kết quả** (bằng chứng, PR URL, verdict, head SHA, session log) và **Merge** (duyệt riêng từng PR).

=== "1. Tạo worktree & claim"

    Bên điều phối chạy một lệnh từ main checkout của repo; lệnh tự `git fetch`, tạo `.worktrees/<id>` trên nhánh `<id>` từ `origin/<default-branch>`, claim, giao agent và chuyển `running`, rồi in đường dẫn worktree tuyệt đối:

    ```sh
    bank backlog start <id> --assignee <agent>
    ```

    Item không có `key:` dùng `<id>` cho cả nhánh và tên worktree.

=== "2. Tạo run & worker-start"

    Bên điều phối tạo run trước, xác nhận thành công rồi mới gọi `orca orchestration worker-start` cho từng unit với đường dẫn `<worker-md>` và `<role-md>` có thật trên đĩa.
    Effort được chọn theo từng unit (bắt đầu từ `medium`) và ghi một comment `DEFAULT:` lên backlog item.

=== "3. Thực hiện & review"

    `implementer` viết test và code trên worktree được giao.
    Reviewer độc lập nhận `<base-sha>..<head-sha>` (không dùng tên branch) và trả `VERDICT: APPROVE`, `CHANGES` (sửa trong hướng đã chọn) hoặc `REJECT` (hướng đi không đạt mục tiêu).
    Nếu một unit fail review hai lần, playbook chuyển `implementer` sang dòng `escalation` của `prompts/pstack/models.md` theo CLI của implementer (claude: `opus`, opencode: `jet-general/claude-opus-5-6`, agy: `gemini-4-neon` mức `high`).

=== "4. Kiểm tra & báo cáo"

    Muốn biết chính xác agent hay model nào đã chạy một unit, bên điều phối đọc `worker.startOptions.launch.effective` (`agent`, `model`, `effort`) từ `orca orchestration worker-show --dispatch <id> --full --json`, vì `worker-list` bỏ trống `model` cho dispatch `agy`.
    Báo cáo cuối tổng hợp các PR sẵn sàng merge, các comment `DEFAULT:` và bằng chứng đã kiểm.

??? info "Cách chọn CLI, preset, model, effort và đổi account `agy` khi hết quota"
    **Chọn CLI (`prompts/protocol/dispatch.md` `Presets`):**

    Một CLI chạy trọn một lượt lead: lead và mọi helper dùng chung CLI đó, và một lượt lead mới trên cùng ticket có thể dùng preset khác.
    `Presets` chỉ chọn CLI khi bot mở `lead` hoặc thuê `researcher` trước khi ticket có lead, hoặc khi bạn nêu đích danh CLI/model (`provider/model` chạy trên `opencode`).

    | Preset | lead | implementer | reviewer | researcher |
    |---|---|---|---|---|
    | `cheap` (mặc định) | agy | agy | agy | claude |
    | `company` | opencode | opencode | opencode | opencode |
    | `claude-only` | claude | claude | claude | claude |

    - `cheap` (mặc định): dự án cá nhân.
    - `company`: dự án công ty.
    - `claude-only`: khi chủ yêu cầu.

    Preset là hướng dẫn mềm cho playbook Orca, không có code ép.

    **Bảng model mặc định (`prompts/pstack/models.md`):**

    | Vai | claude | opencode | agy |
    |---|---|---|---|
    | Implementer: feature, refactoring | sonnet | `jet-general/deepseek-v4p1-flash-1214` | `gemini-helium` |
    | Implementer: bug-fix | sonnet | `jet-general/deepseek-v4p1-flash-1214` | `gemini-helium` |
    | Implementer: perf-issue | opus | `jet-general/deepseek-v4p1-flash-1214` | `gemini-helium` |
    | Reviewer | opus | `jet-general/gpt-6.1-terra` | `gemini-4-neon` |
    | Lead | `role-lead` | `jet-general/deepseek-v4p1-flash-1214` | `gemini-helium` |
    | Escalation (fail review 2 lần) | `opus` | `jet-general/claude-opus-5-6` | `gemini-4-neon` (mức `high`) |

    Effort mặc định là `medium` (riêng `opencode` là `high`, truyền `provider/model#high`) và chỉ là mức khởi điểm: bot (cho lead) và lead (cho helper) chọn mức khác theo độ phức tạp; trên `agy`, subagent gọi trong session luôn phải nêu đích danh model (tên hiển thị từ `agy models`) vì bỏ trống `Model` sẽ kế thừa model của lead.
    Model bạn nêu thắng bảng mặc định; effort không bao giờ vượt đỉnh thang effort của CLI đích.

    - `claude`: `--agent claude --model <model> --effort <level>` (thang: `low`, `medium`, `high`, `xhigh`, `max`).
    - `opencode`: `--agent opencode --model <provider/model#high>` (không `--effort`; `#high` là effort mặc định, mức khởi điểm; thang qua `#variant`: `low`, `high`, `max`).
    - `agy`: `--agent antigravity --model <base>-<level>` (`agy models` liệt kê id đầy đủ; thang: `low`, `medium`, `high`, `xhigh`).

    **Đổi account `agy` khi hết quota hoặc lỗi đổi account (`prompts/bots/bot.md`):**

    Chỉ bên điều phối (bot/coordinator) mới đổi account `agy` (`orca account select` áp dụng toàn host và dùng chung cho mọi lead). Lead gặp quota commit và đăng `HANDOFF:` nếu còn làm việc được, rồi gửi `ask` tới bên điều phối và chờ; lead do bạn tự gọi thì báo cho bạn thay vì tự đổi.

    1. **Bên điều phối:** chạy `orca account list --json`, kiểm tra `session.usedPercent` (5 giờ) và `weekly.usedPercent`.
    2. **Bên điều phối:** chọn account có mức 5 giờ thấp nhất, mức tuần dưới 90 và khác account vừa chạm giới hạn.
    3. **Bên điều phối:** chạy `orca account select --agent antigravity --account <id>`, rồi list lại để xác nhận `activeAccountId`.
    4. **Bên điều phối:** ghi một comment item `DEFAULT: switched agy account ...`, xác nhận lead cũ đã dừng, rồi mở lead mới cùng preset trong cùng worktree (hỏi bạn trước nếu đổi sang preset khác; comment lý do và preset trên ticket).
    5. **Worker đang chạy:** giữ account cũ.

!!! danger "Không `worker-start` khi `run-create` lỗi và không dùng `send` cho việc nối tiếp trên Claude"
    Nếu `orca orchestration run-create` thất bại mà vẫn gọi `worker-start`, hệ thống sẽ sinh worker trùng lặp.
    Ngoài ra, với việc theo sau trên worktree có sẵn (như merge `main`, chạy lại check), hãy khởi động một `implementer` mới dưới dạng subagent (lead và các helper dùng chung một CLI, theo `prompts/protocol/dispatch.md` `Presets`) thay vì dùng `orca orchestration send` trên dispatch Claude, vì `send` mở lại session Claude cũ và không nhận cờ model.

## Worker gửi mail gì và khi nào?

Worker giao tiếp với bên điều phối qua hộp thư Orca gắn với `taskId` và `dispatchId` của lượt chạy.
Bên điều phối chỉ nhận thư gửi không có recipient hoặc gửi từ worker con qua các lệnh `orca orchestration`.

```mermaid
sequenceDiagram
    participant W as Worker
    participant D as Bên điều phối
    participant U as Bạn

    Note over W: Nhận TASK & đọc mail nếu có
    W->>D: ask (--question), kết thúc lượt
    alt Trong mục tiêu và thẩm quyền đã giao
        D->>W: reply, Orca đánh thức worker
    else Cần quyết định của bạn
        D->>U: Chuyển câu hỏi hoặc blocker
        U->>D: Quyết định
        D->>W: reply, Orca đánh thức worker
    end
    alt Bị chặn cần điều phối viên xử lý
        W->>D: send --type escalation
    else Hoàn tất hoặc không thể thực hiện
        W->>D: send --type worker_done (--outcome succeeded | failed)
        D->>D: Đọc báo cáo, kiểm tra bằng chứng hoặc gửi sửa lại
    end
```

- **`check`**: đọc hộp thư đến khi Orca báo có tin nhắn mới.
- **`ask`**: dùng khi cần câu trả lời để đi tiếp; worker kết thúc lượt ngay sau khi gửi và chờ Orca đánh thức khi có `reply` (không dùng công cụ hỏi cục bộ vì điều phối viên không thấy được).
- **`send --type escalation`**: dùng khi bị chặn và điều phối viên phải hành động trước khi worker có thể tiếp tục.
- **`send --type worker_done`**: gửi **đúng một lần** khi xong việc với tóm tắt 3 câu (đã làm gì, phát hiện gì, còn lại gì), kèm `--files-modified` hoặc `--report-path` thật nếu có. `--outcome failed` chỉ dùng khi không thể hoàn thành (như không truy cập được repo); công việc đã làm xong dù kết quả xấu vẫn là `succeeded` và liệt kê lỗi trong `--body`.

!!! tip "Không chạy vòng lặp poll hộp thư"
    Sau khi gửi `worker_done`, worker quay về trạng thái chờ lệnh mới và không tự gọi `check` liên tục.
    Ở phía trên, Orca cũng tự đánh thức bên điều phối khi có thông báo mới nên điều phối viên không cần chạy vòng lặp ngủ chờ.
    Các lệnh trong tài liệu này dùng executable `orca`; skill orchestration quy định cách chọn executable theo môi trường.

=== "1. Kiểm tra hộp thư"

    ```sh
    orca orchestration check --terminal <terminal-id>
    ```

=== "2. Hỏi hoặc báo chặn"

    ```sh
    # Hỏi điều phối viên rồi kết thúc lượt:
    orca orchestration ask --from <terminal-id> --question "<câu hỏi>"

    # Báo bị chặn cần điều phối viên can thiệp:
    orca orchestration send --from <terminal-id> \
      --type escalation --subject "Blocked: <lý do>" --body "<chi tiết>" \
      --task-id <task-id> --dispatch-id <dispatch-id>
    ```

=== "3. Gửi kết quả (worker_done)"

    ```sh
    orca orchestration send --from <terminal-id> \
      --type worker_done --subject "<trạng thái ngắn>" \
      --body "<3 câu: đã làm gì, thấy gì, còn gì>" \
      --task-id <task-id> --dispatch-id <dispatch-id> \
      --outcome succeeded
    ```

    Một báo cáo `worker_done` thất bại không bao giờ được tính là thành công.
    Nếu báo cáo của lead mở PR thiếu đường dẫn session log, bên điều phối từ chối và gửi lead quay lại bằng `orca orchestration send --to dispatch:<dispatch_id>` để ghi log rồi báo lại.

## Lead chạy một backlog item và báo cáo ra sao?

Một lệnh `/lead <id> [preset]` đủ để gắn session với một backlog item và chạy trọn vòng đến PR sẵn sàng merge; lead không bao giờ tự merge.
Lead nhận lệnh từ **bên điều phối** (một bot hoặc chính bạn): nếu kickoff có Task/Dispatch ID thì worktree và claim đã sẵn sàng và bên điều phối chuyển trạng thái item; nếu bạn tự gọi trực tiếp thì lead tự chạy `bank backlog start` và tự chuyển làn theo `prompts/protocol/kanban.md`.
Lead không tự sửa code, test hay tài liệu của item, mà thuê mọi `implementer`, `reviewer` và `researcher` dưới dạng **subagent ngay trong session**, dùng chung worktree `.worktrees/<id>` (không bật `isolation`); lead không mở Orca worker và giữ nguyên CLI của phiên, lấy `prompts/pstack/models.md` làm điểm khởi đầu, và chỉ đổi model theo `prompts/protocol/protocol.md` `Dispatch` (lý do ghi trong một comment `DEFAULT:`).

```mermaid
flowchart TD
    C["Bên điều phối<br/>(bot hoặc bạn)"]:::dispatcher --> L["Lead (/lead &lt;id&gt; [preset])<br/>Đọc item, chia unit, giữ .worktrees/&lt;id&gt;"]:::lead
    L -->|"Subagent trong session"| IMP["Implementer<br/>Viết test & code trong .worktrees/&lt;id&gt;"]:::worker
    IMP -->|"Commit trên nhánh"| CHK["Lead tự chạy test & CI gate"]:::lead
    CHK -->|"Subagent độc lập"| REV["Reviewer<br/>Kiểm tra &lt;base-sha&gt;..&lt;head-sha&gt;"]:::reviewer
    REV -->|"CHANGES / REJECT"| IMP
    REV -->|"APPROVE head cuối"| PR["Tick Todo, ghi session log,<br/>mở PR (không merge)"]:::lead
    PR -->|"worker_done hoặc báo trực tiếp"| C
```

Khi gặp lựa chọn không thể đảo ngược, lỗi hết quota hoặc đổi account `agy`, hay unit vẫn bị chặn sau vòng escalation, lead báo cho bên điều phối (`orca orchestration ask` nếu được bot mở, hoặc hỏi thẳng bạn) và chờ trả lời.
Nếu context vượt ngưỡng lead (`Context <N>k tokens, past the lead limit`), lead hoàn tất unit đang chạy, ghi mục `Handoff:` vào session log, thêm comment `HANDOFF: <log path>` lên item rồi báo bên điều phối thay phiên.

=== "1. Nhận item & thiết lập"

    Kickoff chỉ cần `/lead <id>` cùng tên preset tùy chọn; quy trình đầy đủ nằm tại `prompts/commands/lead/SKILL.md`.
    Lead đọc item qua `bank backlog show <id>`, đọc file `Plan:` nếu có, rồi tìm comment `HANDOFF: <log>` mới nhất trên ticket để đọc mục `Handoff:` trước (đối chiếu git để không làm lại việc đã xong), rồi nạp `poteto-mode`, `prompts/pstack/bank.md`, `prompts/protocol/dispatch.md` và `prompts/pstack/models.md`.

=== "2. Thuê subagent & review"

    Mỗi unit được giao cho subagent `implementer` (và `researcher` khi cần) ngay trong session, mở đầu prompt bằng `Read ~/.config/luna-bank/framework/prompts/agents/<role>.md and act as that role.` kèm đường dẫn `.worktrees/<id>`, phạm vi file và bước kiểm tra.
    Lead tự chạy test và CI gate trên head mới, rồi thuê subagent `reviewer` độc lập kiểm tra dải commit SHA đã resolve `<base-sha>..<head-sha>` (giữ nguyên định dạng `VERDICT:` và `REVIEWED:`).
    Nếu unit fail review hai lần, lead chạy lại `implementer` với model ở dòng `escalation` của `prompts/pstack/models.md`; nếu lỗi chặn vẫn còn, lead dừng và báo bên điều phối.

=== "3. Mở PR, ghi log & báo cáo"

    Trước khi mở PR, lead chạy `git fetch` và merge `origin/<default-branch>` vào nhánh item (không rebase), chạy đủ bộ kiểm tra trên commit cuối cùng và lấy `VERDICT: APPROVE` của `reviewer` độc lập trên đúng commit đó.
    Sau đó lead mở PR (giữ PR xanh CI, không conflict, không còn thread mở), tick các dòng Todo đã xong qua `bank backlog show <id>` và `bank backlog todo <id> --done ...`, ghi session log theo `prompts/protocol/log.md` rồi gửi `worker_done` (hoặc báo trực tiếp cho bạn) kèm PR URL, head SHA cuối, verdict, đường dẫn log, các lệnh kiểm tra đã chạy kèm kết quả và phần chưa kiểm.

??? info "Bot dự án khởi chạy lead trong terminal thế nào? (`bank-bot.json` + `prompts/bots/bot.md`)"
    Mỗi bot dự án có một file `bank-bot.json` trong thư mục bot (`~/.orca/bots/<slug>/bank-bot.json`) chứa `name`, `repos` (một hoặc nhiều repo) và `preset` (bỏ trống hoặc để rỗng nghĩa là bot đề xuất một preset kèm lý do và chờ bạn xác nhận trước mỗi lead; có preset là lựa chọn đứng, mọi preset khác cần bạn xác nhận trước mỗi lead); `bank setup` render `SOUL.md` từ mẫu chung `prompts/bots/bot.md` và nối `MEMORY.md`, `memory/` vào bank (các thư mục bot không có `bank-bot.json` và không phải `reviewer` được giữ nguyên).

    - **Một ticket, một repo:** việc đi qua hai repo được tách thành hai ticket theo thứ tự nối bằng `--waits-on`; bot chỉ thuê `researcher` khi cần đọc sâu trước khi ticket có lead.
    - **Kiểm tra ticket trước khi chạy:** bot đọc lại ticket bằng `bank backlog show <id>` và chỉ khởi chạy lead khi ticket đủ mục tiêu (`Intent:`), các dòng Todo kèm cách kiểm, quyết định đã chốt, phạm vi và giới hạn; mọi điều lead cần biết phải nằm trong ticket, không chỉ gửi qua tin nhắn.
    - **Đặt worktree dưới bot:** sau khi chạy `bank backlog start <id> --assignee <agent>` (lệnh in đường dẫn worktree tuyệt đối), bot chạy `orca worktree set --worktree path:<worktree> --parent-worktree current` để màn hình của bot liệt kê đủ mọi worktree nó đang chạy. Chạy lệnh này từ thư mục nhà của bot, không bao giờ sau khi `cd` vào repo: `current` được resolve từ thư mục làm việc, nên chạy trong repo sẽ gắn worktree vào main checkout của repo trong khi lệnh vẫn báo thành công.
    - **Khởi chạy lead hai bước:** mở terminal bằng `orca agent launch --agent <cli> --model <model> --surface terminal --worktree path:<worktree> --json`, rồi gắn spec bằng `orca orchestration worker-start --terminal <handle> --spec-file <file>`.
    - **Spec tối giản:** bot chỉ gửi `/lead <id> <preset>` kèm lệnh đọc `prompts/commands/lead/SKILL.md`, không lặp lại quy trình của lead; khi nhận `worker_done`, bot kiểm tra PR, review verdict trong `bank ledger` trên head cuối và session log rồi mới báo bạn duyệt merge.

??? info "Vòng đời 10 bước của một backlog item và chuyển trạng thái"
    | # | Ai làm | Điều xảy ra | Trạng thái item |
    |---|---|---|---|
    | 1 | Bot dự án / Bạn | Làm rõ mục tiêu, viết item có `Intent` kiểm tra được đúng/sai. | `ready` |
    | 2 | Bot dự án / Bạn | Chuyển item sẵn sàng chạy (bot tự mở lead cho repo của mình, hoặc bạn giao thẳng). | `ready` |
    | 3 | Bên điều phối | Chạy `bank backlog start <id> --assignee <agent>`: tạo worktree từ `origin/main`, claim, giao agent, chuyển `running`. | `running` |
    | 4 | Bên điều phối | Tạo run (`run-create`), start lead, đăng ký role của lead. | `running` |
    | 5 | Lead | Chia item thành unit, viết brief và thuê subagent `implementer` trong session. | `running` |
    | 6 | Implementer rồi reviewer | Implementer viết test và code; lead chạy check rồi thuê subagent `reviewer` độc lập kiểm tra SHA range. | `running` |
    | 7 | Lead | Merge `origin/main` vào branch, review độc lập trên head cuối, tick Todo, mở PR, ghi session log, gửi `worker_done`. | `running` rồi `review` |
    | 8 | Bên điều phối | Đọc `worker_done`, đặt `review` ngay trong turn đó và chỉ sau khi PR tồn tại, đối chiếu `bank backlog list` với `gh-axi pr list`. | `review` |
    | 9 | Bên điều phối | Báo PR sẵn sàng merge; mục chờ bạn duyệt merge ở lại `review`; mục chờ bạn duyệt kế hoạch hoặc chọn thì đặt `todo` với `waits-on: owner`; trở ngại chặn mục thì đặt `blocked` kèm trở ngại. | `review` |
    | 10 | Bạn | Duyệt và merge từng PR; `backlog sync` đóng item. | `done` |

    ```mermaid
    stateDiagram-v2
        [*] --> ready: bot/bạn viết item
        ready --> running: bot/coordinator claim, giao lead
        running --> review: PR đã mở
        running --> blocked: gặp trở ngại
        review --> blocked: gặp trở ngại
        review --> done: PR merge, backlog sync
        done --> [*]
    ```

    - Trước khi mở PR, item giữ `running` xuyên suốt các vòng sửa và review lại.
    - Không prompt nào định nghĩa chuyển ngược `review` về `running` hay `blocked` về trạng thái cũ, dù code `bin/feature/work/backlog.mjs` (đã kiểm dòng 205-252) không chặn việc đó.
    - Chỉ mover của item chạy `backlog status`: bên điều phối khi nó chạy item, nếu không thì session giữ link của item; các session khác ghi `backlog comment`.
    - Khi đối chiếu, `running` đã mở PR được chuyển sang `review`; `ready` đã có claim và chủ đang chạy được chuyển sang `running`.
    - Muốn đóng item tay bằng `backlog done`, phải `git fetch` và xác nhận `origin/main` đã chứa commit.

## Worktree, chuỗi nối role và kiểm tra nào được áp dụng?

Mỗi worker ghi file song song phải làm việc trên một worktree `.worktrees/<branch>` độc quyền thay vì dùng chung workspace hay cờ `isolation`.
Song song với cấu trúc git, mọi lần `worker-start` đi qua một chuỗi nối bốn bước để session mới nhận đúng role, đúng bộ context và được audit quy kết chính xác.

```mermaid
flowchart TD
    S["Spec worker-start<br/>có prompts/agents/&lt;role&gt;.md hoặc /lead"]:::dispatcher --> L["bank ledger-hook (PostToolUse)<br/>Ghi dispatch row vào ledger"]:::gate
    L --> H["Lấy ORCA_TERMINAL_HANDLE<br/>& ghi .cache/role-map/&lt;handle&gt;.json"]:::gate
    H --> SS{"SessionStart của worker<br/>Tra role-map theo handle"}:::gate
    SS -->|"Tìm thấy"| M["Ghi session_id + role vào<br/>.cache/role-map-worker-sessions"]:::lead
    SS -->|"Miss sau 5 giây"| F["Ghi .cache/role-map-misses.jsonl<br/>Fail-open về chế độ main"]:::error
```

- **Quyền sở hữu và context theo role:** Khi `SessionStart` tìm thấy role trong `.cache/role-map/<handle>.json`, `lead` giữ bộ context chính và vẫn ghi session log, còn các worker role (`implementer`, `reviewer`, `researcher`, `thinker`) chuyển sang bộ context subagent và bỏ qua stub hoặc log.
- **Tạo role-map tự động:** `bank ledger-hook` tự đọc dòng `Read .../prompts/agents/<role>.md` (hoặc `/lead <id>` / `prompts/commands/lead/SKILL.md`), lấy `ORCA_TERMINAL_HANDLE` từ output (hoặc qua `orca orchestration worker-show`) rồi ghi dòng `dispatch` vào `work/<project>/ledger/<YYYY-MM>.jsonl` cùng file `.cache/role-map/<handle>.json`. `bank role-register` chỉ giữ lại để chạy tay khi hook không chạy.

=== "1. Tạo & claim worktree"

    Tạo worktree và `claim` là hai bước tách biệt: `git worktree add` tạo thư mục checkout trên nhánh mới, còn `bank backlog claim` chỉ ghi file liên kết `<id>.claim` chứa tên nhánh, đường dẫn tuyệt đối của `git-common-dir` (thư mục `.git` dùng chung) và thời điểm; `bank backlog start` gói cả hai vào một lệnh cho bên điều phối.
    Từ main checkout bắt buộc truyền đủ `--branch` và `--checkout`; chạy lại `claim` không đổi gì, còn item đã bị người khác claim sẽ in `taken by`, và `bank backlog list` dựa vào liên kết này để gắn cờ `[drift: ...]` khi `status:` lệch với PR hoặc worktree.
    Thứ tự claim trước `worker-start` là suy luận từ cách đặt `--worktree` trong playbook.

=== "2. Nối role-map tự động"

    Đảm bảo spec luôn có dòng `Read <worker-md> before anything else.` (đường dẫn tuyệt đối tồn tại thật) và `Read <role-md> and act as that role.` (hoặc `/lead <id>`).
    Nếu `.cache/role-map/<handle>.json` chưa có lúc worker mở (ví dụ mở tay hoặc hook ghi trễ), `SessionStart` chờ tối đa 5 giây (`BANK_ROLE_MAP_WAIT_MS` khi `ORCA_AGENT_LAUNCH` được đặt) trước khi fail-open về `main`.

=== "3. Cập nhật nhánh & dọn dẹp"

    Nếu `origin/main` đi tiếp trước khi merge, cập nhật nhánh item bằng `git fetch` và merge `origin/main` trong một Orca worker mới; không rebase.
    Sau khi PR đã merge và `backlog sync` đóng item, dọn worktree bằng `git worktree remove`.

!!! warning "Giới hạn hiện tại trên `agy` và xử lý trạng thái `unverifiable`"
    Adapter `agy` đã tách context cho Orca worker qua `context role` ở `SessionStart` (nhận `rules` và `skills`), tự cộng thêm `role_map_wait_ms` vào timeout khi `ORCA_AGENT_LAUNCH` được đặt và nạp nhóm subagent (`context subagent --cli agy`) cho `invoke_subagent`, dù không có `SubagentStart` nên guard `subagent-start` không chạy.
    Tuy nhiên, `PostToolUse` của `agy` không trả `tool_response`, nên các lệnh `worker-start` hoặc mở PR xuất phát từ `agy` không lấy được `dispatchId` hay số PR để ghi ledger hoặc role-map (`docs/spec/memory/adapters.md`).
    Ngoài ra, khi gặp timeout hoặc trạng thái `unverifiable`, chưa đủ bằng chứng để kết luận worker đã thoát nên bên điều phối không tự thu hồi hay chạy lại chỉ vì im lặng; sau 3 lần khởi động thất bại trong cùng chuỗi retry, retry tự động bị chặn.

!!! danger "Tuyệt đối tránh `new-top-level` và rebase nhánh đang review"
    Không dùng Orca `new-top-level` để tạo chỗ làm vì nó checkout ở root repo và để lại thư mục rỗng; hãy để `bank backlog start <id> --assignee <agent>` tạo worktree cho item.
    Không bao giờ rebase nhánh đang mở PR khi `origin/main` tiến lên; luôn dùng `git fetch` rồi merge `origin/main` trong một Orca worker.

??? info "Bảng tra cứu gián đoạn, khôi phục và lệnh xem tiến độ"
    **Xử lý khi công việc bị gián đoạn:**

    | Tình huống | Cách hệ thống xử lý |
    |---|---|
    | Worker cần quyết định của bạn | Bên điều phối chuyển câu hỏi hoặc blocker cho bạn, rồi trả lời tiếp cho worker. |
    | Worker báo lỗi | Bên điều phối đọc lỗi và quyết định bước tiếp trong phạm vi được giao, hoặc hỏi bạn khi cần. |
    | Worker dừng mà không báo xong | Orca gửi escalation; bên điều phối kiểm tra trạng thái trước khi hướng dẫn tiếp, thử lại hoặc báo bạn. |
    | Timeout hoặc trạng thái `unverifiable` | Không tự thu hồi hay chạy lại chỉ vì im lặng vì chưa đủ bằng chứng worker đã thoát. |
    | Worker không khởi động được | Đọc giai đoạn lỗi và hướng dẫn recovery trước khi thử tiếp; 3 lần lỗi liên tiếp trong chuỗi retry sẽ tự chặn retry. |
    | `agy` hết quota hoặc lỗi đổi account | Lead do bên điều phối mở commit và đăng `HANDOFF:` nếu còn làm việc được, rồi gửi `ask` tới bên điều phối; bên điều phối đổi account toàn host (`prompts/bots/bot.md`) và ghi `DEFAULT:`, xác nhận lead cũ đã dừng, rồi mở lead mới cùng preset (hoặc hỏi bạn trước nếu đổi preset). Lead tự gọi thì báo cho bạn. |
    | Review không đạt | Sửa và review lại; fail 2 lần chuyển sang dòng `escalation` của `prompts/pstack/models.md` theo CLI của implementer. |
    | Lỗi chặn còn sau vòng escalation | Lead dừng unit và báo bị chặn kèm phát hiện và bằng chứng (`ask` tới bên điều phối, hoặc trực tiếp cho bạn nếu bạn tự gọi); bạn chọn chạy thêm vòng, thu hẹp PR hay đóng. |
    | Việc theo sau trên worktree có sẵn | Khởi động một `implementer` mới dưới dạng subagent; không dùng `send` trên dispatch Claude. |
    | `run-create` lỗi | Dừng ngay, không gọi `worker-start` vì sẽ sinh worker trùng. |
    | Lead kẹt hoặc hỏng | Bot đọc cờ worker trong `bank backlog list` ở mỗi lượt check (`prompts/bots/bot.md`) và thay bằng Orca lead mới trên cùng worktree (theo dõi qua `dispatchId`, `taskId`, đường dẫn worktree). |
    | Lead chạm giới hạn context | Lead không mở unit mới, hoàn tất unit đang chạy, ghi mục `Handoff:` trong session log, thêm comment `HANDOFF: <log path>` rồi báo bên điều phối thay phiên. |
    | Thư mục rỗng sót ở root repo | Do dùng `new-top-level`; xóa tay và tạo worktree trước cho lần sau. |
    | `origin/main` đi tiếp trước khi merge | Merge `origin/main` vào branch trong một Orca worker, không rebase. |

    **Lưu trữ kết quả & lệnh theo dõi tiến độ:**

    - **Backlog item** giữ trạng thái (`running`, `review`, `blocked`, `done`), Todo và comment; xem chi tiết bằng `bank backlog show <id>` hoặc theo làn bằng `bank backlog list` (xem thêm [Backlog và Kanban](backlog.md)).
    - **Worktree và branch** giữ thay đổi code trong khi làm việc; **Session log** giữ bối cảnh bàn giao; **PR** giữ diff và review trước khi bạn duyệt merge.
    - **Danh sách worker:** chạy `orca orchestration worker-list` để xem worker và trạng thái hiện tại.

## Thuật ngữ

Run
:   Một lượt điều phối được tạo bằng `orca orchestration run-create` trước khi khởi động worker đầu tiên.

Task
:   Một đơn vị công việc nằm trong một run; task độc lập chạy song song, task phụ thuộc chờ việc trước hoàn thành.

Dispatch
:   Một lần giao task cho worker (`dispatchId`); một task có thể được giao lại nhiều lần nếu cần sửa hoặc thay worker.

Worktree
:   Bản checkout git riêng tại `.worktrees/<branch>` giúp các worker sửa file song song không ghi đè lẫn nhau.

Claim
:   File liên kết `<id>.claim` nối backlog item với tên nhánh và `git-common-dir` để phát hiện trôi trạng thái (`[drift: ...]`).

Role-map
:   File `.cache/role-map/<handle>.json` ánh xạ `ORCA_TERMINAL_HANDLE` sang role của worker để `SessionStart` nạp đúng bộ context.

Item lead
:   Phiên `/lead <id> [preset]` chạy một backlog item từ đầu đến cuối trong `.worktrees/<id>` bằng các subagent trong phiên (`implementer`, `reviewer`, `researcher`), mở PR và không tự merge.

Escalation
:   Mức model dự phòng (dòng `escalation` của `prompts/pstack/models.md`, theo từng CLI) được kích hoạt khi một unit fail review hai lần liên tiếp, hoặc loại thư báo bị chặn cần điều phối viên can thiệp.

## Nguồn

- Điều kiện dùng Orca, giao tiếp, worker và an toàn: hướng dẫn của binary qua `orca skills get orchestration` và `orca skills get orchestration --reference references/coordinator-loop.md`.
- Cờ khởi chạy theo CLI và khôi phục quota `agy`: `prompts/bots/bot.md`.
- Preset, role registry và điều phối CLI: `prompts/protocol/dispatch.md`; bảng model và thang effort: `prompts/pstack/models.md`.
- Chuỗi nối role-map và context theo role: `docs/spec/memory/role-context.md`, `docs/spec/memory/adapters.md`.
- Trạng thái backlog, liên kết item và quyền merge: `prompts/pstack/bank.md`, `prompts/protocol/kanban.md`, `prompts/protocol/backlog.md`.
- Vai trò và quy trình: `prompts/bots/bot.md`, `prompts/commands/lead/SKILL.md`, `prompts/agents/implementer.md`, `prompts/agents/reviewer.md`, `prompts/agents/researcher.md`.
- Hành vi đã kiểm: `docs/spec/orchestrate/README.md`.
