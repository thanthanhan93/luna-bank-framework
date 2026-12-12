# Hooks và vòng đời phiên

!!! abstract "Tóm tắt trong 10 giây"
    **Hook** là lệnh tự chạy khi CLI phát ra sự kiện (`SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PreCompact`, `SessionEnd`).
    Hook nạp **context** từ bank vào phiên, gọi **guard** (check khai báo trong bank) để nhắc hoặc chặn hành động, và ghi **stub** cùng dấu vết để [curate](curate.md) xử lý sau.
    Cấu hình event Claude Code nằm tại `hooks/hooks.json`, còn đặc tả parity giữa Claude Code, opencode và agy nằm ở `docs/spec/memory/adapters.md`.

## Các thành phần chính

Trong một phiên làm việc, các hook và adapter phối hợp qua năm nhóm nhiệm vụ:

<div class="grid cards" markdown>

-   :material-login:{ .lg } **Context đầu phiên (`SessionStart`, `SubagentStart`)**

    ---

    Nạp `glossary`, `protocol`, `rules`, `skills` và `index` (agy gọi `index` ở `SessionStart`).
    Nội dung thực tế phụ thuộc loại mở phiên, công tắc context và vai trò (`main`, `subagent`, `worker`).

-   :material-cog-sync-outline:{ .lg } **Việc nền (`SessionStart`)**

    ---

    Chạy `skills-sync --hook`, `log-sweep --bg`, `backlog sync --bg`, `audit snapshot --due --bg` và `curate-bg --quiet`.
    Việc được gọi không đồng nghĩa mọi tác vụ đều chạy hoặc hoàn tất.

-   :material-shield-check-outline:{ .lg } **Kiểm tra theo thời điểm (`git-guard`, `agent-isolation`, `guard run`)**

    ---

    `git-guard` trước `Bash` và `agent-isolation` trước `Agent` là hook của framework; `guard run <moment>` (`prompt-submit`, `before-tool`, `after-tool`, `subagent-start`, `pre-compact`) chạy các guard khai báo trong bank.

-   :material-gauge:{ .lg } **Kiểm tra kích thước phiên (`context-check`)**

    ---

    Cảnh báo ở `185.000` token (đề nghị viết log, `/handoff`, `/clear`) và nhắc ghi log sau mỗi `10` lượt người dùng nếu chưa có log thực.

-   :material-content-save-outline:{ .lg } **Ghi dấu vết & Đồng bộ (`PreCompact`, `SessionEnd`, `PostToolUse`)**

    ---

    `log-stub` dựng phiếu phiên và đóng dấu `closed:` lên log thực; `ledger-hook` ghi nhận sau `Agent`/`Bash`; `sync --bg` đồng bộ bank ở nền.

</div>

```mermaid
flowchart LR
    A["Mở phiên<br/>Nạp context + việc nền"]:::event --> B["Làm việc<br/>Prompt, tool, subagent + guard"]:::guard
    B --> C{"Nén hội thoại?"}:::event
    C -->|"Có"| D["log-stub + context-check<br/>+ nạp lại sau nén"]:::bg
    D --> B
    C -->|"Chưa"| B
    B --> E["Đóng phiên<br/>log-stub + sync --bg"]:::bg
```

## Đầu phiên agent nhận gì?

**Context** là thông tin từ bank được đưa vào phiên để agent dùng khi làm việc.
Nội dung đầu phiên phụ thuộc CLI, loại mở phiên, công tắc context và dữ liệu bank hiện có.

```mermaid
flowchart TD
    A["SessionStart (Claude Code)"]:::event --> B{"Loại mở phiên?"}:::event
    B -->|"startup, clear, compact"| C["glossary + protocol<br/>+ guard subagent-start"]:::context
    B -->|"resume, fork"| D["Không gọi lại nhóm trên"]:::block
    C --> E["rules + skills"]:::context
    D --> E
    E --> F["Agent nhận phần được bật<br/>và có dữ liệu"]:::context
    A --> G["Việc nền: skills-sync, log-sweep,<br/>backlog sync, audit, curate-bg"]:::bg
```

Sơ đồ mô tả các nhóm lệnh được đăng ký, không khẳng định thứ tự hoàn thành giữa các hook.
Với `resume` hoặc `fork`, `glossary` và `protocol` không được gọi lại; trên opencode, adapter nạp `glossary`, `protocol`, `rules` và `skills` (chỉ adapter agy còn gọi thêm `index` ở `SessionStart`).

- **`glossary`**: giải thích thuật ngữ dùng trong bank.
- **`protocol`**: hướng dẫn agent dùng bank và ghi lại công việc.
- **`rules`**: quy tắc áp dụng cho dự án; trên Claude Code, global rules nạp qua `~/.claude/rules/bank` (không qua `context rules`), còn opencode và agy gọi `context rules --global`.
- **`index`**: mục lục knowledge note của dự án và global (không phải toàn bộ nội dung note).
- **`skills`**: danh mục learned skill của dự án gồm mô tả và đường dẫn để agent đọc khi cần.

### Agent con, worker và công tắc context

**Subagent** là agent con do phiên hiện tại tạo; Orca cũng có thể mở **worker** ở phiên riêng.

- **Claude Code `SubagentStart`:** gửi project rules và danh mục project skills theo công tắc riêng của subagent, rồi chạy guard `subagent-start` (global rules đến qua liên kết rules của CLI).
- **opencode child:** nhận nhóm subagent gồm global rules, project rules và project skills, cùng guard `subagent-start` một lần.
- **agy child:** nhận diện `invoke_subagent` tại `SessionStart` và nhận nhóm subagent (global rules, project rules, project skills), không chạy việc nền hay guard `subagent-start`.
- **Orca worker và `lead`:** khi role map nhận diện worker, worker chỉ nhận rules và skills (bỏ `log-stub` và `curate-bg`), còn `lead` nhận context và việc nền của phiên chính. Nếu thiếu role map, hệ thống có thể rơi về chế độ `main` và nạp nhiều context hơn dự kiến; kiểm tra bằng `node bin/bank.mjs context role`.

=== "1. Kiểm tra trạng thái (`context status`)"
    Chạy `node bin/bank.mjs context status` để xem nhóm nào đang bật hoặc tắt ở phiên chính và subagent.

=== "2. Bật hoặc tắt (`context off / on`)"
    Chạy `node bin/bank.mjs context off <tên>` hoặc `context on <tên>` (thêm `--subagent` cho agent con; bỏ `<tên>` sẽ đảo toàn bộ nhóm chuyển được trong phạm vi chọn).
    Phiên chính chuyển được `rules`, `index`, `skills`; agent con chuyển được `rules`, `skills`; `glossary` và `protocol` không có công tắc này.

=== "3. Thời điểm có hiệu lực"
    Thay đổi áp dụng ở lần mở phiên, `/clear`, `/compact` hoặc lần tạo agent con tiếp theo.
    Công tắc không tắt global rules của Claude Code hoặc global/framework/system skills trong thư mục skills của CLI.

## Giới hạn context và nén hội thoại hoạt động thế nào?

Có hai loại giới hạn khác nhau, dùng giá trị mặc định trong `config/defaults.json`: **giới hạn đầu ra context** (tính theo ký tự khi dựng context đầu phiên) và **cảnh báo kích thước phiên** (tính theo token hội thoại đang chạy).

```mermaid
flowchart TD
    A["Dựng context đầu phiên"]:::event --> B{"Phần nào chạm ngưỡng?"}:::event
    B -->|"rules (20.000 ký tự)"| C["Giữ rule nguyên vẹn<br/>liệt kê đường dẫn rule còn lại"]:::context
    B -->|"skills (cảnh báo 16.000 ký tự)"| D["Bỏ bớt mục cuối<br/>ghi số mục chưa liệt kê"]:::context
    B -->|"Subagent Claude Code (20.000 ký tự)"| E["Bỏ skills, giữ rules<br/>báo qua stderr"]:::guard
```

| Phần | Ngưỡng mặc định | Khi chạm ngưỡng |
|---|---|---|
| `rules` | `20.000` ký tự | Không cắt giữa rule; rule còn lại liệt kê bằng đường dẫn (danh sách đường dẫn vẫn chiếm chỗ). |
| `rules --global` | Không dùng ngưỡng `rules` | Không áp dụng. |
| `skills` | Cảnh báo `16.000` ký tự (`80%` của `20.000` trong `context.slice_max_chars`); không giới hạn số mục | Bỏ các mục cuối và ghi dòng báo số mục bị bỏ. |
| `index` | Không có | Không nạp tự động ở đầu phiên (trừ agy), không thu gọn; agent dùng `bank search --index` (`prompts/protocol/protocol.md`). |
| Subagent Claude Code | `20.000` ký tự cho project rules + project learned skills | Bỏ skills, chỉ gửi rules, báo qua stderr (global rules và CLI skills do Claude Code tự nạp). |

`bank check` (`node bin/bank.mjs check`) cảnh báo khi tổng context đầu phiên lớn và kiểm tra từng phần (bỏ qua `index`), nhưng cảnh báo này không tự ngăn nạp context.

### Khi phiên dài và khi nén hội thoại

- **`context-check` theo token:** mặc định cảnh báo ở `185.000` token (ngưỡng của bank, không phải giới hạn model), yêu cầu agent viết log và đề nghị `/handoff`, `/clear`. Claude Code đọc input + cache input của lần gọi model gần nhất trong transcript (bỏ qua nếu thiếu/không đọc được) tại `UserPromptSubmit`, `PreCompact` và có điều kiện tại `Stop` (dùng cờ tránh lặp); opencode kiểm tra cuối lượt và giữ lời nhắc cho lần gọi sau. Lead của một item có ngưỡng riêng (`context.lead_handoff_tokens`, mặc định `185.000`, env `BANK_CTX_LEAD_HANDOFF_TOKENS`): thay vì `/handoff` và `/clear`, lead được yêu cầu xong unit hiện tại rồi bàn giao qua dispatcher, ở `PostToolUse` (giữa lượt; chỉ lời gọi của chính lead, không tính subagent) nhận lời nhắc một lần, và ở `Stop` bị giữ thêm một lượt để làm việc đó nếu chưa được nhắc.
- **Nhắc log theo lượt:** sau mỗi `10` lượt người dùng được đếm mà dự án chưa có log thực sửa từ đầu kỳ đếm, agent nhận lời nhắc ghi log khi chốt quyết định hoặc xong việc (stub không thay cho log thực). Worker Orca được nhận diện bỏ qua `context-check`.
- **Nén hội thoại (`PreCompact`):** trên Claude Code, hook gọi `log-stub`, `context-check`, xóa cờ cảnh báo cũ, ghi mốc nén, yêu cầu bản tóm tắt bỏ cảnh báo token trước nén và chạy guard `pre-compact` (có thể chặn). Sau nén, matcher `compact` nạp lại context đầu phiên; đặc tả adapter lưu ý hành vi host khi Claude Code tự nén vẫn cần live probe hiện tại trước khi dựa vào nó.

## Guard kiểm tra gì và agent thấy gì khi bị chặn?

**Guard** là bộ kiểm tra chạy tại một thời điểm trong phiên (`prompt-submit`, `before-tool`, `after-tool`, `subagent-start`, `pre-compact`, tùy CLI hỗ trợ).
Guard có thể đưa hướng dẫn vào context hoặc chặn hành động kèm lý do; một lời nhắc không có nghĩa là hành động bị chặn.
Chi tiết cách guard quyết định và các nhánh lỗi nằm ở trang [Guards](guards.md).

```mermaid
flowchart LR
    M["Thời điểm phiên<br/>Prompt, PreToolUse, PostToolUse,<br/>SubagentStart, PreCompact"]:::event --> G["Hook kiểm tra<br/>git-guard, agent-isolation,<br/>guard run (chạy các guard)"]:::guard
    G -->|"Nhắc / hướng dẫn"| I["Đưa thêm vào context"]:::context
    G -->|"Vi phạm quy tắc"| B["Chặn kèm lý do"]:::block
    G -.->|"Guard lỗi / quá hạn"| F["Thường không chặn<br/>(guard khác vẫn có thể chặn)"]:::bg
```

| Thời điểm | Hook | Điều bạn thấy |
|---|---|---|
| Trước tool `Bash` | `git-guard` | Chặn đổi branch tại main checkout; chặn push branch có PR đã merge mà không có PR mở. |
| Trước tool `Bash` (tạo worktree) | `git-guard` | Nếu branch chưa gắn backlog item, chỉ nhắc, không chặn. |
| Trước tool `Agent` (Claude Code) | `agent-isolation` | Bỏ trường `isolation` trong các trường hợp đã nhận diện để tránh worktree lồng nhau. |
| Sau tool thành công | `guard run after-tool` | Các guard `after-tool` có thể đưa hướng dẫn tiếp theo vào context. |
| Sau `Agent|Bash` và ở `SubagentStop` | `ledger-hook` | Ghi sổ theo dõi; không chặn, không nhắc. |

Kiểm tra cấu hình guard bằng `node bin/bank.mjs guard list` (liệt kê guard và tín hiệu hoạt động) và `node bin/bank.mjs guard show <id>`.
`git-guard` và `agent-isolation` chạy cùng sự kiện nhưng là hook của framework, nên không hiện trong `guard list`.

??? info "Mỗi hook làm gì, và hook nào không phải guard?"
    **Guard** chỉ là check khai báo bằng `GUARD.md` trong bank; hook `guard run <moment>` là nơi duy nhất đọc và chạy chúng.
    Các hook còn lại là code của framework, không hiện trong `bank guard list`.

    | Nhóm | Hook | Việc làm |
    |---|---|---|
    | Nạp context | `context glossary`, `protocol`, `rules`, `skills`, `subagent` | Đưa nội dung bank vào phiên hoặc subagent. |
    | Cảnh báo phiên | `context-check` | Cảnh báo token, nhắc ghi log. |
    | Kiểm tra lúc gọi tool | `git-guard`, `agent-isolation` | Chặn hoặc nhắc thao tác git; sửa input `Agent` (không chặn). |
    | Ghi dấu vết | `ledger-hook`, `log-stub`, `log-sweep` | Ghi sổ và log, không chặn, không nhắc. |
    | Đồng bộ nền | `sync`, `backlog sync`, `skills-sync`, `audit snapshot`, `curate-bg` | Giữ bank và cache cập nhật. |
    | Câu hỏi cho owner | `question-chat`, `question-close` | Đọc câu trả lời chat; đóng câu hỏi khi phiên kết thúc. |
    | Guard khai báo | `guard run <moment>` | Chạy các guard trong bank. |

!!! danger "Ranh giới lỗi và quyền người dùng"
    Khi một guard hoặc adapter lỗi hay quá hạn, lần kiểm tra đó thường không chặn hành động (dù guard khác vẫn có thể chặn).
    Tuy nhiên cấu hình `config/defaults.json` thiếu hoặc lỗi làm CLI exit `1`, kể cả với hook (`docs/spec/memory/README.md`, mục `Code versus intent`).
    Hook không bao giờ thay quyền của người dùng bằng quyết định `allow`.

=== "1. Gửi prompt (`UserPromptSubmit`)"
    Chạy `context-check` và `guard run prompt-submit --cli claude`.
    Nếu vượt `185.000` token hoặc chạm `10` lượt chưa có log, lời nhắc được đưa vào ngữ cảnh; guard có thể chặn prompt hoặc chỉ thêm hướng dẫn.

=== "2. Trước khi chạy tool (`PreToolUse`)"
    Với `Bash`, `git-guard` kiểm tra thao tác branch/push/worktree; với `Agent`, `agent-isolation` gỡ `isolation` nếu dễ tạo worktree lồng nhau; sau đó `guard run before-tool` chạy tiếp.
    Nếu bị chặn, agent nhận lý do từ chối và lệnh không thực thi.

=== "3. Sau khi chạy tool (`PostToolUse`)"
    Với `Agent|Bash`, `ledger-hook` cập nhật sổ theo dõi; `guard run after-tool` có thể chèn hướng dẫn bước tiếp theo vào context của agent.

## Khi đóng phiên bank lưu gì và các CLI khác nhau ra sao?

**Stub** là bản ghi có cấu trúc dựng từ transcript để tìm lại phiên và cung cấp tín hiệu cho [curate](curate.md), không phải log do agent viết.
Stub lưu lời người dùng đã lọc bí mật, đường dẫn file, tool, lệnh bị từ chối và tín hiệu lỗi; stub không lưu câu trả lời của assistant.

```mermaid
flowchart TD
    A["Phiên kết thúc (SessionEnd)"]:::event --> B["1. log-stub ghi stub"]:::bg
    B --> C["2. log-stub đóng dấu log thực<br/>closed, session, cwd"]:::bg
    C --> D["3. sync --bg đồng bộ bank"]:::bg
    X["Phiên dừng đột ngột"]:::block -.-> S["Lần mở sau: log-sweep<br/>7 ngày gần nhất, tối đa 20 phiên"]:::bg
```

Trên Claude Code, `SessionEnd` chạy lần lượt: `log-stub` ghi stub (có thể đã cập nhật trước đó khi nén) -> đóng dấu `closed:`, `session:`, `cwd:` lên log ghi bằng `Write`/`Edit` (log tìm qua Bash hoặc heading không được thêm `closed:`) -> `sync --bg` đồng bộ bank ở nền.
Đọc thêm về cấu trúc lưu trữ tại [memory bank](memory-bank.md).

- **Khi phiên dừng đột ngột:** `log-sweep` ở lần mở sau ghi bù các phiên đủ điều kiện trong `7` ngày gần đây, tối đa `20` phiên mỗi lần (bỏ qua phiên còn sống hoặc đã đóng).
- **Khi nào không có stub:** thiếu bank hoặc không xác định được project; phiên không có user text hợp lệ; `cwd` nằm trong thư mục tạm trong khi bank không nằm ở đó; hoặc phiên là worker được nhận diện.

### Khác nhau gì giữa các CLI? (CLI parity)

Ba CLI dùng chung một tập lệnh bank nhưng khác nhau ở các sự kiện host cung cấp (chi tiết tại `docs/spec/memory/adapters.md`, `adapters/agy/README.md` và sơ đồ `/overview/04-adapter-parity.html`):

| Chủ đề | Claude Code | opencode | agy |
|---|---|---|---|
| Đầu phiên | `SessionStart`; `resume` và `fork` chỉ gọi nhóm động (`rules`, `skills`) | Gom và cache context theo session; lỗi tra session dùng thư mục dự phòng và thử lại (bỏ qua backlog sync, curate, audit) | `SessionStart` nạp context (có gọi `index`); không chạy khi `--resume` |
| Agent con | `SubagentStart` nạp context và chạy guard | Child nhận context rút gọn và guard ở lần context đầu | Không có `SubagentStart`; nhận diện child tại `SessionStart` qua `lastUserInput` rỗng và transcript, nhận nhóm subagent, không chạy guard `subagent-start` hay việc nền, chỉ chạy `ledger-hook` tại `Stop` |
| Prompt và tool | Guard ở prompt, trước và sau tool | Guard ở prompt, trước và sau tool; lỗi prompt block có thể không rõ lý do; prompt rỗng không chạy guard; verdict block của before-tool được cache và deny đặt qua `permission.evaluate` | Guard prompt chỉ ở `PreInvocation` số `0`; không có kênh inject trước hoặc sau tool |
| Nén | Ghi stub, dọn cảnh báo, chạy guard `pre-compact` | Xóa cache context và cảnh báo, ghi stub; không chạy guard `pre-compact` | Không có `PreCompact` |
| Kết thúc | `SessionEnd` ghi stub rồi sync | Ghi stub cuối lượt và khi nén; khi shutdown ghi stub kết thúc rồi sync | `Stop` gọi `log-stub` và sync; `Stop` không tương đương kết thúc tiến trình |

!!! warning "Lưu ý riêng cho Orca và agy"
    Dưới lệnh mở của Orca, agy có thể không nhận được context bank vì chờ role map quá thời gian của adapter.
    Preset `cheap` mặc định giao implementer, reviewer, thinker và researcher cho agy; vai có CLI khác CLI của lead chạy thành Orca worker, có thể nhận bộ context đầy đủ của phiên chính hoặc không nhận gì (`docs/spec/memory/role-context.md`, mục `Code versus intent`).
    Với agy, `Stop` có thể xảy ra cuối mỗi lượt tương tác khi tiến trình vẫn sống và không xảy ra ở nhánh headless `denied_actions`; adapter dùng trạng thái sống của tiến trình để xác định kết thúc phiên (chi tiết ở `adapters/agy/README.md`).

### Khi thiếu context hoặc không thấy kết quả

??? info "Xử lý các tình huống thiếu context, lỗi hook và nguồn đặc tả"
    - **Thiếu bank:** hook thường không đưa nội dung bank vào phiên và phiên tiếp tục; `context rules` báo `NO_BANK` qua stderr.
    - **Công tắc tắt:** chạy `context status` xem phần nào bị tắt, bật lại và đợi lần nạp tiếp theo.
    - **Ngoài Git project:** project rules và skills không có project để nạp; `index` vẫn có thể đưa phần global.
    - **File không đọc được:** file bị bỏ qua (có thể có thông báo stderr); các file khác vẫn xử lý bình thường.
    - **Context sub báo lỗi:** dòng `bank: context <sub> failed: <msg>` được đưa vào context thay cho nội dung phần đó.
    - **Role map không tìm thấy:** phiên có thể rơi về `main`; dùng `context role` để kiểm tra.
    - **Việc nền không chạy hoặc lỗi:** phiên vẫn tiếp tục; kiểm tra thông báo curate/sync và chạy `bank check`.

    **Nguồn và phạm vi:** `docs/spec/memory/README.md` (định nghĩa context, log, stub, sync), `docs/spec/memory/adapters.md` (event, nhánh lỗi, parity), `docs/spec/memory/role-context.md` (context theo vai trò), `hooks/hooks.json`, `config/defaults.json`. Hành vi thực tế phụ thuộc phiên bản CLI, cấu hình và dữ liệu bank; trang này không khẳng định mọi nhánh đã được live probe.

## Git hooks (`hooks/git/`)

Ngoài hook của CLI, `bank setup` cài ba git hook trong `hooks/git/` vào thư mục git hooks dùng chung của checkout:

| Git hook | Khi nào chạy | Việc thực hiện |
|---|---|---|
| `post-checkout` | Tạo worktree mới (`$1` là zero SHA) | Sao chép `graphify-out/` từ main checkout nếu `meta.json` khớp `HEAD`, hoặc chạy `graphify update`/`extract` và ghi dấu `graphify-out/meta.json`. |
| `post-commit` | Sau mỗi `git commit` | Ghi nhận commit vào sổ theo dõi qua `bank ledger add --action commit` (fail-open). |
| `post-merge` | Sau mỗi `git merge` | Ghi nhận merge qua `bank ledger add --action merge` (fail-open), rồi chạy `graphify extract` + `cluster-only` và cập nhật `graphify-out/meta.json`. |

Khi đích chưa có file hoặc đã là symlink của framework, `bank setup` tạo symlink trực tiếp. Nếu đích là một file hook thật của công cụ khác, setup giữ nguyên nội dung cũ và nối thêm khối chuỗi được đánh dấu `bank-hook-chain-start` / `bank-hook-chain-end` (chạy hook của framework ở chế độ fail-open); nếu đích là symlink lạ, setup báo `conflict` để bạn xử lý trước khi chạy lại.

## Thuật ngữ

Hook
:   Lệnh tự động chạy khi CLI phát ra một sự kiện vòng đời phiên (như `SessionStart`, `PreToolUse`, `SessionEnd`).

Context
:   Thông tin trích từ bank (`glossary`, `protocol`, `rules`, `skills`, `index`) được tiêm vào phiên để agent làm việc.

Guard
:   Bộ kiểm tra chạy tại các thời điểm trong phiên để chèn hướng dẫn vào context hoặc chặn hành động kèm lý do.

Stub
:   Phiếu tóm tắt có cấu trúc dựng từ transcript khi nén hội thoại hoặc đóng phiên, dùng để tìm phiên và làm tín hiệu cho curate.

Compaction
:   Quá trình CLI tóm tắt lịch sử hội thoại để giải phóng context (`PreCompact` chạy trước đó và matcher `compact` nạp lại context sau đó).

Role map
:   Ánh xạ vai trò (như `lead` hay `worker`) giúp hook/adapter chọn đúng bộ context và bật/tắt việc nền phù hợp.
