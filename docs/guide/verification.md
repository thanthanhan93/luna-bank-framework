# Verification hoạt động ra sao?

**Verification** (kiểm chứng) trong Luna kết hợp ba tầng kiểm tra — **tĩnh** (static), **động** (dynamic), và **hình thức** (formal) — để phát hiện lỗi từ cấu trúc file đến hành vi khi chạy và thay đổi prompt.

```mermaid
flowchart LR
    S["1. Static\nĐọc code và text\nKhông chạy hành vi"] --> D["2. Dynamic\nChạy code, hook, UI\nChạy prompt eval"]
    D --> F["3. Formal\nKiểm tra mọi trạng thái\nBằng mô hình TLA+"]
```

Tầng tĩnh chạy nhanh trên máy và trong CI; tầng động kiểm tra hành vi thật của CLI, hook, web UI và prompt; tầng hình thức kiểm chứng các bất biến đồng thời của vòng đời curate bằng TLA+.

## Kiểm tra tĩnh (Static)

**Static verification** đọc code, cấu hình, Markdown và metadata mà không thực thi hành vi chạy thật.
Bạn dùng tầng này ngay khi sửa code, thêm rule hoặc chỉnh tài liệu để bắt lỗi cấu trúc, link gãy hay định dạng bank sai trước khi chạy test nặng.

Những gì Luna chạy hôm nay:

- **Structure tests** trong `bin/map.test.mjs`: các bài test do máy tự kiểm tra gắn với quy tắc trong `docs/policies/coding-standards.md`, ví dụ `structure[owners]` (một nguồn duy nhất cho mỗi invariant), `structure[imports]` (hướng import một chiều), `structure[timeouts]`, `structure[git-timeout]`, `structure[swallow]` và `structure[guard-parity]`.
- **`node bin/bank.mjs check`**: kiểm tra định dạng note, phát hiện secret, ngân sách rule, khai báo và fixture của guard, cũng như tham chiếu dòng.
- **`uvx --with mkdocs-material --with mkdocs-static-i18n mkdocs build --strict`**: dựng bộ trang hướng dẫn trong `docs/guide/` theo `mkdocs.yml` và báo lỗi ngay nếu có link trỏ ra ngoài `docs/guide/` hoặc lỗi cấu trúc.
- **Kiểm tra playbook pstack**: script `check-playbooks.mjs` từ `pstack-claude` kiểm tra các file trong `prompts/pstack/` đúng schema của pstack.
- **Lint (`eslint.config.mjs`)**: bước `Lint` trong `.github/workflows/ci.yml` chạy `npx --yes eslint@9.39.5 bin adapters tools eval guards` (ESLint 9).
- **CI (`.github/workflows/ci.yml`)**: chạy tự động trên mọi `pull_request` và `push` vào `main`, gồm bước `Lint`, `node tools/test-run.mjs --no-lock`, `node bin/bank.mjs check` trên một bank tạm, `mkdocs build --strict` và bước check playbook.

Đang lên kế hoạch (planned): `tsc-checkjs-in-ci`, `comment-check-in-ci`.

Đã bác bỏ: **Prettier** không được dùng làm gate vì nó định dạng lại hầu hết file trong repo.

!!! example "Ví dụ: bắt lỗi import ngược tầng bằng `structure[imports]`"
    Khi một file trong `bin/entity/` import `bin/feature/`, lệnh `node tools/test-run.mjs --changed` chạy `bin/map.test.mjs` và báo lỗi:

    ```text
    bin/entity/a.mjs:1: entity imports feature (bin/feature/b.mjs) - ...
    ```

    Cách sửa: đẩy phần dùng chung xuống `bin/entity/` hoặc `bin/infra/`, hoặc đảo chiều để `feature/` gọi `entity/`.

## Kiểm tra động (Dynamic)

**Dynamic verification** thực thi code, hook, server hoặc prompt trong môi trường chạy thật để chứng minh hành vi đúng như thiết kế.
Bạn dùng tầng này khi cần xác nhận logic nghiệp vụ, luồng tương tác CLI/hook/UI hoặc tác động của một thay đổi prompt.

Những gì Luna chạy hôm nay:

- **Unit và integration tests**: chạy `node tools/test-run.mjs` cho toàn bộ suite (dùng khóa toàn máy để tránh xung đột giữa các worktree) hoặc `node tools/test-run.mjs --changed` để chỉ chạy các test phủ những file vừa sửa.
- **Skill `verify` (`.claude/skills/verify/`, đồng thời symlink vào `.agents/skills/verify` cho `agy`)**: kiểm thử end-to-end ba bề mặt người dùng của Luna — lệnh `bank` CLI, payload stdin/stdout của hook Claude, và web/HTTP server `bank ui` — trong một bank và repo tạm cô lập thông qua `.claude/skills/verify/scripts/verify.mjs` (`launch`, `doctor`, `cleanup`).
- **Prompt eval**: đánh giá thay đổi đối với prompt, skill, command, agent hoặc output của hook (xem mục [Đánh giá prompt](#anh-gia-prompt-prompt-eval) ngay dưới đây).
- **Kiểm tra khi chạy thật**: các thước đo tự kiểm trong [Audit](audit.md), cơ chế chặn/bổ sung ngữ cảnh trong [Guards](guards.md), và ledger.

Đang lên kế hoạch (planned): `mutation-test-bin-entity` (mutation testing, dời đến khi có CI; quy trình nằm trong skill `run-long-mutation-tests`) và `property-tests-for-parsers`.

Đã bác bỏ: **Coverage không dùng làm gate** vì `node --test --experimental-test-coverage` bỏ sót các tiến trình con được spawn, khiến số liệu coverage theo từng module bị thấp hơn thực tế.

```mermaid
flowchart LR
    L["launch\nTạo bank & repo tạm"] --> K["doctor\nKiểm tra ok: true"]
    K --> D["Drive\nChạy CLI / hook / UI"]
    D --> E["Evidence\nLưu log & state đọc lại"]
    E --> C["cleanup\nXóa /tmp/bank-verify-*, giữ evidence"]
```

!!! example "Ví dụ: một phiên chạy `verify` trên `bank` CLI"
    Khởi tạo môi trường cô lập, kiểm tra điều kiện tiên quyết, chạy lệnh tìm kiếm trên dữ liệu mẫu `QuokkaVerifyTerm` rồi dọn dẹp:

    ```sh
    RUN_ID="run-1"
    .claude/skills/verify/scripts/verify.mjs launch --run-id "$RUN_ID"
    .claude/skills/verify/scripts/verify.mjs doctor --run-id "$RUN_ID"
    # Sau khi export MEMORY_BANK, HOME, BANK_TRASH và cd vào /tmp/bank-verify-$RUN_ID/repo:
    node "$BANK_BIN" search QuokkaVerifyTerm
    .claude/skills/verify/scripts/verify.mjs cleanup --run-id "$RUN_ID"
    ```

    `doctor` trả về `ok: true`; lệnh `search` trả về `knowledge/repo/sample-note.md`; `cleanup` xóa `/tmp/bank-verify-run-1/` nhưng giữ lại bằng chứng trong `/tmp/bank-verify-evidence-run-1/`.

### Đánh giá prompt (Prompt eval)

**Prompt eval** thuộc tầng kiểm tra động vì test code thông thường không đo được liệu một câu chữ mới trong `prompts/` hay `rules/` có làm agent hành xử tốt hơn hoặc ít nhất không tệ đi hay không.

Quy trình chọn phương pháp nằm trong `prompts/skills/evaluation/evaluate-prompt-change/SKILL.md` và bảng tối thiểu trong `docs/policies/prompt-standards.md`: chạy phương pháp rẻ nhất trước, đủ các hàng khớp với loại thay đổi.

| Phương pháp | Câu hỏi trả lời | Dùng model? | Harness / lệnh |
|---|---|---|---|
| **Static** | Mọi key, đường dẫn và giá trị được trích có tồn tại và khớp không | Không | `node eval/static/static.mjs` |
| **Probe** | Agent chỉ đọc đoạn text vừa sửa có làm đúng không | Có (ít lượt) | `eval/probe/probe.mjs` |
| **A/B** | So sánh bản cũ (`origin/main`) và bản mới trên cùng tập ca thử | Có | `eval/ab/session/run.mjs`, `eval/ab/curate-roles/` |
| **Trigger** | `description` của skill có kích hoạt đúng lúc và không kích hoạt nhầm không | Có | `eval/trigger/trigger.mjs` |
| **Live smoke** | Luồng thật có chạy thông từ đầu đến cuối trên code mới trong sandbox không | Có | Sandbox riêng (ví dụ `eval/smoke/curate/setup.sh`) |

Khi chạy headless cho các phương pháp dùng model, runner mặc định là `agy -p` vì có ngân sách lớn hơn; chỉ dùng `claude -p` khi ngân sách cho phép và đối tượng đọc thực tế của prompt là Claude (`prompts/skills/evaluation/evaluate-prompt-change/references/headless-cli.md`).
Khi chạy smoke bằng `agy`, giữ nguyên `HOME` thật (nơi lưu phiên đăng nhập `agy`) và chỉ đổi `MEMORY_BANK` sang bank sandbox để cô lập dữ liệu.

Hai bộ eval có sẵn trong `eval/`:

- **Session A/B eval**: chạy kiểm tra không tốn model bằng `node eval/ab/session/run.mjs --dry`, sau đó chạy thật với `--model sonnet --jobs 4` (nhánh đối chứng dùng `--no-bank`).
- **Search eval**: chạy `node eval/ab/search/search.mjs` để chấm các chế độ tìm kiếm của `bin/feature/search.mjs` (thêm `--queries eval/ab/search/search-queries-entity.jsonl` để kiểm tra khả năng gọi tên entity).

Chi tiết tham số và cách đọc kết quả nằm trong `eval/README.md`.

```mermaid
flowchart LR
    S["1. Static (không model)\nnode eval/static/static.mjs"] --> P["2. Probe / Trigger (ít lượt)\nprobe.mjs hoặc trigger.mjs"]
    P --> A["3. A/B hoặc Live smoke\nSo với origin/main hoặc chạy sandbox"]
```

!!! example "Ví dụ: kiểm tra một câu chữ mới trong prompt"
    Khi sửa một dòng hướng dẫn hoặc giá trị ngưỡng trong `prompts/protocol/`, bạn chạy phương pháp rẻ nhất trước:

    ```sh
    node eval/static/static.mjs
    node eval/probe/probe.mjs --cases <file> --repeat 3
    ```

    `static.mjs` kiểm tra ngay không tốn model xem mọi key/path được trích có tồn tại không; sau đó `probe.mjs` (mặc định dùng `agy -p`) chạy 3 lượt trên agent chỉ đọc đoạn text vừa sửa và kiểm tra tool call cùng trạng thái cuối.

## Kiểm chứng hình thức (Formal)

**TLA+ model checking** (kiểm tra mô hình TLA+) là kỹ thuật mô tả hệ thống dưới dạng các trạng thái và bước chuyển, rồi cho máy duyệt vét cạn mọi đường đi có thể để tìm trường hợp phá vỡ bất biến (invariant).
Khác với test thông thường chỉ lấy mẫu một số kịch bản cụ thể, model checking tìm ra cả những race condition hoặc lỗi thứ tự hiếm gặp.

Những gì Luna chạy hôm nay qua skill `.claude/skills/curate-run-model/` (`.claude/skills/curate-run-model/SKILL.md`):

- **Phạm vi kiểm tra**: mô hình kiểm chứng các tính chất đồng thời (concurrency) và quá hạn (staleness) cho vòng đời lượt chạy curate (xem [Curate](curate.md)) qua các nhánh background gating, foreground runs, thu hồi lock (lock reclamation), crash, hoàn tất, thất bại, resume và apply (`OneOpenRunPerProject`, `LockReclaimOnlyStale`, `StaleRunNeverPublished`).
- **Lệnh chạy**: `node .claude/skills/curate-run-model/run.mjs` (thêm `--traces` để in toàn bộ output của TLC và vết phản ví dụ). Ở lần chạy đầu, script tải JRE và `tla2tools.jar` đã ghim phiên bản vào thư mục cache của người dùng, kiểm tra SHA-256 rồi dùng lại cho các lần sau.

!!! example "Ví dụ: phản ví dụ TLA+ từ `curate-run-model`"
    Khi chạy `node .claude/skills/curate-run-model/run.mjs --traces`, check `good:OneOpenRunPerProject` in ra phản ví dụ cho race condition khi lock quá hạn mặc định 3 giờ:

    ```text
    Invariant OneOpenRunPerProject is violated.
    State 1: bg.mjs gate() lấy bg.lock (t = 0) và chạy run 1 trên p1 (status = running, alive = true)
    State 2: t vượt quá STALE_MS (bg.lock mtimeMs không được làm mới)
    State 3: driver.mjs foreground takeLock() thu hồi lock đang sống và chạy run 2 trên p1 -> hai run cùng alive và running
    ```
