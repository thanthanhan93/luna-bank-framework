# Verification hoạt động ra sao?

!!! abstract "Tóm tắt trong 10 giây"
    **Verification** (kiểm chứng) trong Luna kết hợp ba tầng — **tĩnh** (static), **động** (dynamic), và **hình thức** (formal) — để bắt lỗi từ cấu trúc file đến hành vi khi chạy, thay đổi prompt và trạng thái đồng thời.
    Tầng tĩnh chạy nhanh trên máy và trong CI; tầng động chạy CLI, hook, web UI và prompt eval; tầng hình thức kiểm chứng vòng đời curate bằng TLA+.

```mermaid
flowchart LR
    S["1. Static\nĐọc code và text\nKhông chạy hành vi"]:::static --> D["2. Dynamic\nChạy code, hook, UI\nChạy prompt eval"]:::dynamic
    D --> F["3. Formal\nKiểm tra mọi trạng thái\nBằng mô hình TLA+"]:::formal
```

<div class="grid cards" markdown>

-   :material-file-code-outline:{ .lg } **Kiểm tra tĩnh (Static)**

    ---

    Đọc code, cấu hình, Markdown và metadata mà không chạy hành vi thật; bắt lỗi cấu trúc, lint và link gãy sớm.

-   :material-play-circle-outline:{ .lg } **Kiểm tra động (Dynamic)**

    ---

    Chạy unit/integration test, skill `verify` trên CLI/hook/UI, và prompt eval trên thay đổi text.

-   :material-sitemap:{ .lg } **Kiểm chứng hình thức (Formal)**

    ---

    Dùng TLA+ model checking duyệt mọi trạng thái đạt được để bắt race condition trong vòng đời curate.

</div>

## Kiểm tra tĩnh (Static)

**Static verification** đọc code, cấu hình, Markdown và metadata mà không thực thi hành vi chạy thật.
Bạn dùng tầng này ngay khi sửa code, thêm rule hoặc chỉnh tài liệu để bắt lỗi cấu trúc, link gãy hay định dạng bank sai trước khi chạy test nặng.

Những gì Luna chạy hôm nay:

- **Structure tests** trong `bin/map.test.mjs`: các bài test do máy tự kiểm tra gắn với quy tắc trong `docs/policies/coding-standards.md`, ví dụ `structure[owners]` (một nguồn duy nhất cho mỗi invariant), `structure[imports]` (hướng import một chiều), `structure[timeouts]`, `structure[git-timeout]`, `structure[swallow]` và `structure[guard-parity]`.
- **`node bin/bank.mjs check`**: kiểm tra định dạng note, phát hiện secret, ngân sách rule, khai báo và fixture của guard, cũng như tham chiếu dòng.
- **`uvx --with mkdocs-material --with mkdocs-static-i18n mkdocs build --strict`**: dựng bộ trang hướng dẫn trong `docs/guide/` theo `mkdocs.yml` và báo lỗi ngay nếu có link trỏ ra ngoài `docs/guide/` hoặc lỗi cấu trúc.
- **Kiểm tra playbook pstack**: script `check-playbooks.mjs` từ `pstack-claude` kiểm tra các file trong `prompts/pstack/` đúng schema của pstack.
- **Lint (`eslint.config.mjs`)**: bước `Lint` trong `.github/workflows/ci.yml` chạy `npx --yes eslint@9.39.5 bin adapters tools eval guards` (ESLint 9).
- **CI (`.github/workflows/ci.yml`)**: chạy tự động trên mọi `pull_request` và `push` vào `main`, gồm bước `Lint`, `node tools/test-run/test-run.mjs --no-lock`, `node bin/bank.mjs check` trên một bank tạm, `mkdocs build --strict` và bước check playbook.

Đang lên kế hoạch (planned): `tsc-checkjs-in-ci`, `comment-check-in-ci`.
Đã bác bỏ: **Prettier** không được dùng làm gate vì nó định dạng lại hầu hết file trong repo.

### Ví dụ: bắt lỗi import ngược tầng bằng `structure[imports]`

=== "1. Chạy kiểm tra"

    Khi sửa file trong `bin/`, chạy bộ test liên quan:

    ```sh
    node tools/test-run/test-run.mjs --changed
    ```

=== "2. Khi lỗi & cách sửa"

    Nếu một file trong `bin/entity/` import `bin/feature/`, `bin/map.test.mjs` báo lỗi:

    <!-- example-path -->
    ```text
    bin/entity/a.mjs:1: entity imports feature (bin/feature/b.mjs) - ...
    ```

    Cách sửa: đẩy phần dùng chung xuống `bin/entity/` hoặc `bin/infra/`, hoặc đảo chiều để `feature/` gọi `entity/`.

## Kiểm tra động (Dynamic)

**Dynamic verification** thực thi code, hook, server hoặc prompt trong môi trường chạy thật để chứng minh hành vi đúng như thiết kế.
Bạn dùng tầng này khi cần xác nhận logic nghiệp vụ, luồng tương tác CLI/hook/UI hoặc tác động của một thay đổi prompt.

Những gì Luna chạy hôm nay:

- **Unit và integration tests**: chạy `node tools/test-run/test-run.mjs` cho toàn bộ suite (dùng khóa toàn máy để tránh xung đột giữa các worktree) hoặc `node tools/test-run/test-run.mjs --changed` để chỉ chạy các test phủ những file vừa sửa.
- **Skill `verify` (`.claude/skills/verify/`, đồng thời symlink vào `.agents/skills/verify` cho `agy`)**: kiểm thử end-to-end ba bề mặt người dùng của Luna — lệnh `bank` CLI, payload stdin/stdout của hook Claude, và web/HTTP server `bank ui` — trong một bank và repo tạm cô lập thông qua `.claude/skills/verify/scripts/verify.mjs` (`launch`, `doctor`, `cleanup`).
- **Prompt eval**: đánh giá thay đổi đối với prompt, skill, command, agent hoặc output của hook (xem mục [Đánh giá prompt](#anh-gia-prompt-prompt-eval) ngay dưới đây).
- **Kiểm tra khi chạy thật**: các thước đo tự kiểm trong [Audit](audit.md), cơ chế chặn/bổ sung ngữ cảnh trong [Guards](guards.md), và ledger.

Đang lên kế hoạch (planned): `mutation-test-bin-entity` (mutation testing, dời đến khi có CI; quy trình nằm trong skill `run-long-mutation-tests`) và `property-tests-for-parsers`.

!!! warning "Coverage không phải là gate"
    `node --test --experimental-test-coverage` bỏ sót các tiến trình con được spawn, khiến số liệu coverage theo từng module bị thấp hơn thực tế.

!!! danger "Không bao giờ"
    Không chạy `verify` trên `~/bank` hoặc bất kỳ instance bank nào không phải do phiên `verify` hiện tại khởi tạo, và không dùng ngưỡng coverage theo từng module làm gate chặn merge.

```mermaid
flowchart LR
    L["launch\nTạo bank & repo tạm"]:::dynamic --> K["doctor\nKiểm tra ok: true"]:::dynamic
    K --> D["Drive\nChạy CLI / hook / UI"]:::dynamic
    D --> E["Evidence\nLưu log & state đọc lại"]:::dynamic
    E --> C["cleanup\nXóa /tmp/bank-verify-*, giữ evidence"]:::dynamic
```

### Ví dụ: một phiên chạy `verify` trên `bank` CLI

=== "1. launch"

    Khởi tạo môi trường cô lập dưới `/tmp/bank-verify-$RUN_ID/`:

    ```sh
    RUN_ID="run-1"
    .claude/skills/verify/scripts/verify.mjs launch --run-id "$RUN_ID"
    ```

=== "2. doctor"

    Kiểm tra điều kiện tiên quyết trước khi chạy test:

    ```sh
    .claude/skills/verify/scripts/verify.mjs doctor --run-id "$RUN_ID"
    ```

    `doctor` trả về `ok: true`.

=== "3. Drive"

    Sau khi export `MEMORY_BANK`, `HOME`, `BANK_TRASH` và `cd` vào `/tmp/bank-verify-$RUN_ID/repo`, chạy tìm kiếm trên dữ liệu mẫu `QuokkaVerifyTerm`:

    ```sh
    node "$BANK_BIN" search QuokkaVerifyTerm
    ```

    Lệnh `search` trả về `knowledge/repo/sample-note.md`.

=== "4. cleanup"

    Dọn workspace tạm nhưng giữ lại bằng chứng:

    ```sh
    .claude/skills/verify/scripts/verify.mjs cleanup --run-id "$RUN_ID"
    ```

    `cleanup` xóa `/tmp/bank-verify-run-1/` và giữ bằng chứng trong `/tmp/bank-verify-evidence-run-1/`.

### Đánh giá prompt (Prompt eval)

**Prompt eval** thuộc tầng kiểm tra động vì test code thông thường không đo được liệu một câu chữ mới trong `prompts/` hay `rules/` có làm agent hành xử tốt hơn hoặc ít nhất không tệ đi hay không.

Chính sách kiểm tra chia làm hai tầng (`docs/policies/prompt-standards.md`, `prompts/skills/evaluation/evaluate-prompt-change/SKILL.md`): tầng **check** (`tools/check-prompts/check-prompts.mjs`, `bin/prompt-refs.test.mjs`, `bank check`, `check-playbooks`) chạy tự động trên CI không tốn token; tầng **eval** chỉ được gợi ý kèm ước tính chi phí cho từng phạm vi (vài case, một phần, toàn bộ), và chỉ chạy phạm vi owner chọn, có thể là không chạy.

| Phương pháp | Câu hỏi trả lời | Dùng model? | Harness / lệnh |
|---|---|---|---|
| **Static** | Mọi key, đường dẫn và giá trị được trích có tồn tại và khớp không | Không | `node tools/check-prompts/check-prompts.mjs origin/main` |
| **Probe** | Agent chỉ đọc đoạn text vừa sửa có làm đúng không | Có (ít lượt) | `node eval/run.mjs <suite> --only <ids>` |
| **A/B** | So sánh bản cũ (`origin/main`) và bản mới trên cùng tập ca thử | Có | `node eval/run.mjs <suite> --mode compare` |
| **Trigger** | `description` của skill có kích hoạt đúng lúc và không kích hoạt nhầm không | Có | `node eval/run.mjs skills/<skill>` |
| **Live smoke** | Luồng thật có chạy thông từ đầu đến cuối trên code mới trong sandbox không | Có | Sandbox riêng (ví dụ `eval/suites/curate/sandbox.sh`) |

Khi chạy headless cho các phương pháp dùng model, runner mặc định là `agy -p` vì có ngân sách lớn hơn; chỉ dùng `claude -p` khi ngân sách cho phép và đối tượng đọc thực tế của prompt là Claude (`prompts/skills/evaluation/evaluate-prompt-change/references/headless-cli.md`).

!!! warning "Lưu ý khi chạy `agy` smoke"
    `agy` smoke giữ nguyên `HOME` thật (nơi lưu phiên đăng nhập `agy`) và chỉ đổi `MEMORY_BANK` sang bank sandbox để cô lập dữ liệu.

??? info "Chi tiết cô lập `agy` smoke"
    Nếu gán `HOME` sang thư mục tạm, `agy` sẽ báo `"Please sign in"`. Vì vậy runner chỉ ghi đè `MEMORY_BANK=<sandbox bank>` và bỏ `ORCA_TERMINAL_HANDLE`, `ORCA_AGENT_LAUNCH` trừ khi bài thử cần start worker.

Bốn bộ eval có sẵn trong `eval/suites/` (đều chạy qua `node eval/run.mjs <suite>`):

- **Memory protocol eval** (`memory-protocol`): chạy kiểm tra không tốn model bằng `node eval/run.mjs memory-protocol --dry`, sau đó chạy thật với `node eval/run.mjs memory-protocol --jobs 4` (so sánh cũ/mới bằng `--mode compare`, chi tiết trong `eval/suites/memory-protocol/README.md`).
- **Search eval** (`search`): chạy `node eval/run.mjs search` để chấm các chế độ tìm kiếm của `bin/feature/bank/search.mjs` (chi tiết `--queries` trong `eval/suites/search/README.md`).
- **Curate eval** (`curate`): chạy role eval của curate với `node eval/run.mjs curate` hoặc sandbox `eval/suites/curate/sandbox.sh` (chi tiết trong `eval/suites/curate/README.md`).
- **Skill evals** (`skills/`): chạy probe/trigger cho từng skill, ví dụ `node eval/run.mjs skills/evaluate-prompt-change`.

Chi tiết tham số và cách đọc kết quả nằm trong `eval/README.md`.

```mermaid
flowchart LR
    S["1. Static (không model)\nnode tools/check-prompts/check-prompts.mjs origin/main"]:::static --> P["2. Probe / Trigger (ít lượt)\nnode eval/run.mjs <suite>"]:::dynamic
    P --> A["3. A/B hoặc Live smoke\nSo với origin/main hoặc chạy sandbox"]:::dynamic
```

### Ví dụ: kiểm tra một câu chữ mới trong prompt

=== "1. Static (không model)"

    Kiểm tra ngay xem mọi key và đường dẫn được trích có tồn tại không:

    ```sh
    node tools/check-prompts/check-prompts.mjs origin/main
    ```

=== "2. Probe (có model)"

    Chạy 3 lượt trên agent chỉ đọc đoạn text vừa sửa và kiểm tra tool call cùng trạng thái cuối:

    ```sh
    node eval/run.mjs skills/evaluate-prompt-change --only q1 --repeat 3
    ```

    `eval/run.mjs` chạy `claude -p` trên từng ca thử qua `probe.mjs`.

## Kiểm chứng hình thức (Formal)

**TLA+ model checking** (kiểm tra mô hình TLA+) là kỹ thuật mô tả hệ thống dưới dạng các trạng thái và bước chuyển, rồi cho máy duyệt vét cạn mọi đường đi có thể để tìm trường hợp phá vỡ bất biến (invariant).
Khác với test thông thường chỉ lấy mẫu một số kịch bản cụ thể, model checking tìm ra cả những race condition hoặc lỗi thứ tự hiếm gặp.

Những gì Luna chạy hôm nay qua skill `.claude/skills/curate-run-model/` (`.claude/skills/curate-run-model/SKILL.md`):

- **Phạm vi kiểm tra**: mô hình kiểm chứng các tính chất đồng thời (concurrency) và quá hạn (staleness) cho vòng đời lượt chạy curate (xem [Curate](curate.md)) qua các nhánh background gating, foreground runs, thu hồi lock (lock reclamation), crash, hoàn tất, thất bại, resume và apply (`OneOpenRunPerProject`, `LockReclaimOnlyStale`, `StaleRunNeverPublished`).
- **Lệnh chạy**: `node .claude/skills/curate-run-model/run.mjs` (thêm `--traces` để in toàn bộ output của TLC và vết phản ví dụ).

??? info "Cơ chế tải và cache JRE + `tla2tools.jar`"
    Ở lần chạy đầu, script tải JRE và `tla2tools.jar` đã ghim phiên bản vào thư mục cache của người dùng (`~/Library/Caches/curate-run-model` trên macOS, `$XDG_CACHE_HOME/curate-run-model` trên hệ khác), kiểm tra checksum SHA-256 rồi dùng lại cho các lần sau.

### Ví dụ: phản ví dụ TLA+ từ `curate-run-model`

=== "1. Chạy model"

    Chạy bộ kiểm tra TLA+ kèm vết phản ví dụ:

    ```sh
    node .claude/skills/curate-run-model/run.mjs --traces
    ```

=== "2. Đọc phản ví dụ"

    Check `good:OneOpenRunPerProject` in ra phản ví dụ cho race condition khi lock quá hạn mặc định 3 giờ:

    ```text
    Invariant OneOpenRunPerProject is violated.
    State 1: bg.mjs gate() lấy bg.lock (t = 0) và chạy run 1 trên p1 (status = running, alive = true)
    State 2: t vượt quá STALE_MS (bg.lock mtimeMs không được làm mới)
    State 3: driver.mjs foreground takeLock() thu hồi lock đang sống và chạy run 2 trên p1 -> hai run cùng alive và running
    ```

## Thuật ngữ

Static verification
:   Kiểm tra đọc code, cấu hình, Markdown và metadata mà không chạy hành vi thực thi.

Dynamic verification
:   Kiểm tra thực thi code, hook, web UI hoặc prompt trong môi trường chạy thật.

Prompt eval
:   Đánh giá thay đổi đối với prompt, skill, command, agent hoặc hook output bằng các phương pháp từ Static đến Live smoke.

Formal verification
:   Kiểm tra mô hình toán học bằng TLA+ để duyệt vét cạn mọi trạng thái đạt được và tìm vi phạm bất biến.
