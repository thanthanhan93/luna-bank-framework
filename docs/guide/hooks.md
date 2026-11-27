# Hooks và session hoạt động như thế nào

**Hook** (điểm móc tự động chạy mỗi khi phiên AI đi qua một mốc sự kiện) là cầu nối đưa ngữ cảnh từ kho trí nhớ **bank** (kho lưu ghi chú, quy tắc và nhật ký của bạn) vào phiên làm việc, chặn lệnh sai, nhắc ghi nhật ký và lưu dấu vết phiên để **curate** (quy trình trích xuất kiến thức từ nhật ký) xử lý sau.
Trong Claude Code, các hook tự động kích hoạt xuyên suốt một **session** (phiên làm việc) từ lúc mở (`SessionStart`) qua từng lượt hỏi, tạo agent con, nén hội thoại, gọi công cụ cho tới lúc đóng (`SessionEnd`); hai **adapter** (bộ chuyển đổi sự kiện của CLI khác sang lệnh bank) cho `opencode` và `agy` gọi lại cùng bộ lệnh bank nhưng có vài khác biệt về sự kiện hỗ trợ.
Bạn không cần gọi hook bằng tay: bạn chỉ cần bật/tắt nhóm ngữ cảnh khi muốn (`bank context off|on`), kiểm tra sức khỏe bằng `bank check` và duyệt kết quả curate về sau.

## Vòng đời sự kiện của một session

```mermaid
flowchart TD
    S["1. SessionStart<br/>Nạp ngữ cảnh & việc nền"] --> P["2. UserPromptSubmit / Stop<br/>Canh ngữ cảnh, nhắc log & guard"]
    S --> A["3. SubagentStart<br/>Nạp luật, kỹ năng & guard cho agent con"]
    S --> C["4. PreCompact<br/>Ghi stub, xóa cảnh báo & guard"]
    S --> T["5. PreToolUse / PostToolUse<br/>Chặn lệnh sai & bơm hướng dẫn"]
    P --> E["6. SessionEnd<br/>Ghi stub cuối & đồng bộ bank"]
    A --> E
    C --> E
    T --> E
```

## Từng giai đoạn sự kiện của session

Mọi hook và **guard** (bộ kiểm tra tự động khai báo theo từng dự án hoặc toàn cục trong kho bank) đều theo nguyên tắc **fail-open** (khi lỗi hoặc quá thời gian chờ thì cho phiên chạy tiếp, không khóa cứng công việc) và **không bao giờ tự trả lời `allow`** để tránh ghi đè cổng xác nhận quyền của bạn.

### 1. Mở phiên (`SessionStart`)

Khi một phiên Claude Code bắt đầu, hệ thống chạy 3 nhóm lệnh theo **matcher** (bộ lọc kiểu mở phiên):

1. **Ngữ cảnh nền tảng (chỉ chạy ở `startup`, `clear`, `compact`):** nạp bảng thuật ngữ (`glossary`), quy trình dùng bank (`protocol`), mục lục ghi chú kiến thức (`index`) và chạy guard `subagent-start` (chỉ có tác dụng khi phiên là **worker** — agent thực thi do Orca điều phối). Khi mở lại (`resume`) hoặc tách nhánh (`fork`), nhóm này không chạy lại vì nội dung đã nằm sẵn trong lịch sử phiên.
2. **Ngữ cảnh động (chạy ở mọi kiểu `startup|resume|clear|compact|fork`):** nạp quy tắc dự án (`rules`), tình trạng công việc (`works` — mục **backlog** tức danh sách đầu việc đang nhận, số log chưa curate, cảnh báo đồng bộ/curate, danh sách **worktree** tức thư mục làm việc git tách nhánh cần dọn) và mục lục kỹ năng học được của dự án (`skills`). Các lệnh nạp `glossary`, `protocol`, `works`, `index`, `skills` đều có trần `10.000` ký tự ra **stdout** (luồng xuất chuẩn được bơm thẳng vào ngữ cảnh mô hình); riêng lệnh nạp `rules` trên Claude Code khi vượt `10.000` ký tự sẽ không cắt cụt giữa chừng mà liệt kê các file quy tắc vượt trần thành đường dẫn để agent tự đọc, còn chế độ nạp kèm quy tắc toàn cục (`--global`, dùng trên `opencode` và `agy`) không áp trần ký tự.
3. **Các việc nền (chạy ở mọi kiểu mở phiên):**
   - Đồng bộ **symlink** (liên kết mềm trỏ về thư mục gốc trong bank) cho kỹ năng học được vào thư mục kỹ năng của CLI và `.claude/skills/` trong dự án, tự thêm đường dẫn vào `.git/info/exclude`, đồng thời phát tín hiệu `reloadSkills: true` cho Claude Code khi dự án có kỹ năng liên kết.
   - Quét bù ngầm (`log-sweep`) các phiên trong `7` ngày gần nhất chưa có **stub** (phiếu tóm tắt phiên): phiên có tiến trình đã tắt (**PID** — mã tiến trình hệ điều hành đã chết) được quét bù ngay, phiên có PID còn sống được bỏ qua dù đã im lặng quá `2` giờ, và chỉ khi không truy được PID hệ thống mới dùng ngưỡng im lặng `2` giờ (tối đa `20` phiên mỗi lượt).
   - Đối chiếu PR đã gộp ở nền (`backlog sync`) để đóng mục backlog tương ứng.
   - Chụp dữ liệu đo lường hằng tuần (`audit snapshot`) khi đến hạn `7` ngày; nếu là phiên chính thì chạy tiếp bước chấm điểm cho tuần vừa kết thúc.
   - Kiểm tra ngưỡng kích hoạt curate nền (`curate-bg`).

!!! note "Khác biệt trên opencode và agy"
    - **opencode:** Không có sự kiện `SessionStart` rời; quét bù phiên cũ chạy ngay khi nạp plugin. Lần gọi hook `context` đầu tiên của phiên chính gom `glossary`, `protocol`, quy tắc toàn cục lẫn dự án (`rules --global`), `skills`, `index`, `works` theo đúng thứ tự đó rồi lưu đệm theo phiên, đồng thời đồng bộ kỹ năng (bỏ đầu ra) và khởi chạy ngầm `backlog sync`, `curate-bg`, `audit snapshot`. Nếu tra cứu phiên lỗi, adapter rơi về thư mục mặc định và không lưu đệm để thử lại ở lượt sau.
    - **agy:** Có `SessionStart` chạy đủ bộ ngữ cảnh (kèm `rules --global`) và 5 việc nền, bơm vào phiên dạng thông điệp hệ thống. Tuy nhiên `SessionStart` không chạy khi `--resume`; và khi chạy dưới lệnh mở của Orca (`ORCA_AGENT_LAUNCH`), mỗi lệnh ngữ cảnh chờ bản đồ vai trò tối đa `5` giây đúng bằng trần chờ `5` giây của adapter nên ngữ cảnh đầu phiên có thể bị rỗng.

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Khi mở phiên mới (`startup`), xóa ngữ cảnh (`clear`), nén xong (`compact`), mở lại (`resume`) hoặc tách nhánh (`fork`) |
| **Ai làm** | Claude Code gọi bộ lệnh nạp ngữ cảnh, đồng bộ kỹ năng, các tiến trình nền và guard khởi tạo cho worker |
| **Tác động lên agent** | Bơm ngữ cảnh vào phiên qua `stdout`, phát tín hiệu tải lại kỹ năng (`reloadSkills`), và bơm hướng dẫn đầu phiên nếu là worker |
| **Điều kiện chặn** | Thiếu thư mục bank (`NO_BANK`), vai trò worker trên Orca (cắt xuống chỉ còn luật và kỹ năng dự án), công tắc `bank context off`, hoặc chế độ `resume`/`fork` (bỏ nhóm 1 — ngữ cảnh nền tảng) |
| **Để lại gì** | Ngữ cảnh đầu phiên trong mô hình; symlink kỹ năng trong dự án và thư mục CLI; các file trạng thái nền dưới `bank:.cache/` |
| **Measure phủ** | `session-start-chars`, `session-start-composition`, `role-map-misses-per-week`, `sessions-per-week`, `sessions-per-cli-role-week` |
| **Cách kiểm** | `node bin/bank.mjs context status`, `node bin/bank.mjs context role`, `node bin/bank.mjs check` |

---

### 2. Gửi yêu cầu và kết thúc lượt (`UserPromptSubmit` và `Stop`)

Hai mốc này theo dõi nhịp độ hội thoại và kích thước ngữ cảnh trong suốt phiên:

- **`UserPromptSubmit`:** Chạy bộ kiểm tra kích thước ngữ cảnh và các guard đăng ký mốc `prompt-submit` (trần thời gian của host là `5` giây). Bộ kiểm tra tăng số lượt người dùng trong thư mục tạm của hệ điều hành; cứ mỗi `10` lượt, nếu chưa có log thực nào trong `work/<p>/log/` mới hơn thời điểm mở phiên, hook bơm một dòng nhắc viết log (dạng nhắc nhở nhẹ, không chặn lượt gửi). Đồng thời, hook đọc tối đa `1 MB` cuối của **transcript** (file ghi toàn bộ hội thoại) để tính tổng **token** (đơn vị đo dung lượng văn bản của mô hình) ở lần gọi gần nhất; nếu đạt từ `185.000` token trở lên, hook bơm cảnh báo yêu cầu viết log và đề nghị bạn chạy `/handoff` rồi `/clear`. Guard ở mốc này có thể **chặn lượt gửi** (`block`) kèm lý do hoặc **bơm hướng dẫn** (`inject`).
- **`Stop`:** Chạy lại kiểm tra kích thước ngữ cảnh khi cờ dừng đang bật và chưa có file đánh dấu đã cảnh báo trong phiên, nhằm nhắc ngưỡng `185.000` token đúng một lần thay vì lặp lại ở các lượt dừng tiếp theo.

!!! note "Khác biệt trên opencode và agy"
    - **opencode:** Hook `prompt` chỉ chạy guard `prompt-submit` (chặn bằng cách ném lỗi, bơm bằng cách nối thêm vào văn bản prompt; bỏ qua nếu prompt rỗng). Bộ kiểm tra kích thước ngữ cảnh và đếm lượt không chạy ở `prompt` mà chạy khi một lượt hoàn tất, dùng số token gom từ sự kiện kết thúc bước và giữ lại cảnh báo cho lần gọi ngữ cảnh tiếp theo.
    - **agy:** Không có `UserPromptSubmit`; sự kiện `PreInvocation` chạy trước mỗi lần gọi mô hình nên adapter chỉ chạy kiểm tra ngữ cảnh và guard `prompt-submit` ở lượt gọi đầu tiên (`invocation 0`, chỉ thấy lời nhắc đầu của một lượt chạy; khi guard chặn thì dừng lượt và hiện thông báo lỗi). Sự kiện `Stop` chạy kiểm tra ngữ cảnh và đồng bộ bank nền (nhưng có thể kích hoạt khi tạm dừng chờ agent con, và không chạy nếu phiên bị hủy do `denied_actions`).

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Mỗi lần bạn gửi tin nhắn mới (`UserPromptSubmit`) và khi mô hình kết thúc lượt trả lời (`Stop`) |
| **Ai làm** | Bộ kiểm tra kích thước ngữ cảnh (đếm lượt, đọc token transcript) và bộ điều phối guard cho mốc `prompt-submit` |
| **Tác động lên agent** | Bơm dòng nhắc ghi log hoặc cảnh báo đầy ngữ cảnh (`nudge`), bơm ngữ cảnh bổ sung (`inject`), hoặc chặn lượt gửi (`block`) |
| **Điều kiện chặn** | Phiên là worker trên Orca (bỏ qua kiểm tra kích thước và nhắc log); transcript chưa tạo xong ở lượt 1; hoặc file cờ cảnh báo đã tồn tại (với `Stop`) |
| **Để lại gì** | File đếm lượt `bank-turns-<sid>` và file cờ cảnh báo `bank-ctx-guard-<sid>` trong thư mục tạm của hệ điều hành; bản ghi tín hiệu guard dưới `bank:.cache/guards/` |
| **Measure phủ** | `guard-block-fires-per-session`, `guard-inject-fires-per-session`, `guard-pass-fail-and-top-5` |
| **Cách kiểm** | `node bin/bank.mjs guard list` |

---

### 3. Khởi tạo agent con (`SubagentStart`)

**Subagent** (agent con do phiên chính sinh ra để xử lý việc phụ) không nhận toàn bộ ngữ cảnh nặng của phiên chính.
Khi Claude Code sinh một agent con, `SubagentStart` chạy hai bước:

1. **Nạp ngữ cảnh rút gọn cho agent con (trần `10` giây):** gom quy tắc dự án và mục lục kỹ năng học được của dự án rồi bơm vào agent con qua **`additionalContext`** (trường JSON bơm thêm ngữ cảnh vào lời nhắc của mô hình; quy tắc toàn cục đã tới agent con qua symlink `~/.claude/rules/bank`). Nếu tổng độ dài chạm ngưỡng `10.000` ký tự, lệnh bỏ phần kỹ năng, giữ lại quy tắc và ghi cảnh báo ra **stderr** (luồng báo lỗi không bơm vào mô hình).
2. **Chạy guard `subagent-start` (trần `5` giây):** bơm hướng dẫn đầu phiên con (ví dụ giới hạn số lần gọi công cụ). Đối với worker độc lập do Orca mở ở cấp trên (`ORCA_TERMINAL_HANDLE`), cùng guard này chạy ở `SessionStart` kèm cờ đánh dấu worker cấp trên.

!!! note "Khác biệt trên opencode và agy"
    - **opencode:** Không có sự kiện `SubagentStart` riêng. Adapter nhận diện phiên con qua mã phiên cha (`parentID`) hoặc phiên worker qua `ORCA_TERMINAL_HANDLE` / `BANK_DISPATCH=1`, chỉ nạp ngữ cảnh rút gọn cho agent con (gồm cả quy tắc toàn cục lẫn dự án và kỹ năng), và chạy guard `subagent-start` đúng một lần ở lần gọi ngữ cảnh đầu tiên.
    - **agy:** Không có sự kiện `SubagentStart` và chưa có dấu hiệu phân biệt vai trò hay phiên cha, nên ngữ cảnh agent con và guard `subagent-start` không chạy; agent con tự kích hoạt `SessionStart` và nhận bộ ngữ cảnh chính.

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Ngay khi phiên chính sinh một agent con (`SubagentStart`), hoặc ở `SessionStart` với worker cấp trên của Orca |
| **Ai làm** | Lệnh nạp ngữ cảnh agent con và bộ điều phối guard cho mốc `subagent-start` |
| **Tác động lên agent** | Bơm quy tắc, kỹ năng rút gọn và hướng dẫn đầu phiên con qua `additionalContext` (không chặn khởi tạo) |
| **Điều kiện chặn** | Thiếu thư mục bank; công tắc `bank context off --subagent` tắt `rules` hoặc `skills`; hoặc trên `agy` (chưa có sự kiện) |
| **Để lại gì** | Ngữ cảnh rút gọn trong agent con; bản ghi tín hiệu guard dưới `bank:.cache/guards/`; mã phiên worker ghi vào `bank:.cache/role-map-worker-sessions` |
| **Measure phủ** | `role-map-misses-per-week`, `guard-inject-fires-per-session`, `sessions-per-cli-role-week` |
| **Cách kiểm** | `node bin/bank.mjs context status`, `node bin/bank.mjs guard list` |

---

### 4. Trước khi nén hội thoại (`PreCompact`)

**Compaction** (nén hội thoại khi cửa sổ ngữ cảnh gần đầy) tóm tắt lại lịch sử cũ.
Trước khi Claude Code nén, `PreCompact` chạy 3 bước:

1. **Ghi phiếu stub tạm thời:** cập nhật phiếu stub của phiên xuống `work/<p>/log/` từ transcript hiện tại để không mất dấu nếu phiên sau đó bị tắt đột ngột.
2. **Đặt lại bộ đếm cảnh báo:** xóa file cờ cảnh báo kích thước ngữ cảnh (`bank-ctx-guard-<sid>`), ghi mốc thời gian nén (`bank-ctx-compact-<sid>`) để không đọc nhầm số token trước khi nén, và in chỉ dẫn ra `stdout` dặn bộ tóm tắt bỏ qua cảnh báo `"Context <N>k tokens"` cùng lời khuyên `/handoff`, `/clear` đã lỗi thời.
3. **Chạy guard `pre-compact` (trần `5` giây):** cho phép guard đăng ký mốc này chặn việc nén (`block`) nếu điều kiện an toàn chưa đạt.

!!! note "Khác biệt trên opencode và agy"
    - **opencode:** Hook `compaction` xóa bộ đệm ngữ cảnh, xóa cảnh báo cũ và số token cũ, rồi gọi ngầm bước ghi stub. Mốc `pre-compact` không định tuyến cho guard vì ném lỗi ở hook nén sẽ làm dừng phiên chạy.
    - **agy:** Không có sự kiện `PreCompact`, nên cả 3 bước trên đều không chạy.

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Ngay trước khi hệ thống nén ngữ cảnh (thủ công bằng `/compact` hoặc nén tự động) |
| **Ai làm** | Bộ ghi stub phiên, bộ kiểm tra kích thước ngữ cảnh và bộ điều phối guard cho mốc `pre-compact` |
| **Tác động lên agent** | Đưa chỉ dẫn tóm tắt vào bộ nén qua `stdout`, hoặc chặn việc nén (`block`) nếu có guard kích hoạt |
| **Điều kiện chặn** | Phiên là worker trên Orca (bỏ qua ghi stub); thiếu bank hoặc không thuộc dự án git; `opencode` không chạy guard `pre-compact`; `agy` không có sự kiện |
| **Để lại gì** | File stub mới nhất trong `work/<p>/log/`; file mốc nén `bank-ctx-compact-<sid>` trong thư mục tạm của hệ điều hành; xóa file cờ `bank-ctx-guard-<sid>` |
| **Measure phủ** | `guard-block-fires-per-session`, `guard-pass-fail-and-top-5` |
| **Cách kiểm** | Kiểm tra sự xuất hiện của file `*-stub-*.md` trong `~/bank/work/<p>/log/` sau khi nén |

---

### 5. Trước và sau khi gọi công cụ (`PreToolUse` và `PostToolUse`)

Mọi thao tác công cụ của agent đi qua hai cửa kiểm soát:

- **`PreToolUse` (trước khi chạy công cụ):** gồm 3 cổng chạy độc lập để mỗi cổng chặn không phải chờ cổng khác:
  1. **Cổng bảo vệ git (`git-guard`, lọc lệnh `Bash`):** chặn lệnh `git checkout` / `git switch` đổi nhánh trực tiếp trên thư mục gốc (`main checkout`) vì nhiều phiên dùng chung; chặn `git push` lên nhánh có PR đã gộp (`MERGED`) mà không có PR đang mở (`OPEN`). Riêng với `git worktree add -b <nhánh>`, nếu nhánh chưa gắn với mục backlog nào, cổng này **không chặn** mà bơm một dòng nhắc tạo và nhận mục backlog.
  2. **Cổng gỡ cô lập agent (`agent-isolation`, lọc lệnh `Agent`):** gỡ bỏ tham số `isolation` khỏi lệnh gọi agent con thuộc các vai trò framework (`explore`, `researcher`, `thinker`, `reviewer`, `dumbee`, `implementer`) hoặc khi yêu cầu đã trỏ vào `.worktrees/`, trả về **`updatedInput`** (trường JSON thay thế toàn bộ tham số đầu vào của lời gọi công cụ) để tránh tạo worktree lồng nhau.
  3. **Guard `before-tool` (mọi công cụ, trần host `5` giây):** chạy song song mọi guard đăng ký mốc này để chặn lệnh vi phạm (`deny`), chẳng hạn chặn agent con gọi lồng thêm agent con hoặc vượt hạn mức đọc.
- **`PostToolUse` (sau khi công cụ chạy thành công):** chạy guard `after-tool` (trần host `5` giây) để bơm hướng dẫn nhẹ (`nudge`/`inject`) vào `additionalContext`, ví dụ nhắc kéo `main` sau khi gộp PR, báo đã dùng 80% hạn mức đọc, hoặc gợi ý kỹ năng và công cụ tìm kiếm phù hợp.

!!! note "Khác biệt trên opencode và agy"
    - **opencode:** Hook trước lệnh chuẩn hóa tên công cụ (`shell`/`bash` thành `Bash`) và khóa tham số sang **`snake_case`** (kiểu đặt tên viết thường ngăn cách bằng dấu gạch dưới), chạy song song cổng bảo vệ git và guard `before-tool`. Nếu cổng bảo vệ git từ chối thì ném lỗi chặn trực tiếp ngay lập tức (không lưu đệm); riêng phán quyết chặn từ guard `before-tool` được lưu đệm cho hook đánh giá quyền phòng trường hợp lỗi bị nuốt. Hook sau lệnh bỏ qua lệnh lỗi (`exit != 0`) hoặc kết quả không phải mảng, rồi nối hướng dẫn bơm thêm vào kết quả công cụ. Không có cổng gỡ cô lập agent.
    - **agy:** Chuẩn hóa tên công cụ (`run_command` → `Bash`, `read_file` → `Read`, `write_file` → `Write`, `edit_file` → `Edit`, `invoke_subagent` → `Agent`). `PreToolUse` chạy song song cổng bảo vệ git và guard `before-tool`, chỉ in quyết định từ chối (`deny`) khi chặn và **không in gì** khi cho qua (vì in JSON trống `{}` cũng làm `agy` chặn lệnh). Không có cổng gỡ cô lập agent, và không có kênh bơm `additionalContext` ở cả `PreToolUse` lẫn `PostToolUse` (guard vẫn chạy và ghi tín hiệu).

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Ngay trước (`PreToolUse`) và ngay sau khi một lời gọi công cụ thành công (`PostToolUse`) |
| **Ai làm** | Cổng bảo vệ git, cổng gỡ cô lập agent và bộ điều phối guard (`before-tool`, `after-tool`) |
| **Tác động lên agent** | Chặn lệnh (`deny`), chỉnh tham số lệnh (`updatedInput`), hoặc bơm nhắc nhở nhẹ sau lệnh (`inject`/`nudge`); không bao giờ trả `allow` |
| **Điều kiện chặn** | Mọi lỗi hoặc quá hạn (tổng ngân sách bộ điều phối `4` giây, mỗi kiểm tra guard nhận tối đa `3` giây tức `75%` ngân sách điều phối, host `5` giây; mức `2` giây chỉ là mặc định khi chạy kiểm tra độc lập) đều **fail-open** cho lệnh đi qua |
| **Để lại gì** | Phán quyết chặn, tham số chỉnh sửa hoặc dòng nhắc gửi tới mô hình; nhật ký tín hiệu `bank:.cache/guards/<p>/<date>-<sid8>.jsonl` và thư mục trạng thái riêng của từng guard dưới `bank:.cache/guard-state/` |
| **Measure phủ** | `guard-block-fires-per-session`, `guard-inject-fires-per-session`, `guard-pass-fail-and-top-5`, `tool-errors-per-session` |
| **Cách kiểm** | `node bin/bank.mjs guard list` hoặc `node bin/bank.mjs guard show <id>` |

---

### 6. Đóng phiên (`SessionEnd`)

Khi bạn thoát phiên Claude Code, `SessionEnd` chạy hai bước tuần tự trong giới hạn `10` giây — ghi stub trước, đồng bộ bank sau — để bản đồng bộ luôn chứa stub vừa đóng:

1. **Ghi stub và đóng dấu log (`log-stub`):** quét transcript của phiên (bỏ qua văn bản trả lời của trợ lý), ghi tổng số lượt người dùng (`user turns`), tổng số lần gọi công cụ (`tool uses: <N>` — chỉ ghi tổng số, không liệt kê từng công cụ), tối đa `8` dòng lời nhắc người dùng đã lọc bí mật, lệnh bị từ chối (`denied:`), các thao tác ghi vào bank (`bank writes:`), file đã sửa/đọc (trần `4 KB`), mục bank đã dùng (trần `4 KB`) và mục `signals:` thống kê lỗi công cụ. Lệnh ghi hoặc ghi đè `work/<p>/log/<date>-<hhmm>-stub-<sid8>.md` kèm mốc `started:` và `closed:` (ghi ngay cả khi phiên đã tự viết log thực). Nếu phiên có viết log thực qua `Write`/`Edit`, lệnh đóng dấu thêm `session:`, `cwd:` và `closed:` vào **frontmatter** (khối siêu dữ liệu YAML đầu file Markdown) của file log đó để curate gom ngay mà không cần đợi `2` giờ.
2. **Đồng bộ bank nền (`sync --bg`):** khởi chạy tiến trình tách rời để quét lộ bí mật, tạo một **commit** (bản ghi thay đổi git) trong kho bank và đẩy lên **remote** (kho git từ xa). Nếu có file chứa bí mật bị giữ lại hoặc đẩy lên lỗi, lý do được ghi vào `bank:.cache/sync-fail` để `context works` báo ở phiên sau.

!!! note "Khác biệt trên opencode và agy"
    - **opencode:** Ghi stub ở mỗi cuối lượt và khi nén. Khi tiến trình đóng (`location.shutdown`), adapter tách một tiến trình con chạy tuần tự bước ghi stub đóng dấu `closed:` cho mọi phiên chính đã mở rồi mới gọi đồng bộ bank nền.
    - **agy:** Chưa có sự kiện `SessionEnd` và chưa có bộ đọc transcript cho `agy`, nên phiên `agy` không ghi được stub; adapter dùng sự kiện `Stop` để gọi đồng bộ bank nền thay thế.

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Khi đóng phiên làm việc (`SessionEnd`); nếu tiến trình bị tắt đột ngột, tiến trình quét bù `log-sweep` ở phiên sau sẽ ghi stub bổ sung |
| **Ai làm** | Bộ ghi stub phiên và tiến trình đồng bộ git nền của bank |
| **Tác động lên agent** | Không tác động lên mô hình (phiên đã kết thúc) |
| **Điều kiện chặn** | Thiếu bank; phiên là worker trên Orca; thư mục làm việc nằm dưới `/tmp` (khi bank không nằm trong `/tmp`); không thuộc dự án git; hoặc transcript không có văn bản người dùng thực |
| **Để lại gì** | File stub đã đóng dấu `closed:` trong `work/<p>/log/`; frontmatter `session:`/`cwd:`/`closed:` trong log thực; 1 commit trong bank (hoặc `bank:.cache/sync-fail` nếu lỗi) |
| **Measure phủ** | `tool-errors-per-session`, `sessions-per-week`, `sessions-per-cli-role-week` |
| **Cách kiểm** | Xem file `*-stub-*.md` mới nhất trong `~/bank/work/<p>/log/` và kiểm tra `git -C ~/bank log -1 --oneline` |

## Khi hook không chạy

### Phân quyền theo vai trò Orca (`ORCA_TERMINAL_HANDLE`)

Khi Orca mở một phiên với biến môi trường `ORCA_TERMINAL_HANDLE`, hook tra cứu **role-map** (bản đồ ánh xạ mã terminal sang vai trò dưới `bank:.cache/role-map/<handle>.json`).
Nếu có thêm biến `ORCA_AGENT_LAUNCH`, hook chờ và hỏi lại tối đa `5` giây; quá hạn mà vẫn thiếu thì ghi nhận hụt vào `role-map-misses.jsonl` và rơi về chế độ phiên chính (`main`).

| Trường hợp | Hook bị bỏ qua | Cách xử lý |
|---|---|---|
| Vai trò **worker** (`reviewer`, `implementer`, `researcher`, `thinker`, `dumbee`, `comment-sicko`, `thermo-nuclear-reviewer`, `poteto-agent`) | Bỏ `glossary`, `protocol`, `index`, `works`, kiểm tra kích thước ngữ cảnh, `log-stub`, `curate-bg`, `audit snapshot`; chỉ giữ quy tắc dự án, kỹ năng dự án và guard `subagent-start` | Chủ đích để tiết kiệm ngữ cảnh và không tạo stub/curate trùng từ phiên phụ; không cần làm gì |
| Vai trò **lead** (phiên điều phối chính, `mode: main`) | Không bị cắt: chạy đủ ngữ cảnh chính, `log-stub` và các việc nền (ghi đè cả cờ cũ `BANK_DISPATCH=1` trên `opencode`) | Không cần làm gì |
| Phiên con (`parentID`) hoặc `BANK_DISPATCH=1` trên `opencode` | Chỉ nhận ngữ cảnh agent con và guard `subagent-start`; bỏ đồng bộ kỹ năng, `log-stub`, `curate-bg`, `audit snapshot` | Chủ đích cho phiên con; nếu cần ngữ cảnh chính hãy đăng ký vai trò `lead` |

### Thiếu kho bank (`NO_BANK`)

| Trường hợp | Hành vi thực tế | Cách mở lại |
|---|---|---|
| Các lệnh hook nóng (`context`, `context-check`, `log-stub`, `log-sweep --bg`, `backlog sync --bg`, `audit snapshot --due --bg`, `curate-bg`, `guard run`) | Thoát `0` im lặng để không làm gián đoạn phiên làm việc (riêng `context rules` ghi thông báo `NO_BANK` ra `stderr`, không bơm vào mô hình) | Clone kho `luna-knowledge-bank`, khai báo `MEMORY_BANK` hoặc chạy `node bin/bank.mjs setup` |
| Các lệnh tương tác (`bank backlog list`, `bank guard list`, `bank ledger` chế độ đọc) | In thông báo `NO_BANK` ra `stderr` và thoát mã `2` (riêng `bank context status`/`off`/`on` in ra `stdout` và thoát `0`; `bank ledger add` là lệnh ghi fail-open thoát `0`) | Thiết lập đúng đường dẫn bank như trên |

### Tiến trình nền tự sinh (`BANK_BG`) và công tắc ngữ cảnh

| Trường hợp | Hook bị bỏ qua | Cách xử lý |
|---|---|---|
| `BANK_BG=1` đang bật | `curate-bg` thoát `0` im lặng (dùng cho tiến trình con do curate sinh ra để tránh đẻ nhánh vô tận) | Tự động quản lý; chỉ kiểm tra lại nếu bạn vô tình đặt `BANK_BG=1` trong shell cá nhân |
| Công tắc `bank context off` / `bank context off --subagent` | Bỏ qua từng phần bị tắt (`rules`, `works`, `index`, `skills` cho phiên chính; `rules`, `skills` cho agent con). `glossary` và `protocol` luôn bật | Chạy `node bin/bank.mjs context status` để xem mục đang tắt và `node bin/bank.mjs context on <tên>` để bật lại |
| Thư mục làm việc nằm dưới `/tmp` hoặc thư mục tạm của hệ điều hành | `log-stub` bỏ qua, không ghi stub vào bank (trừ khi chính bank cũng đặt dưới thư mục tạm khi chạy kiểm thử) | Chủ đích để phiên nháp trong thư mục tạm không làm rác nhật ký bank |

## Bank và máy thay đổi gì

### (a) Không gian tạm trên máy và vùng cache (không đi vào lịch sử git của bank)

Toàn bộ các file dưới `bank:.cache/` nằm trong `.gitignore` tự động; các file trong thư mục tạm của hệ điều hành biến mất khi khởi động lại máy.

| Nó là gì (dễ hiểu) | Nằm ở đâu | Ai đọc nó |
|---|---|---|
| Bộ đếm lượt người dùng, cờ cảnh báo kích thước và mốc thời gian nén của phiên | Thư mục tạm của hệ điều hành (`bank-turns-<sid>`, `bank-ctx-guard-<sid>`, `bank-ctx-compact-<sid>`) | Bộ kiểm tra kích thước ngữ cảnh ở `UserPromptSubmit`, `Stop`, `PreCompact` |
| Bản đồ vai trò theo tay cầm Orca, nhật ký tra cứu hụt và danh sách phiên worker | `bank:.cache/role-map/<handle>.json`, `role-map-misses.jsonl`, `role-map-worker-sessions` | Các lệnh ngữ cảnh, kiểm tra kích thước, ghi stub, điều phối guard, curate nền, audit |
| Nhật ký chạy/bắn/lỗi của guard (giữ `30` ngày) và thư mục trạng thái riêng của từng guard | `bank:.cache/guards/<p>/<date>-<sid8>.jsonl`, `bank:.cache/guard-state/<scope>/<id>/` | `guard list`, `bank check`, các guard có script kiểm tra, audit |
| Sổ phiên đã quét và thư mục khóa chạy nền của `log-sweep` | `bank:.cache/sweep-seen`, `bank:.cache/sweep/bg.lock/` | Tiến trình quét bù `log-sweep` |
| Danh sách mục ngữ cảnh đang tắt của phiên chính và agent con | `bank:.cache/context-off`, `bank:.cache/context-off-subagent` | Các lệnh nạp ngữ cảnh và `context status` |
| Bộ đệm trạng thái PR của backlog, lỗi đồng bộ cuối cùng và bảng PID phiên `opencode` | `bank:.cache/backlog-sync.json`, `bank:.cache/sync-fail`, `bank:.cache/opencode-sessions/<pid>.json` | Đồng bộ backlog, `context works`, bộ kiểm tra phiên đã kết thúc |
| Khóa chụp audit hằng tuần và trạng thái chạy curate nền | `bank:.cache/audit/`, `bank:.cache/curate/` | Chụp audit, `curate-bg`, `context works` |
| Symlink kỹ năng học được trong dự án và thư mục kỹ năng CLI | `<checkout>/.claude/skills/<name>`, `.git/info/exclude`, `~/.claude/skills/<name>` | CLI khi nạp kỹ năng cho agent |

### (b) Dữ liệu thật ghi vào bank (được git theo dõi và đồng bộ)

| Nó là gì (dễ hiểu) | Nằm ở đâu | Ai đọc nó |
|---|---|---|
| Phiếu tóm tắt phiên (`stub`) ghi ở `PreCompact`, `SessionEnd` hoặc quét bù bởi `log-sweep` | `work/<p>/log/<date>-<hhmm>-stub-<sid8>.md` | Curate, `context works`, audit (`tool-errors-per-session`) |
| Dấu `session:`, `cwd:` và `closed:` bổ sung vào frontmatter của file log thực | `work/<p>/log/*.md` | Bộ đánh dấu log đã xong (`settled`), curate |
| Mục backlog tự động chuyển sang hoàn tất khi PR đã gộp và dòng sự kiện kèm theo | `work/<p>/backlog/done/*.md`, `work/<p>/ledger/*.jsonl` | `backlog list`, `context works`, audit |
| Các dòng lịch sử chụp hằng tuần do `audit snapshot --due --bg` ghi thêm | `audit/history.jsonl` | `bank audit report` |
| Commit tự động gom các thay đổi cuối phiên khi `sync --bg` chạy | Lịch sử git của kho bank | Đồng bộ giữa các máy và làm mốc lịch sử cho audit |

## Đo và kiểm

### Các chỉ số đo lường phủ hooks và session

| Mã chỉ số | Câu hỏi nó trả lời |
|---|---|
| `session-start-chars` | Tổng số ký tự nạp vào đầu phiên cho mỗi **scope** (phạm vi toàn cục hoặc từng dự án) là bao nhiêu? |
| `session-start-composition` | Dung lượng ngữ cảnh đầu phiên chia theo từng thành phần (`rules`, `works`, `index`, `skills`) là bao nhiêu ký tự? |
| `role-map-misses-per-week` | Mỗi tuần có bao nhiêu lần tra cứu `role-map` bị hụt (rơi về `main`), thời gian chờ trung vị và nguồn gọi là gì? |
| `sessions-per-week` | Mỗi tuần có bao nhiêu phiên phân biệt trên từng nền tảng (`claude-code`, `opencode`, `agy`)? |
| `sessions-per-cli-role-week` | Số phiên gốc mỗi tuần chia theo từng cặp nền tảng và vai trò (`main`, `reviewer`, `implementer`, ...) là bao nhiêu? |
| `guard-block-fires-per-session` | Trung bình mỗi phiên có bao nhiêu lần guard chặn lệnh (`effect: block`), chia theo từng guard và nền tảng? |
| `guard-inject-fires-per-session` | Trung bình mỗi phiên có bao nhiêu lần guard bơm hướng dẫn (`effect: inject`), chia theo từng guard và nền tảng? |
| `guard-pass-fail-and-top-5` | Tỷ lệ pass/fail của guard mỗi tuần và 5 guard bắn nhiều nhất là gì? |
| `tool-errors-per-session` | Dựa trên mục `signals:` trong stub, trung bình mỗi phiên gặp bao nhiêu lỗi công cụ, tỷ lệ phiên có lỗi và 6 nhóm lỗi hàng đầu là gì? |

### Cách kiểm tra hệ thống đang chạy đúng

Các lệnh chỉ đọc dưới đây đều thoát mã `0` khi chạy đúng; ví dụ bên dưới trình bày khuôn dạng đầu ra chuẩn:

1. **Xem công tắc bật/tắt ngữ cảnh đầu phiên:**
   ```sh
   node bin/bank.mjs context status
   ```
   Khuôn dạng đầu ra đúng (mã thoát `0`):
   ```text
   main off: <danh sách mục tắt hoặc none>; on: <danh sách mục bật>
   subagent off: <danh sách mục tắt hoặc none>; on: <danh sách mục bật>
   note: rules = project rules (opencode: also global rules); skills = project learned skills; ...
   ```

2. **Kiểm tra vai trò Orca mà hook nhận diện cho terminal của bạn:**
   ```sh
   node bin/bank.mjs context role
   ```
   Đầu ra đúng ở terminal thường khi không đặt `ORCA_TERMINAL_HANDLE` (mã thoát `0`):
   ```json
   {"hit":false,"role":null,"mode":"main"}
   ```
   (Trong terminal worker do Orca mở, kết quả trả về `"hit":true`, `"role":"<tên vai trò>"`, `"mode":"worker"`.)

3. **Xem danh sách guard đang hoạt động cùng số lần chạy, bắn và lỗi:**
   ```sh
   node bin/bank.mjs guard list
   ```
   Khuôn dạng đầu ra đúng (mã thoát `0`, mỗi dòng một guard):
   ```text
   id  scope  effect  runs  fires  errors  last  behaviour
   <guard-id>  <global|project>  <block|inject>  <số lần chạy>  <số lần bắn>  <số lỗi>  <YYYY-MM-DD|->  <mô tả ngắn>
   ```
   (Lệnh `node bin/bank.mjs guard show <id>` xem chi tiết khai báo của một guard — chưa kiểm chứng khuôn dạng đầu ra.)

4. **Kiểm tra tổng thể kích thước ngữ cảnh, trạng thái guard và kỹ năng:**
   ```sh
   node bin/bank.mjs check
   ```
   Khuôn dạng đầu ra đúng (mã thoát `0`):
   ```text
   bank check: 0 error, <N> warn
   [Guards] <N>
   [Context size] <N>
   [Skills] <N>
   ```
   Trạng thái khỏe cần đạt `0 error`; các dòng dưới `[Context size]` báo sớm khi tổng dung lượng đầu phiên chạm ngưỡng cảnh báo.

## Nguồn

- Khai báo toàn bộ hook Claude Code (matcher, thứ tự lệnh, timeout): `hooks/hooks.json:1-193`
- Bản đồ luồng hook và phiên: `docs/map/hooks-and-sessions.md:1-27`
- Đặc tả adapter và bảng parity giữa Claude Code, opencode, agy: `docs/spec/memory/adapters.md:1-230`
- Tài liệu và mã nguồn adapter `agy` cùng danh sách khoảng trống parity: `adapters/agy/README.md:1-37`, `adapters/agy/bank.mjs:1-92`
- Tiêu chuẩn thiết kế hook (boundary, guard-first, deadline, không trả `allow`, hot path): `docs/policies/hook-standards.md:1-21`
- Adapter `opencode` (bộ đệm `sys`, `context`, `prompt`, `execute.before`, `permission.evaluate`, `execute.after`, `compaction`, `location.shutdown`, `watchTurns`): `adapters/opencode/bank.js:1-366`
- Nạp ngữ cảnh đầu phiên, trần ký tự `rules`, công tắc `off|on|status`, `context subagent` và `context role`: `bin/feature/context.mjs:1-239`, `bin/entity/context-switch.mjs:1-24`
- Kiểm tra kích thước ngữ cảnh `185k`, nhắc log mỗi `10` lượt và chỉ dẫn trước khi nén: `bin/feature/context-check.mjs:1-67`, `bin/infra/hook.mjs:1-3`
- Ghi phiếu `stub`, định dạng `tool uses: <N>` và các mục stub, quét tín hiệu lỗi và đóng dấu frontmatter log thực: `bin/feature/log-stub.mjs:1-261`, `bin/entity/stub.mjs:1-138`
- Quét bù phiên chưa đóng (`log-sweep`, ngưỡng `7` ngày, tối đa `20` phiên, thư mục khóa `bg.lock`, luật PID sống/chết và im lặng `2` giờ): `bin/feature/log-sweep.mjs:1-110`, `bin/cmd/log-sweep.mjs:1-14`, `bin/infra/lock.mjs:7-41`, `bin/entity/log-list.mjs:21-80`
- Chặn lệnh git và nhắc tạo backlog khi thêm worktree: `bin/feature/git-guard.mjs:1-70`
- Gỡ tham số `isolation` của công cụ `Agent`: `bin/feature/agent-isolation.mjs:1-17`
- Đồng bộ symlink kỹ năng học được và phát tín hiệu `reloadSkills`: `bin/feature/skills-sync.mjs:1-73`, `bin/cmd/skills-sync.mjs:1-18`
- Bộ điều phối guard, ngân sách thời gian (`floor(budget * 0.75)` và mặc định độc lập `2000 ms`), biên soạn phản hồi, bản ghi tín hiệu và vòng đời giữ `30` ngày: `bin/feature/guard-dispatch.mjs:1-147`, `bin/feature/guard-check.mjs:12,69,113`, `bin/feature/guard-reply.mjs:1-36`, `bin/cmd/guard.mjs:1-50`, `bin/entity/guard.mjs:9-24`, `bin/entity/guard-signal.mjs:1-78`
- Bản đồ vai trò Orca (`ROLE_MODES`, tra cứu chờ, ghi nhận hụt, đánh dấu phiên worker): `bin/entity/role-map.mjs:9-125`
- Cổng thoát `BANK_BG`, `NO_BANK`, chạy nền `curate-bg`, `backlog sync --bg`, `audit snapshot --due --bg`, `sync --bg`, `ledger` và đường dẫn `.cache`: `bin/infra/util.mjs:18-20`, `bin/infra/roots.mjs:8-13`, `bin/bank.mjs:28-32`, `bin/feature/curate/bg.mjs:102-148`, `bin/feature/backlog.mjs:466-492`, `bin/feature/backlog-sync.mjs:1-70`, `bin/feature/audit-snapshot.mjs:12-94`, `bin/feature/sync.mjs:26-96`, `bin/cmd/sync.mjs:1-14`, `bin/feature/ledger.mjs:25-98`, `bin/entity/cache.mjs:5-49`
- Cấu hình mặc định (`warn_tokens`, `turn_nudge_turns`, `out_max_chars`, `guard_dispatch_ms`, `role_map_wait_ms`, `session_idle_ms`, `sweep_days`, `sweep_cap_sessions`, `snapshot_days`, `signal_days`): `config/defaults.json:2-90`
- Đặc tả và mã nguồn các chỉ số đo lường audit: `docs/spec/audit/instruments.md:18-44`, `docs/spec/audit/instruments.md:170-186`, `docs/spec/audit/instruments.md:318-329`, `bin/feature/audit/measure/session-start-chars.mjs`, `bin/feature/audit/measure/session-start-composition.mjs`, `bin/feature/audit/measure/role-map-misses-per-week.mjs`, `bin/feature/audit/measure/sessions-per-week.mjs`, `bin/feature/audit/measure/sessions-per-cli-role-week.mjs`, `bin/feature/audit/measure/guard-block-fires-per-session.mjs`, `bin/feature/audit/measure/guard-inject-fires-per-session.mjs`, `bin/feature/audit/measure/guard-pass-fail-and-top-5.mjs`, `bin/feature/audit/measure/tool-errors-per-session.mjs`
