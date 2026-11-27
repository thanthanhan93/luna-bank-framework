# Hooks và session hoạt động như thế nào

**Hook** (điểm móc tự động chạy mỗi khi phiên AI bước qua một mốc sự kiện) là cầu nối đưa ngữ cảnh từ kho trí nhớ **bank** vào phiên làm việc, chặn lệnh sai, nhắc ghi nhật ký và lưu lại dấu vết phiên để **curate** xử lý sau.
Trong Claude Code, các hook tự động kích hoạt xuyên suốt một **session** (phiên làm việc) từ lúc mở (`SessionStart`) qua từng lượt hỏi, gọi công cụ, tạo agent con, nén hội thoại cho tới lúc đóng (`SessionEnd`); hai **adapter** (bộ chuyển đổi sự kiện) cho `opencode` và `agy` gọi lại cùng bộ lệnh `bank` nhưng có vài khác biệt về sự kiện hỗ trợ.
Bạn không cần gọi hook bằng tay: bạn chỉ cần bật/tắt nhóm ngữ cảnh khi cần (`bank context off|on`), kiểm tra cảnh báo bằng `bank check` và duyệt kết quả curate sau này.

## Vòng đời sự kiện của một session

```mermaid
flowchart TD
    S["1. SessionStart<br/>Nạp ngữ cảnh & việc nền"] --> P["2. UserPromptSubmit / Stop<br/>Canh ngữ cảnh, nhắc log & guard"]
    S --> T["3. PreToolUse / PostToolUse<br/>Chặn lệnh sai & bơm hướng dẫn"]
    S --> A["4. SubagentStart<br/>Nạp luật, kỹ năng & guard cho agent con"]
    S --> C["5. PreCompact<br/>Ghi stub, xóa cảnh báo & guard"]
    P --> E["6. SessionEnd<br/>Ghi stub cuối & đồng bộ bank"]
    T --> E
    A --> E
    C --> E
```

## Từng giai đoạn sự kiện của session

### 1. Mở phiên (`SessionStart`)

Khi một phiên Claude Code bắt đầu, `hooks/hooks.json` chạy 3 nhóm lệnh song song theo **matcher** (bộ lọc kiểu mở phiên):

1. **Ngữ cảnh nền tảng (chỉ chạy ở `startup`, `clear`, `compact`):** `context glossary` (bảng thuật ngữ), `context protocol` (quy trình dùng bank), `context index` (mục lục ghi chú kiến thức) và `guard run subagent-start --cli claude` (chỉ có tác dụng khi phiên là **worker** — agent thực thi do Orca điều phối). Khi mở lại (`resume`) hoặc tách nhánh (`fork`), bộ này không chạy lại vì nội dung đã nằm sẵn trong lịch sử phiên.
2. **Ngữ cảnh động (chạy ở mọi kiểu `startup|resume|clear|compact|fork`):** `context rules` (quy tắc dự án), `context works` (mục backlog đang nhận, số log chưa curate, cảnh báo đồng bộ/curate, danh sách worktree cần dọn) và `context skills` (mục lục kỹ năng học được của dự án). Mỗi lệnh `context` bị trần `10.000` ký tự ra **stdout** (luồng xuất chuẩn được bơm thẳng vào ngữ cảnh mô hình).
3. **Các việc nền (chạy ở mọi kiểu mở phiên):** `skills-sync --hook` đồng bộ symlink kỹ năng học được vào thư mục kỹ năng của CLI và `.claude/skills/` trong repo (thêm đường dẫn vào `.git/info/exclude`, in `reloadSkills: true` khi dự án có kỹ năng); `log-sweep --bg` quét ngầm các phiên cũ trong `7` ngày đã im lặng quá `2` giờ nhưng chưa có **stub** (phiếu tóm tắt phiên), tối đa `20` phiên mỗi lượt; `backlog sync --bg` đối chiếu PR đã gộp để đóng mục backlog; `audit snapshot --due --bg` chụp dữ liệu đo lường hằng tuần khi đến hạn `7` ngày (nếu là phiên chính, chạy tiếp `audit judge` cho tuần vừa kết thúc); `curate-bg --quiet` kiểm tra ngưỡng kích hoạt curate nền.

!!! note "Khác biệt trên opencode và agy"
    - **opencode:** Không có sự kiện `SessionStart` rời; `log-sweep --bg` chạy ngay khi nạp plugin (`setup`). Lần gọi hook `context` đầu tiên của phiên chính gom `glossary`, `protocol`, `rules --global`, `skills`, `index`, `works` theo đúng thứ tự đó rồi lưu đệm theo phiên, đồng thời chạy `skills-sync` (bỏ đầu ra) và khởi chạy ngầm `backlog sync`, `curate-bg`, `audit snapshot`. Nếu tra cứu phiên lỗi, adapter rơi về thư mục mặc định và không lưu đệm để thử lại ở lượt sau.
    - **agy:** Có `SessionStart` chạy đủ bộ `context` (kèm `rules --global`) và 5 việc nền, trả về dạng `injectSteps`. Tuy nhiên `SessionStart` không chạy khi `--resume`; và khi chạy dưới lệnh mở của Orca (`ORCA_AGENT_LAUNCH`), mỗi lệnh `context` chờ bản đồ vai trò tối đa `5` giây đúng bằng trần timeout `5` giây của adapter nên ngữ cảnh đầu phiên có thể bị rỗng.

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Khi mở phiên mới (`startup`), xóa ngữ cảnh (`clear`), nén xong (`compact`), mở lại (`resume`) hoặc tách nhánh (`fork`) |
| **Ai làm** | Claude Code gọi các lệnh `context`, `skills-sync --hook`, `log-sweep --bg`, `backlog sync --bg`, `audit snapshot --due --bg`, `curate-bg --quiet` và `guard run subagent-start` |
| **Điều kiện chặn** | Thiếu thư mục bank (`NO_BANK`), vai trò worker trên Orca (cắt xuống chỉ còn luật và kỹ năng), công tắc `bank context off`, hoặc chế độ `resume`/`fork` (bỏ nhóm 0) |
| **Để lại gì** | Ngữ cảnh đầu phiên bơm vào mô hình; symlink kỹ năng trong repo và thư mục CLI; các file trạng thái nền dưới `bank:.cache/` |
| **Measure phủ** | `session-start-chars`, `session-start-composition`, `role-map-misses-per-week`, `sessions-per-week`, `sessions-per-cli-role-week` |
| **Cách kiểm** | `node bin/bank.mjs context status`, `node bin/bank.mjs context role`, `node bin/bank.mjs check` |

---

### 2. Gửi yêu cầu và kết thúc lượt (`UserPromptSubmit` và `Stop`)

Hai mốc này theo dõi nhịp độ hội thoại trong suốt phiên:

- **`UserPromptSubmit`:** Chạy `context-check` và `guard run prompt-submit --cli claude` (timeout `5` giây). `context-check` tăng bộ đếm lượt người dùng trong thư mục tạm của hệ điều hành (`os.tmpdir()`); cứ mỗi `10` lượt (`context.turn_nudge_turns`), nếu chưa có log thực nào trong `work/<p>/log/` mới hơn thời điểm mở phiên, hook bơm một dòng nhắc viết log vào `additionalContext`. Đồng thời, `context-check` đọc phần cuối transcript (tối đa `1 MB`) để tính tổng token của lần gọi mô hình gần nhất; nếu đạt từ `185.000` token (`context.warn_tokens`) trở lên, hook bơm cảnh báo yêu cầu viết log và đề nghị bạn chạy `/handoff` rồi `/clear`.
- **`Stop`:** Chạy lại `context-check` (chỉ khi `stop_hook_active` bật và chưa đánh dấu đã cảnh báo trong phiên) để nhắc ngưỡng `185.000` token đúng một lần bằng file cờ đánh dấu, tránh lặp lại ở các lượt dừng tiếp theo.

!!! note "Khác biệt trên opencode và agy"
    - **opencode:** Hook `prompt` chỉ chạy `guard run prompt-submit --cli opencode` (chặn bằng cách ném lỗi `throw`, bơm bằng cách nối thêm vào văn bản prompt; bỏ qua nếu prompt rỗng). `context-check` không chạy ở `prompt` mà chạy khi một lượt hoàn tất (`session.execution.succeeded`), dùng số token gom từ `session.step.ended` và giữ lại cảnh báo cho lần gọi `context` tiếp theo.
    - **agy:** Không có `UserPromptSubmit`; sự kiện `PreInvocation` chạy trước mỗi lần gọi mô hình nên adapter chỉ chạy `context-check` và `guard run prompt-submit` ở `invocation 0` (chỉ thấy lời nhắc đầu tiên của một lượt chạy). Sự kiện `Stop` chạy `context-check` và `sync --bg` (nhưng có thể kích hoạt khi tạm dừng chờ agent con, và không chạy nếu phiên dừng do `denied_actions`).

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Mỗi lần bạn gửi tin nhắn mới (`UserPromptSubmit`) và khi mô hình kết thúc lượt trả lời (`Stop`) |
| **Ai làm** | `context-check.mjs` đếm lượt, đọc token transcript; `guard-dispatch.mjs` chạy các **guard** (bộ kiểm tra khai báo trong `guards/`) đăng ký mốc `prompt-submit` |
| **Điều kiện chặn** | Phiên là worker trên Orca (`context-check` bỏ qua); transcript chưa tồn tại ở lượt 1; hoặc file cờ cảnh báo đã tồn tại (với `Stop`) |
| **Để lại gì** | File đếm lượt `bank-turns-<sid>` và file cờ cảnh báo `bank-ctx-guard-<sid>` trong `os.tmpdir()`; bản ghi tín hiệu guard dưới `bank:.cache/guards/` |
| **Measure phủ** | `guard-block-fires-per-session`, `guard-inject-fires-per-session`, `guard-pass-fail-and-top-5` |
| **Cách kiểm** | `node bin/bank.mjs guard list` |

---

### 3. Khởi tạo agent con (`SubagentStart`)

**Subagent** (agent con được phiên chính sinh ra để làm việc phụ) không nhận toàn bộ ngữ cảnh nặng của phiên chính.
Khi Claude Code sinh một agent con, `SubagentStart` chạy hai lệnh:

1. **`context subagent --cli claude` (timeout `10` giây):** Gom quy tắc dự án và danh mục kỹ năng học được của dự án rồi trả về JSON `additionalContext` (quy tắc toàn cục `global` đã tới agent con qua symlink `~/.claude/rules/bank`). Nếu tổng độ dài chạm ngưỡng `10.000` ký tự (`context.out_max_chars`), lệnh tự động bỏ phần kỹ năng, giữ lại quy tắc và ghi một cảnh báo ra **stderr** (luồng báo lỗi không bơm vào mô hình).
2. **`guard run subagent-start --cli claude` (timeout `5` giây):** Chạy các guard bơm hướng dẫn đầu phiên con (ví dụ `tool-call-inject` báo giới hạn số lần gọi công cụ). Đối với worker độc lập do Orca mở ở cấp trên (`ORCA_TERMINAL_HANDLE`), cùng guard này chạy ở `SessionStart` kèm cờ `top_level_worker: true`.

!!! note "Khác biệt trên opencode và agy"
    - **opencode:** Không có sự kiện `SubagentStart` riêng. Adapter nhận diện phiên con qua `parentID` (hoặc phiên worker qua `ORCA_TERMINAL_HANDLE` / `BANK_DISPATCH=1`), chỉ gọi `context subagent --cli opencode` (gồm cả quy tắc toàn cục lẫn dự án và kỹ năng), và chạy `guard run subagent-start` đúng một lần ở lần gọi `context` đầu tiên.
    - **agy:** Không có sự kiện `SubagentStart` và chưa có dấu hiệu phân biệt vai trò hoặc phiên cha, nên `context subagent` và guard `subagent-start` không chạy; agent con tự kích hoạt `SessionStart` và nhận bộ ngữ cảnh chính.

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Ngay khi phiên chính sinh một agent con (`SubagentStart`), hoặc ở `SessionStart` với worker cấp trên của Orca |
| **Ai làm** | `context.mjs` (`subagentMain`) và `guard-dispatch.mjs` (`subagent-start`) |
| **Điều kiện chặn** | Thiếu thư mục bank; công tắc `bank context off --subagent` tắt `rules` hoặc `skills`; hoặc trên `agy` (chưa có sự kiện) |
| **Để lại gì** | Ngữ cảnh rút gọn bơm vào agent con; bản ghi tín hiệu guard trong `bank:.cache/guards/`; mã phiên worker ghi vào `bank:.cache/role-map-worker-sessions` |
| **Measure phủ** | `role-map-misses-per-week`, `guard-inject-fires-per-session`, `sessions-per-cli-role-week` |
| **Cách kiểm** | `node bin/bank.mjs context status`, `node bin/bank.mjs guard list` |

---

### 4. Trước khi nén hội thoại (`PreCompact`)

**Compaction** (nén hội thoại khi cửa sổ ngữ cảnh gần đầy) tóm tắt lại lịch sử cũ.
Trước khi Claude Code nén, `PreCompact` chạy 3 bước:

1. **`log-stub`:** Ghi hoặc cập nhật phiếu stub của phiên xuống `work/<p>/log/` từ transcript hiện tại để tránh mất dấu nếu phiên sau đó bị tắt đột ngột.
2. **`context-check`:** Xóa file cờ cảnh báo kích thước ngữ cảnh (`bank-ctx-guard-<sid>`), ghi mốc thời gian nén (`bank-ctx-compact-<sid>`) để không đọc nhầm số token trước khi nén, và in chỉ dẫn `COMPACT_NOTE` ra stdout dặn bộ tóm tắt bỏ qua cảnh báo `"Context <N>k tokens"` đã lỗi thời.
3. **`guard run pre-compact --cli claude` (timeout `5` giây):** Cho phép các guard đăng ký mốc `pre-compact` chặn việc nén nếu điều kiện an toàn chưa đạt.

!!! note "Khác biệt trên opencode và agy"
    - **opencode:** Hook `compaction` xóa bộ đệm ngữ cảnh (`sys`), xóa cảnh báo cũ và số token cũ, rồi gọi ngầm `log-stub`. Mốc `pre-compact` không được định tuyến cho guard vì ném lỗi ở hook nén sẽ làm chết phiên chạy.
    - **agy:** Không có sự kiện `PreCompact`, nên cả 3 bước trên đều không chạy.

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Ngay trước khi hệ thống nén ngữ cảnh (thủ công bằng `/compact` hoặc nén tự động) |
| **Ai làm** | `log-stub.mjs`, `context-check.mjs`, và `guard-dispatch.mjs` (`pre-compact`) |
| **Điều kiện chặn** | Phiên là worker trên Orca (`log-stub` bỏ qua); thiếu bank hoặc không thuộc dự án git; `opencode` không chạy guard `pre-compact`; `agy` không có sự kiện |
| **Để lại gì** | File stub mới nhất trong `work/<p>/log/`; file mốc nén `bank-ctx-compact-<sid>` trong `os.tmpdir()`; xóa file cờ `bank-ctx-guard-<sid>` |
| **Measure phủ** | `guard-block-fires-per-session`, `guard-pass-fail-and-top-5` |
| **Cách kiểm** | Kiểm tra sự xuất hiện của file `*-stub-*.md` trong `~/bank/work/<p>/log/` sau khi nén |

---

### 5. Trước và sau khi gọi công cụ (`PreToolUse` và `PostToolUse`)

Mọi thao tác công cụ của agent đi qua hai cửa kiểm soát:

- **`PreToolUse` (trước khi chạy công cụ):** Gồm 3 mục chạy độc lập để mỗi cổng chặn không phải chờ nhau:
  1. **`git-guard` (matcher `Bash`):** Chặn lệnh `git checkout` / `git switch` đổi nhánh trực tiếp trên thư mục gốc (`main checkout`) vì nhiều phiên dùng chung; chặn `git push` lên nhánh có PR đã gộp (`MERGED`) mà không có PR đang mở (`OPEN`). Riêng với `git worktree add -b <nhánh>`, nếu nhánh chưa gắn với mục backlog nào, `git-guard` **không chặn** mà bơm một dòng nhắc tạo và nhận mục backlog.
  2. **`agent-isolation` (matcher `Agent`):** Gỡ bỏ tham số `isolation` khỏi lệnh gọi agent con đối với các vai trò framework (`explore`, `researcher`, `thinker`, `reviewer`, `dumbee`, `implementer`) hoặc khi prompt đã trỏ vào `.worktrees/`, trả về `updatedInput` để tránh tạo worktree lồng nhau.
  3. **`guard run before-tool --cli claude` (mọi công cụ, timeout `5` giây):** Chạy song song mọi guard đăng ký `before-tool` (như `no-nested-subagent`, `tool-cap-block`).
- **`PostToolUse` (sau khi công cụ chạy thành công):** Chạy `guard run after-tool --cli claude` (timeout `5` giây) để bơm hướng dẫn kịp thời vào `additionalContext` (ví dụ `pull-main` nhắc kéo `main` sau lệnh `gh pr merge`, `tool-cap-warn` báo đã dùng 80% hạn mức đọc, `skill-nudge` và `graphify-search-nudge`).

!!! note "Khác biệt trên opencode và agy"
    - **opencode:** Hook `tool.execute.before` chuẩn hóa tên công cụ (`shell`/`bash` thành `Bash`) và khóa tham số sang `snake_case`, chạy song song `git-guard` và `guard run before-tool`, ưu tiên ném lỗi chặn của `git-guard` trước và lưu đệm phán quyết cho `permission.evaluate` phòng trường hợp lỗi bị nuốt. Hook `tool.execute.after` bỏ qua lệnh lỗi (`exit != 0`) hoặc kết quả không phải mảng, rồi nối `additionalContext` vào kết quả công cụ. Không có `agent-isolation`.
    - **agy:** Chuẩn hóa tên công cụ (`run_command` → `Bash`, `read_file` → `Read`, `write_file` → `Write`, `edit_file` → `Edit`, `invoke_subagent` → `Agent`). `PreToolUse` chạy song song `git-guard` và `guard run before-tool`, chỉ in `{"decision":"deny"}` khi chặn và **không in gì** khi cho qua (vì in JSON trống `{}` cũng làm `agy` chặn lệnh). Không có `agent-isolation`, và không có kênh bơm `additionalContext` ở cả `PreToolUse` lẫn `PostToolUse` (guard vẫn chạy và ghi tín hiệu).

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Ngay trước (`PreToolUse`) và ngay sau khi một lời gọi công cụ thành công (`PostToolUse`) |
| **Ai làm** | `git-guard.mjs`, `agent-isolation.mjs`, `guard-dispatch.mjs` (`before-tool` và `after-tool`) |
| **Điều kiện chặn** | Mọi lỗi hoặc quá hạn (`guard_dispatch_ms` `4` giây, `guard_check_ms` `2` giây, host `5` giây) đều **fail-open** (cho lệnh đi qua thay vì khóa cứng phiên) |
| **Để lại gì** | Phán quyết chặn, chỉnh sửa tham số `updatedInput`, hoặc nhắc nhở bơm vào mô hình; nhật ký tín hiệu `bank:.cache/guards/<p>/<date>-<sid8>.jsonl` và trạng thái riêng của từng guard dưới `bank:.cache/guard-state/` |
| **Measure phủ** | `guard-block-fires-per-session`, `guard-inject-fires-per-session`, `guard-pass-fail-and-top-5`, `tool-errors-per-session` |
| **Cách kiểm** | `node bin/bank.mjs guard list` hoặc `node bin/bank.mjs guard show <id>` |

---

### 6. Đóng phiên (`SessionEnd`)

Khi bạn thoát phiên Claude Code, `SessionEnd` chạy một chuỗi tuần tự trong giới hạn `10` giây: `log-stub` trước, rồi `sync --bg` sau để bản đồng bộ luôn chứa stub vừa đóng:

1. **`log-stub`:** Quét transcript của phiên (bỏ qua văn bản trả lời của trợ lý, giữ tối đa `8` dòng lời nhắc người dùng đã lọc bí mật, danh sách công cụ, lệnh bị từ chối, file đã sửa/đọc với trần `4 KB`, mục bank đã dùng với trần `4 KB`, và mục `signals:` thống kê lỗi công cụ). Lệnh ghi hoặc ghi đè `work/<p>/log/<date>-<hhmm>-stub-<sid8>.md` kèm `started:` và `closed:` (ghi ngay cả khi phiên đã tự viết log thực). Nếu phiên có viết log thực qua `Write`/`Edit`, `log-stub` đóng dấu luôn `session:`, `cwd:` và `closed:` vào frontmatter của file log đó để curate gom ngay mà không cần đợi `2` giờ.
2. **`sync --bg`:** Khởi chạy một tiến trình nền tách rời để quét bí mật (`secretOf`), tạo một git commit trong kho bank và đẩy lên remote. Nếu có file chứa bí mật bị giữ lại hoặc push lỗi, lý do được ghi vào `bank:.cache/sync-fail` để `context works` báo ở phiên sau.

!!! note "Khác biệt trên opencode và agy"
    - **opencode:** Ghi stub ở mỗi cuối lượt (`session.execution.succeeded`) và khi nén (`compaction`). Khi đóng tiến trình (`location.shutdown`), adapter tách một tiến trình con chạy tuần tự `log-stub` (gắn sự kiện `opencode SessionEnd` để đóng dấu `closed:`) cho mọi phiên chính đã mở rồi mới gọi `sync --bg`.
    - **agy:** Chưa có sự kiện `SessionEnd` và chưa có bộ đọc transcript trong `bin/source/`, nên phiên `agy` không ghi được stub; adapter dùng sự kiện `Stop` để gọi `sync --bg` thay thế.

| Mục | Chi tiết |
|---|---|
| **Khi nào chạy** | Khi đóng phiên làm việc (`SessionEnd`); nếu tiến trình bị tắt đột ngột, `log-sweep --bg` ở phiên sau sẽ quét bù |
| **Ai làm** | `log-stub.mjs` (ghi stub và đóng dấu log) và `sync.mjs` (commit, quét bí mật và push bank ở chế độ nền) |
| **Điều kiện chặn** | Thiếu bank; phiên là worker trên Orca; thư mục làm việc nằm trong `/tmp` (khi bank không nằm trong `/tmp`); không thuộc dự án git; hoặc transcript không có văn bản người dùng thực |
| **Để lại gì** | File stub đã đóng dấu `closed:` trong `work/<p>/log/`; frontmatter `session:`/`cwd:`/`closed:` trong log thực; 1 git commit trong bank (hoặc `bank:.cache/sync-fail` nếu lỗi) |
| **Measure phủ** | `tool-errors-per-session`, `sessions-per-week`, `sessions-per-cli-role-week` |
| **Cách kiểm** | Xem file `*-stub-*.md` mới nhất trong `~/bank/work/<p>/log/` và kiểm tra `git -C ~/bank log -1 --oneline` |

## Hook được làm gì với agent

Mọi hook và guard đều theo nguyên tắc **fail-open** (lỗi hoặc quá hạn thì cho phiên chạy tiếp, không khóa cứng công việc) và **không bao giờ tự trả lời `allow`** để tránh ghi đè cổng quyền của người dùng.
Các tác động hợp lệ lên agent gồm:

| Tác động | Cơ chế trả về | Ví dụ thực tế | Ghi chú khác biệt CLI |
|---|---|---|---|
| **Bơm ngữ cảnh (inject context)** | In thẳng ra `stdout` (ở `SessionStart`) hoặc JSON `hookSpecificOutput.additionalContext` | Nạp `glossary`, `protocol`, `rules`, `works`, `index`, `skills`; guard `subagent-start` (`tool-call-inject`) | `agy` chưa có kênh bơm `additionalContext` ở `PreToolUse` và `PostToolUse` |
| **Chặn lệnh công cụ (deny tool)** | JSON `hookSpecificOutput.permissionDecision: "deny"` kèm `permissionDecisionReason` | `git-guard` chặn đổi nhánh trên `main` hoặc push nhánh đã gộp; guard `before-tool` (`tool-cap-block`, `no-nested-subagent`) | `opencode` ném lỗi `throw` và lưu đệm cho `permission.evaluate`; `agy` in `{"decision":"deny"}` |
| **Chặn lượt gửi hoặc nén (block)** | JSON `{"decision":"block","reason":"..."}` ở `UserPromptSubmit` và `PreCompact` | Guard khai báo `effect: block` ở `prompt-submit` hoặc `pre-compact` | `opencode` ném lỗi ở `prompt` và không định tuyến `pre-compact`; `agy` trả `terminate` ở `PreInvocation` (lượt 0) và không có `PreCompact` |
| **Nhắc nhở nhẹ (nudge)** | Dùng kênh `additionalContext` (không chặn lệnh) | `context-check` nhắc ghi log sau mỗi `10` lượt hoặc khi chạm `185.000` token; `git-guard` nhắc gắn mục backlog khi tạo worktree; guard `after-tool` (`pull-main`, `tool-cap-warn`, `skill-nudge`) | Trên `agy`, các nhắc nhở ở `PreToolUse` và `PostToolUse` bị bỏ qua ở đầu ra nhưng vẫn ghi tín hiệu |
| **Chỉnh tham số công cụ (`updatedInput`)** | JSON `hookSpecificOutput.updatedInput` ở `PreToolUse` | `agent-isolation` gỡ bỏ trường `isolation` khi gọi agent con của framework | Chỉ có trên Claude Code (`opencode` và `agy` không có trường này) |
| **Báo tải lại kỹ năng (`reloadSkills`)** | JSON `hookSpecificOutput.reloadSkills: true` ở `SessionStart` | `skills-sync --hook` phát tín hiệu khi dự án có kỹ năng học được đã liên kết | Chỉ dùng trên Claude Code (`opencode` bỏ qua đầu ra) |

## Khi hook không chạy

### Phân quyền theo vai trò Orca (`ORCA_TERMINAL_HANDLE`)

Khi Orca mở một phiên với biến môi trường `ORCA_TERMINAL_HANDLE`, hook tra cứu file `bank:.cache/role-map/<handle>.json` (nếu có `ORCA_AGENT_LAUNCH`, hook chờ và hỏi lại tối đa `5` giây theo `role_map_wait_ms`; quá hạn mà vẫn thiếu thì ghi vào `role-map-misses.jsonl` và rơi về chế độ phiên chính `main`).

| Trường hợp | Hook bị bỏ qua | Cách xử lý |
|---|---|---|
| Vai trò **worker** (`reviewer`, `implementer`, `researcher`, `thinker`, `dumbee`, `comment-sicko`, `thermo-nuclear-reviewer`, `poteto-agent`) | Bỏ `glossary`, `protocol`, `index`, `works`, `context-check`, `log-stub`, `curate-bg`, `audit snapshot`; chỉ giữ quy tắc dự án, kỹ năng dự án và guard `subagent-start` | Chủ đích để tiết kiệm ngữ cảnh và không tạo stub/curate trùng từ phiên phụ; không cần làm gì |
| Vai trò **lead** (`mode: main`) | Không bị cắt: chạy đủ ngữ cảnh chính, `log-stub` và các việc nền (ghi đè cả cờ cũ `BANK_DISPATCH=1` trên `opencode`) | Không cần làm gì |
| Phiên con (`parentID`) hoặc `BANK_DISPATCH=1` trên `opencode` | Chỉ nhận `context subagent --cli opencode` và guard `subagent-start`; bỏ `skills-sync`, `log-stub`, `curate-bg`, `audit snapshot` | Chủ đích cho phiên con; nếu cần ngữ cảnh chính hãy đăng ký vai trò `lead` |

### Thiếu kho bank (`NO_BANK`)

| Trường hợp | Hành vi thực tế | Cách mở lại |
|---|---|---|
| Các lệnh hook nóng (`context`, `context-check`, `log-stub`, `log-sweep --bg`, `backlog sync --bg`, `audit snapshot --due --bg`, `curate-bg`, `guard run`) | Thoát `0` im lặng để không làm gián đoạn phiên làm việc (riêng `context rules` ghi thông báo `NO_BANK` ra `stderr`, không bơm vào mô hình) | Clone kho `luna-knowledge-bank`, khai báo `MEMORY_BANK` hoặc chạy `node bin/bank.mjs setup` |
| Các lệnh tương tác (`bank backlog list`, `bank guard list`, `bank ledger`, `bank context status`) | In thông báo `NO_BANK` và thoát mã `2` (riêng `context status`/`off`/`on` in ra `stdout` và thoát `0`) | Thiết lập đúng đường dẫn bank như trên |

### Tiến trình nền tự sinh (`BANK_BG`) và công tắc ngữ cảnh

| Trường hợp | Hook bị bỏ qua | Cách xử lý |
|---|---|---|
| `BANK_BG=1` đang bật | `curate-bg` thoát `0` im lặng (dùng cho tiến trình con do curate sinh ra để tránh đẻ nhánh vô tận) | Tự động quản lý; chỉ kiểm tra lại nếu bạn vô tình đặt `BANK_BG=1` trong shell cá nhân |
| Công tắc `bank context off` / `bank context off --subagent` | Bỏ qua từng phần bị tắt (`rules`, `works`, `index`, `skills` cho phiên chính; `rules`, `skills` cho agent con). `glossary` và `protocol` luôn bật | Chạy `node bin/bank.mjs context status` để xem mục đang tắt và `node bin/bank.mjs context on <tên>` để bật lại |
| Thư mục làm việc nằm dưới `/tmp` (hoặc `os.tmpdir()`) | `log-stub` bỏ qua, không ghi stub vào bank (trừ khi chính bank cũng đặt dưới `/tmp` khi chạy kiểm thử) | Chủ đích để phiên nháp trong `/tmp` không làm rác nhật ký bank |

## Bank và máy thay đổi gì

### (a) Không gian tạm trên máy và vùng cache (không đi vào lịch sử git của bank)

Toàn bộ các file dưới `bank:.cache/` nằm trong `.gitignore` tự động; các file trong `os.tmpdir()` biến mất khi khởi động lại máy.

| Nó là gì (dễ hiểu) | Nằm ở đâu | Ai đọc nó |
|---|---|---|
| Bộ đếm lượt người dùng, cờ cảnh báo kích thước và mốc thời gian nén của phiên | `os.tmpdir()/bank-turns-<sid>`, `bank-ctx-guard-<sid>`, `bank-ctx-compact-<sid>` | `context-check` ở `UserPromptSubmit`, `Stop`, `PreCompact` |
| Bản đồ vai trò theo tay cầm Orca, nhật ký tra cứu hụt và danh sách phiên worker | `bank:.cache/role-map/<handle>.json`, `role-map-misses.jsonl`, `role-map-worker-sessions` | `context`, `context-check`, `log-stub`, `guard-dispatch`, `audit-snapshot`, `curate-bg`, audit |
| Nhật ký chạy/bắn/lỗi của guard (giữ `30` ngày) và thư mục trạng thái riêng của từng guard | `bank:.cache/guards/<p>/<date>-<sid8>.jsonl`, `bank:.cache/guard-state/<scope>/<id>/` | `guard list`, `bank check`, các guard có `check.mjs`, audit |
| Sổ phiên đã quét và khóa chạy nền của `log-sweep` | `bank:.cache/sweep-seen`, `bank:.cache/sweep/bg.lock` | `log-sweep` |
| Danh sách mục ngữ cảnh đang tắt của phiên chính và agent con | `bank:.cache/context-off`, `bank:.cache/context-off-subagent` | `context`, `context subagent`, `context status` |
| Bộ đệm trạng thái PR của backlog, lỗi đồng bộ cuối cùng và bảng PID phiên `opencode` | `bank:.cache/backlog-sync.json`, `bank:.cache/sync-fail`, `bank:.cache/opencode-sessions/<pid>.json` | `backlog sync`, `context works`, `log-list` / `log-sweep` |
| Khóa chụp audit hằng tuần và trạng thái chạy curate nền | `bank:.cache/audit/`, `bank:.cache/curate/` | `audit snapshot`, `curate-bg`, `context works` |
| Symlink kỹ năng học được trong repo và thư mục kỹ năng CLI | `<checkout>/.claude/skills/<name>`, `.git/info/exclude`, `~/.claude/skills/<name>` | CLI khi nạp kỹ năng cho agent |

### (b) Dữ liệu thật ghi vào bank (được git theo dõi và đồng bộ)

| Nó là gì (dễ hiểu) | Nằm ở đâu | Ai đọc nó |
|---|---|---|
| Phiếu tóm tắt phiên (`stub`) ghi ở `PreCompact`, `SessionEnd` hoặc quét bù bởi `log-sweep` | `work/<p>/log/<date>-<hhmm>-stub-<sid8>.md` | `curate prep`, `context works`, audit (`tool-errors-per-session`) |
| Dấu `session:`, `cwd:` và `closed:` bổ sung vào frontmatter của file log thực | `work/<p>/log/*.md` | `log-list` (đánh dấu `settled`), `curate prep` |
| Mục backlog tự động chuyển sang hoàn tất khi PR đã gộp và dòng sự kiện kèm theo | `work/<p>/backlog/done/*.md`, `work/<p>/ledger/*.jsonl` | `backlog list`, `context works`, audit |
| Các dòng lịch sử chụp hàng tuần do `audit snapshot --due --bg` ghi thêm | `audit/history.jsonl` | `bank audit report` |
| Commit tự động gom các thay đổi cuối phiên khi `sync --bg` chạy | Lịch sử git của kho bank | Đồng bộ giữa các máy và làm mốc lịch sử cho audit |

## Đo và kiểm

### Các chỉ số đo lường phủ hooks và session

| Mã chỉ số | Câu hỏi nó trả lời |
|---|---|
| `session-start-chars` | Tổng số ký tự nạp vào đầu phiên cho mỗi dự án/phạm vi là bao nhiêu? |
| `session-start-composition` | Dung lượng ngữ cảnh đầu phiên chia theo từng thành phần (`rules`, `works`, `index`, `skills`) là bao nhiêu ký tự? |
| `role-map-misses-per-week` | Mỗi tuần có bao nhiêu lần tra cứu `role-map` bị hụt (rơi về `main`), thời gian chờ trung vị và nguồn gọi là gì? |
| `sessions-per-week` | Mỗi tuần có bao nhiêu phiên phân biệt trên từng nền tảng (`claude-code`, `opencode`, `agy`)? |
| `sessions-per-cli-role-week` | Số phiên gốc mỗi tuần chia theo từng cặp nền tảng và vai trò (`main`, `reviewer`, `implementer`, ...) là bao nhiêu? |
| `guard-block-fires-per-session` | Trung bình mỗi phiên có bao nhiêu lần guard chặn lệnh (`effect: block`), chia theo từng guard và nền tảng? |
| `guard-inject-fires-per-session` | Trung bình mỗi phiên có bao nhiêu lần guard bơm hướng dẫn (`effect: inject`), chia theo từng guard và nền tảng? |
| `guard-pass-fail-and-top-5` | Tỷ lệ pass/fail của guard mỗi tuần và 5 guard bắn nhiều nhất là gì? |
| `tool-errors-per-session` | Dựa trên mục `signals:` trong stub, trung bình mỗi phiên gặp bao nhiêu lỗi công cụ, tỷ lệ phiên có lỗi và 6 nhóm lỗi hàng đầu là gì? |

### Cách kiểm tra hệ thống đang chạy đúng

Các lệnh chỉ đọc dưới đây đều đã được chạy trực tiếp trong worktree hiện tại:

1. **Xem công tắc bật/tắt ngữ cảnh đầu phiên:**
   ```sh
   node bin/bank.mjs context status
   ```
   Kết quả quan sát thực tế (mã thoát `0`):
   ```text
   main off: index; on: rules, skills, works
   subagent off: none; on: rules, skills
   note: rules = project rules (opencode: also global rules); skills = project learned skills; global rules on Claude Code (~/.claude/rules/bank) and global, framework and system skills (the CLI skills dir) are not switched
   ```

2. **Kiểm tra vai trò Orca mà hook nhận diện cho terminal hiện tại:**
   ```sh
   node bin/bank.mjs context role
   ```
   Kết quả quan sát thực tế trong phiên worker hiện tại (mã thoát `0`):
   ```json
   {"hit":true,"role":"implementer","mode":"worker"}
   ```
   (Ở phiên chính không do Orca gán vai trò worker, đầu ra có `"mode":"main"`.)

3. **Xem danh sách guard đang hoạt động cùng số lần chạy, bắn và lỗi:**
   ```sh
   node bin/bank.mjs guard list
   ```
   Kết quả quan sát thực tế (trích đầu bảng, mã thoát `0`):
   ```text
   id                     scope                effect  runs   fires  errors  last        behaviour
   auto-mode-override     global               inject  60598  100    2       2026-11-16  keep an active auto-mode run from stopping on ask, wait or …
   graphify-search-nudge  global               inject  3163   20     0       2026-11-27  nudge the agent to use graphify affected when rg, grep or G…
   no-nested-subagent     global               block   62583  7      0       2026-11-16  a subagent does the work itself or reports back, and never …
   pull-main              global               inject  60597  140    0       2026-11-27  pull main in the main checkout after a PR merge
   ```

4. **Kiểm tra tổng thể kích thước ngữ cảnh, trạng thái guard và kỹ năng:**
   ```sh
   node bin/bank.mjs check
   ```
   Kết quả quan sát thực tế (trích các nhóm liên quan tới hook và ngữ cảnh, mã thoát `0`):
   ```text
   bank check: 0 error, 44 warn
   [Guards] 7
   [Context size] 4
   warn: context protocol: 9046 chars, warn at 9000
   warn: rules/global: 10821 chars, warn at 10000
   [Skills] 2
   ```
   Cần đạt `0 error`; các dòng `[Context size]` báo sớm khi tổng dung lượng đầu phiên chạm ngưỡng cảnh báo.

## Nguồn

- Khai báo toàn bộ hook Claude Code (matcher, thứ tự lệnh, timeout): `hooks/hooks.json:1-193`
- Bản đồ luồng hook và phiên: `docs/map/hooks-and-sessions.md:1-27`
- Đặc tả adapter và bảng parity giữa Claude Code, opencode, agy: `docs/spec/memory/adapters.md:1-230`
- Tài liệu adapter `agy` và danh sách khoảng trống parity: `adapters/agy/README.md:1-37`
- Tiêu chuẩn thiết kế hook (boundary, guard-first, deadline, không trả `allow`, hot path): `docs/policies/hook-standards.md:1-21`
- Adapter `opencode` (bộ đệm `sys`, `context`, `prompt`, `execute.before`, `permission.evaluate`, `execute.after`, `compaction`, `location.shutdown`, `watchTurns`): `adapters/opencode/bank.js:1-366`
- Nạp ngữ cảnh đầu phiên, công tắc `off|on|status`, `context subagent` và `context role`: `bin/feature/context.mjs:1-239`, `bin/entity/context-switch.mjs:1-24`
- Kiểm tra kích thước ngữ cảnh `185k`, nhắc log mỗi `10` lượt và `COMPACT_NOTE`: `bin/feature/context-check.mjs:1-67`, `bin/infra/hook.mjs:1-3`
- Ghi phiếu `stub`, quét tín hiệu lỗi và đóng dấu frontmatter log thực: `bin/feature/log-stub.mjs:1-261`
- Quét bù phiên chưa đóng (`log-sweep`, ngưỡng `7` ngày, tối đa `20` phiên, luật `sessionEnded` `2` giờ): `bin/feature/log-sweep.mjs:1-110`, `bin/cmd/log-sweep.mjs:1-14`, `bin/entity/log-list.mjs:21-80`
- Chặn lệnh git và nhắc tạo backlog khi thêm worktree: `bin/feature/git-guard.mjs:1-70`
- Gỡ tham số `isolation` của công cụ `Agent`: `bin/feature/agent-isolation.mjs:1-17`
- Đồng bộ symlink kỹ năng học được và phát tín hiệu `reloadSkills`: `bin/feature/skills-sync.mjs:1-73`, `bin/cmd/skills-sync.mjs:1-18`
- Bộ điều phối guard (`dispatch`, `step`, `answer`, timeout, tín hiệu và phân quyền worker): `bin/feature/guard-dispatch.mjs:1-147`, `bin/feature/guard-reply.mjs:1-36`, `bin/cmd/guard.mjs:1-50`, `bin/entity/guard.mjs:9-24`
- Bản đồ vai trò Orca (`ROLE_MODES`, `resolveHandleRole`, `recordRoleMiss`, `markWorkerSession`): `bin/entity/role-map.mjs:9-125`
- Cổng thoát `BANK_BG`, `NO_BANK`, chạy nền `curate-bg`, `backlog sync --bg`, `audit snapshot --due --bg`, `sync --bg` và đường dẫn `.cache`: `bin/infra/util.mjs:18-20`, `bin/infra/roots.mjs:8-13`, `bin/bank.mjs:28-32`, `bin/feature/curate/bg.mjs:102-148`, `bin/feature/backlog.mjs:466-492`, `bin/feature/audit-snapshot.mjs:12-94`, `bin/feature/sync.mjs:26-96`, `bin/cmd/sync.mjs:1-14`, `bin/entity/cache.mjs:5-49`
- Cấu hình mặc định (`warn_tokens`, `turn_nudge_turns`, `out_max_chars`, `guard_dispatch_ms`, `role_map_wait_ms`, `session_idle_ms`, `sweep_days`, `sweep_cap_sessions`, `snapshot_days`): `config/defaults.json:2-90`
- Đặc tả và mã nguồn các chỉ số đo lường audit: `docs/spec/audit/instruments.md:18-44`, `docs/spec/audit/instruments.md:170-186`, `docs/spec/audit/instruments.md:318-329`, `bin/feature/audit/measure/session-start-chars.mjs`, `bin/feature/audit/measure/session-start-composition.mjs`, `bin/feature/audit/measure/role-map-misses-per-week.mjs`, `bin/feature/audit/measure/sessions-per-week.mjs`, `bin/feature/audit/measure/sessions-per-cli-role-week.mjs`, `bin/feature/audit/measure/guard-block-fires-per-session.mjs`, `bin/feature/audit/measure/guard-inject-fires-per-session.mjs`, `bin/feature/audit/measure/guard-pass-fail-and-top-5.mjs`, `bin/feature/audit/measure/tool-errors-per-session.mjs`
