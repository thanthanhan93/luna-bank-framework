# Audit và Measures

!!! abstract "Tóm tắt trong 10 giây"
    **Audit** kiểm tra một nhận định về framework bằng bằng chứng và ngưỡng do bạn duyệt trước khi đọc số.
    Dữ liệu đi qua bốn chặng: **Snapshot** gom dòng nguồn vào `audit/history.jsonl`, **Report** tính lại 54 **measure** khi đọc, **Dashboard** dựng trang HTML tĩnh theo 4 tab, và **Audit** đối chiếu số đo với ngưỡng để ra kết luận.
    Nguồn chính thức: `docs/spec/audit/README.md`, `docs/spec/audit/instruments.md` và `bin/feature/audit/`.

## Các thành phần chính

<div class="grid cards" markdown>

-   :material-camera-outline:{ .lg } **Snapshot (`bank audit snapshot`)**

    ---

    Thu thập dữ liệu từ session, bank, Curate và PR thành các dòng nguồn trong `audit/history.jsonl`.
    Chạy tự động ở nền khi mở phiên nếu đến hạn 7 ngày, hoặc chạy thủ công ở foreground.

-   :material-chart-box-outline:{ .lg } **Measures (54 chỉ số)**

    ---

    Phép đo trên một nhóm dữ liệu xác định, chia vào 4 tab: Tổng quan (10), Curate (13), Orchestrate (13) và Bank memory (18).
    Xem được trước khi có ngưỡng, nhưng chưa tự kết luận đạt hay không đạt.

-   :material-file-chart-outline:{ .lg } **Report (`bank audit report`)**

    ---

    Tính lại measure từ lịch sử và nguồn sẵn có tại thời điểm đọc.
    Hỗ trợ lọc theo ID, xem mọi kỳ (`--all`), xuất JSON, chạy `--offline` hoặc xem bối cảnh một PR (`--pr <n>`).

-   :material-view-dashboard-outline:{ .lg } **Dashboard & Audit (`audit-dashboard.mjs`)**

    ---

    Dựng trang HTML tĩnh trong `work/<project>/docs/audit-measures-dashboard/` với 4 tab số liệu và 1 tab thuật ngữ.
    Audit bổ sung câu hỏi, ngưỡng, đối chiếu độc lập và quyết định xử lý finding (kèm **Judge** cho mẫu cần gán nhãn).

</div>

```mermaid
flowchart LR
    S["Dữ liệu phiên, bank,<br/>Curate, PR"]:::source --> SN["Snapshot<br/>Ghi audit/history.jsonl"]:::collect
    SN --> RP["Report<br/>Tính 54 measure khi đọc"]:::compute
    RP --> DB["Dashboard<br/>Trang HTML 4 tab + thuật ngữ"]:::compute
    RP --> AU["Audit & Judge<br/>Đối chiếu ngưỡng bạn duyệt"]:::decision

    classDef source fill:#f1f5f9,stroke:#475569,color:#0f172a
    classDef collect fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef compute fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef decision fill:#fff3e0,stroke:#ef6c00,color:#e65100
```

## Khi nào snapshot chạy và thu thập gì?

Snapshot lấy dữ liệu từ các nguồn hiện có và nối thêm vào `audit/history.jsonl` trong bank.
Thu thập lại trên cùng dữ liệu không tạo thêm bản sao của cùng dòng nguồn.

```mermaid
flowchart TD
    T{"Kích hoạt snapshot"}:::source -->|"Đầu phiên (--due --bg)"| D{"Quá chu kỳ<br/>7 ngày?"}:::collect
    D -->|"Chưa đến hạn"| SKIP["Bỏ qua, giữ nguyên lịch sử"]:::source
    D -->|"Đã đến hạn"| BG["Chạy nền (--bg)"]:::collect
    T -->|"Thủ công (foreground)"| LK{"Kiểm tra bank &<br/>snapshot lock"}:::collect
    BG --> LK
    LK -->|"Thiếu bank hoặc kẹt lock"| ERR["Foreground báo lỗi;<br/>--bg thoát 0 im lặng"]:::warn
    LK -->|"Sẵn sàng"| RUN["Chạy các collector"]:::collect
    RUN -->|"Một nguồn lỗi"| PART["Ghi phần thành công,<br/>đánh dấu thiếu một phần"]:::warn
    RUN -->|"Mọi nguồn xong"| OK["Ghi snapshot marker<br/>vào audit/history.jsonl"]:::compute

    classDef source fill:#f1f5f9,stroke:#475569,color:#0f172a
    classDef collect fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef compute fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef warn fill:#ffebee,stroke:#c62828,color:#b71c1c
```

- **Tự động ở nền.** Khi bắt đầu session, hệ thống kiểm tra snapshot đã đến hạn chưa (`--due --bg`) và có thể chạy thu thập ở nền mà không làm nghẽn phiên.
- **Chu kỳ.** Mặc định 7 ngày, cấu hình qua `BANK_AUDIT_SNAPSHOT_DAYS`.
- **Thủ công ở foreground.** `bank audit snapshot` chạy trực tiếp để bạn thấy ngay kết quả, cảnh báo hoặc lỗi.

??? info "Chi tiết các nhánh lỗi và trạng thái khi chạy snapshot"
    | Tình huống | Điều xảy ra |
    |---|---|
    | Chưa đến hạn (`--due`) | `bank audit snapshot --due` báo chưa đến hạn, exit `0` và không thay đổi lịch sử. |
    | Một collector lỗi | Các collector khác vẫn chạy; snapshot được đánh dấu thiếu một phần; foreground báo lỗi trên stderr và vẫn exit `0`. |
    | Bank không tồn tại, hoặc snapshot khác đang giữ lock | Lần chạy foreground báo lỗi (exit `1`) và không tạo snapshot mới; chạy `--bg` thoát `0` im lặng. |
    | Chạy nền gặp lỗi | Session không hiện lỗi. Sửa nguyên nhân rồi chạy `bank audit snapshot` ở foreground để kiểm tra và thu thập lại. |
    | Lỗi bất ngờ giữa chừng | Một số dòng đã ghi trước khi lỗi vẫn có thể còn trong `audit/history.jsonl`. |

## Report chứa gì và đọc như thế nào?

Chạy `bank audit report` để xem kỳ mới nhất của từng nhóm measure.
Mỗi kết quả nêu ID, kỳ, giá trị, đơn vị, cỡ mẫu `n` và danh sách dữ liệu còn thiếu nếu có.
`null` nghĩa là không có giá trị tính được, không phải bằng không.

| Khi muốn xem | Lệnh |
|---|---|
| Kỳ mới nhất của mọi nhóm | `bank audit report` |
| Các kỳ trước nữa | `bank audit report --all` |
| Một measure theo ID | `bank audit report --id <id>` |
| Dữ liệu máy đọc được | `bank audit report --json` |
| Bỏ qua dữ liệu PR từ xa | `bank audit report --offline` |
| Bối cảnh thay đổi của một PR | `bank audit report --pr <n>` |

### Ví dụ: từ snapshot đến report và dashboard

=== "1. Kiểm tra và thu thập snapshot"

    Chạy foreground để đảm bảo dữ liệu nguồn mới nhất đã vào `audit/history.jsonl` và không có collector nào âm thầm lỗi:

    ```sh
    node bin/bank.mjs audit snapshot --due
    node bin/bank.mjs audit snapshot
    ```

=== "2. Đọc report tổng hợp"

    Xem kỳ mới nhất hoặc lọc một measure cụ thể, kèm cờ `--offline` nếu không cần gọi GitHub lấy PR đã merge:

    ```sh
    node bin/bank.mjs audit report
    node bin/bank.mjs audit report --id curate-success-share --all
    node bin/bank.mjs audit report --offline --json
    ```

=== "3. Đọc bối cảnh theo PR"

    Khi điều tra tác động của một PR đã merge, dùng `--pr <n>` để xem thông tin PR, item, session liên quan, chi phí session, PR cùng kỳ, fix item trích dẫn PR đó và chuỗi trước/sau khi merge (kỳ chứa lần merge được loại khỏi so sánh):

    ```sh
    node bin/bank.mjs audit report --pr 745
    ```

    Nếu thiếu chuỗi theo ngày, lệnh ghi rõ trường còn thiếu hoặc `no dated series`.
    Các số trước và sau giúp điều tra thay đổi, nhưng tự chúng không chứng minh PR gây ra thay đổi đó.

=== "4. Dựng và kiểm tra dashboard"

    Tạo trang HTML tĩnh trong `work/<project>/docs/audit-measures-dashboard/` rồi kiểm tra đối khớp với dữ liệu report:

    ```sh
    node tools/audit-dashboard.mjs
    node tools/audit-dashboard.mjs --verify <file>
    ```

??? info "Khi report gặp sự cố (--offline, lỗi nguồn, dòng hỏng, sai cú pháp)"
    - **`--offline`.** Bỏ qua các measure cần dữ liệu PR đã merge và nêu tên các measure bị bỏ qua (cả ở stderr lẫn trường `skipped` trong JSON).
    - **Một nguồn (loader) lỗi.** Report nêu lỗi ở measure liên quan và tiếp tục tính các measure khác; các measure dùng chung một loader chỉ chạy loader đó một lần mỗi lượt report.
    - **Cache PR đã merge.** Nếu `.cache/audit/gh-merged-prs.json` còn mới hơn `gh.merged_prs_cache_ttl_ms`, report đọc cache thay vì gọi `gh`; nếu gọi `gh` lỗi, report dùng lại cache cũ.
    - **Dòng lịch sử sai định dạng.** Bị bỏ qua kèm cảnh báo trên stderr; các dòng hợp lệ vẫn được đọc.
    - **Lỗi lệnh.** ID không tồn tại, thiếu giá trị `--id`, hoặc kết hợp `--pr` với `--id` hay `--all` đều báo lỗi usage trên stderr và exit `2`.

## 54 measure đo lường những gì?

Report và dashboard có 54 measure, chia vào 4 tab của dashboard.
Mỗi measure trả lời một câu hỏi cụ thể; mở từng nhóm dưới đây để xem danh sách đầy đủ.

??? info "Tab Tổng quan (10 measure)"
    | Measure | Trả lời câu hỏi |
    |---|---|
    | `session-cost-usd-per-week` | Chi phí session mỗi tuần là bao nhiêu? |
    | `sessions-per-week` | Mỗi tuần chạy bao nhiêu session? |
    | `session-cache-hit-share` | Tỉ lệ prompt token hit cache? |
    | `curate-success-share` | Tỉ lệ run curate thành công? |
    | `guard-block-fires-per-session` | Guard block kích hoạt bao nhiêu lần / session? |
    | `knowledge-notes-created-per-week` | Số knowledge note tạo mới mỗi tuần? |
    | `sessions-per-cli-role-week` | CLI và role nào chạy nhiều session nhất trong tuần? |
    | `cost-by-model` | Chi phí session mỗi tuần chia theo model ra sao? |
    | `role-model-cost-week` | Chi phí tuần theo nhóm role và model ra sao? |
    | `cost-by-project` | Project nào tiêu tốn nhiều chi phí session nhất? |

??? info "Tab Curate (13 measure)"
    | Measure | Trả lời câu hỏi |
    |---|---|
    | `curate-failed-run-share` | Tỉ lệ run curate thất bại? |
    | `curate-dropped-items-per-run` | Số mục bị bỏ (dropped) mỗi run? |
    | `curate-omissions-per-run` | Số lỗi bỏ sót (omission) mỗi run? |
    | `curate-fix-prs-per-month` | Mỗi tháng cần bao nhiêu fix PR cho curate? |
    | `curate-duration-and-manual-share` | Mỗi run curate mất bao lâu và bao nhiêu % chạy tay? |
    | `curate-usd-burned` | Mỗi tuần đốt bao nhiêu USD cho curate? |
    | `curate-role-cost-and-timeouts` | Role nào tốn tiền nhất mỗi lần gọi và hay bị timeout? |
    | `curate-usd-per-kept-item` | Chi phí curate cho mỗi mục được giữ lại? |
    | `curate-written-invalidated-share` | Tỉ lệ note do curate viết bị hủy (invalidated)? |
    | `curate-accept-share` | Tỉ lệ bản nháp được chấp nhận? |
    | `curate-accepted-items-per-run` | Số mục được chấp nhận mỗi run? |
    | `curate-finding-share-by-kind` | Phân loại lỗi curate tự bắt được (findings)? |
    | `curate-decline-reasons-by-layer` | Lý do rule, skill và note bị từ chối / bỏ qua? |

??? info "Tab Orchestrate (13 measure)"
    | Measure | Trả lời câu hỏi |
    |---|---|
    | `orchestrate-handoff-to-merge-hours-median` | Các task orchestrate có đang merge nhanh hơn không? |
    | `backlog-throughput-and-merge-time` | Mỗi tuần có bao nhiêu backlog item đi từ dispatch tới merge? |
    | `orchestrate-usd-per-run` | Chi phí trung vị mỗi run orchestrate? |
    | `subagent-cost-share` | Tỉ trọng chi phí dành cho subagent? |
    | `orchestrate-prompt-bytes` | Bộ file prompt orchestrate nặng bao nhiêu bytes hiện tại? |
    | `orchestrate-owner-turns-per-run` | Owner cần bao nhiêu lượt để điều hướng một run? |
    | `autonomy-turn-class-share` | Agent có đang tự xử lý nhiều lượt hơn không? |
    | `unwanted-stop-or-workaround-share` | Tỉ lệ run gặp dừng ngoài ý muốn hoặc workaround? |
    | `consistency-run-kind-share` | Cơ cấu loại công việc (run kind) có ổn định qua các tuần? |
    | `verified-body-complete` | Tỉ lệ PR có phần mô tả xác minh (verified body) đầy đủ? |
    | `hq-no-rework-share-proxy` | Tỉ lệ PR merge xong không phải mở PR sửa lại (rework)? |
    | `fix-prs-per-merged-pr` | Tỉ lệ fix PR trên mỗi PR đã merge? |
    | `role-map-misses-per-week` | Role-map bị miss bao nhiêu lần và worker chờ bao lâu? |

??? info "Tab Bank memory (18 measure)"
    | Measure | Trả lời câu hỏi |
    |---|---|
    | `knowledge-notes-invalidated-per-week` | Knowledge có đang tăng nhanh hơn tốc độ cũ/hủy không? |
    | `knowledge-notes-unread-90d` | Bao nhiêu note đang hoạt động chưa từng được đọc trong 90 ngày? |
    | `knowledge-read-count` | Số lượt đọc knowledge note mỗi tuần? |
    | `knowledge-summary-defects-share` | Tỉ lệ note có lỗi summary (thiếu hoặc >80 ký tự)? |
    | `bank-search-calls-per-session` | Agent gọi bank search bao nhiêu lần mỗi session? |
    | `bank-search-zero-hit-share` | Tỉ lệ lệnh bank search trả về 0 kết quả (zero-hit)? |
    | `session-start-chars` | Context đầu session có đang nằm dưới ngưỡng phình (12k)? |
    | `session-start-composition` | Thành phần context đầu session gồm những gì mỗi tuần? |
    | `skill-miss-share` | Tỉ lệ skill bị bỏ lỡ trigger và những skill nào chưa từng nạp? |
    | `rule-skill-stock` | Tồn kho rule & learned skill theo scope mỗi tuần (số lượng & token)? |
    | `cleanup-actions-per-month` | Mỗi tháng thực hiện những thao tác dọn dẹp nào? |
    | `cleanup-tokens-saved-per-batch` | Mỗi đợt dọn dẹp tiết kiệm được bao nhiêu token? |
    | `rule-skill-stock-flow` | Tăng trưởng vs dọn dẹp: token thêm mới và cắt giảm mỗi tháng? |
    | `guard-inject-fires-per-session` | Guard inject kích hoạt bao nhiêu lần mỗi session? |
    | `guard-pass-fail-and-top-5` | Guard nào chạy nhiều nhất và tỉ lệ pass / fail ra sao? |
    | `corrects-lines-per-month` | Mỗi tháng ghi nhận bao nhiêu dòng sửa sai (CORRECTS)? |
    | `recorded-mistakes` | Mỗi tháng ghi nhận bao nhiêu lỗi (recorded mistakes)? |
    | `tool-errors-per-session` | Mỗi session phát sinh bao nhiêu lỗi tool và lỗi nào nhiều nhất? |

### Ví dụ cách đọc kèm giới hạn

Năm measure dưới đây minh họa cách đọc con số cùng giới hạn đi kèm; định nghĩa đầy đủ của cả 54 measure nằm trong `docs/spec/audit/instruments.md`.

| Câu hỏi | Measure và cách đọc | Giới hạn cần xem |
|---|---|---|
| Session tốn bao nhiêu? | `session-cost-usd-per-week` cộng chi phí session theo tuần và platform. | Chi phí `agy` là ước tính; nguồn thiếu hoặc không có giá có thể làm giá trị thiếu. |
| Curate chạy có hoàn tất? | `curate-success-share` chia số run có trạng thái mới nhất là `ready`, `reviewed` hoặc `committed` cho tất cả run trong tuần. | Run còn `running` chưa được tính là thành công; thành công không đồng nghĩa mọi nháp đã được duyệt. |
| Nháp Curate được chấp nhận bao nhiêu? | `curate-accept-share` tính tỷ lệ mục được áp dụng trên các quyết định áp dụng, từ chối, veto và bỏ qua, theo layer. | Measure chỉ đọc các dòng Curate phiên bản v3; các run v1 và v2 thiếu dữ liệu cần thiết. |
| Knowledge có được tìm và đọc? | `bank-search-zero-hit-share` là tỷ lệ lượt tìm không có kết quả; `knowledge-read-count` đếm lượt đọc note. | Lượt tìm không có output không được tính vào tỷ lệ; note được inject không để lại dấu Read. |
| Guard hoạt động ra sao? | `guard-pass-fail-and-top-5` cho tỷ lệ pass, fail và các guard chạy nhiều nhất theo tuần. | Đây là kết quả guard ghi nhận, không tự chứng minh mọi rule đều được tuân thủ. |

!!! warning "Kiểm tra `n`, kỳ, platform và `missing` trước khi so sánh"
    Một measure có thể là **proxy**, tức số đo thay thế cho điều muốn biết, hoặc chỉ có dữ liệu một phần.
    Ví dụ, không thấy lượt Read không chứng minh agent chưa dùng một note đã được inject vào context.

## Dashboard hiển thị gì?

Chạy `node tools/audit-dashboard.mjs` để tạo trang HTML tĩnh trong `work/<project>/docs/audit-measures-dashboard/` của bank.

- **Bốn tab số liệu và một tab thuật ngữ.** Gồm Tổng quan, Curate, Orchestrate, Bank memory và tab hướng dẫn thuật ngữ.
- **Ô measure.** Đọc từ `bank audit report --all --json`; mỗi ô có ID, kỳ, giá trị, cỡ mẫu `n` và dấu hiệu dữ liệu thiếu khi có.
- **Chi tiết Curate và tác động PR.** Đọc thêm cache Curate và hiển thị panel tác động thay đổi khi truyền `prImpacts` vào dashboard.

!!! tip "Cách đọc xu hướng và ký hiệu trên dashboard"
    - **Xu hướng** chỉ vẽ khi có ít nhất 3 kỳ; 1 hoặc 2 kỳ hiển thị dưới dạng trạng thái sớm.
    - **Dấu `*`** đánh dấu kỳ đang diễn ra, nên giá trị còn có thể thay đổi.
    - **`tốt = tăng` hoặc `tốt = giảm`** chỉ hướng cải thiện của measure, không phải kết luận đạt ngưỡng.

??? info "Khi dashboard gặp vấn đề (--offline, lỗi PR impact, --verify)"
    - **`--offline`.** Các ô bị bỏ qua vẫn hiện và banner đầu trang nêu tên các measure bị bỏ qua.
    - **Report tác động của một PR lỗi.** Dashboard ghi lỗi cho PR đó và vẫn tạo phần còn lại.
    - **Kiểm tra tính khớp.** `node tools/audit-dashboard.mjs --verify <file>` kiểm tra mọi ô measure khớp với dữ liệu report JSON (exit `1` nếu lệch).

## Khi nào một con số thành kết luận audit?

Không có ngưỡng được bạn duyệt trước, report và dashboard chỉ đưa ra số liệu, không kết luận pass hay fail.
Một lượt audit hoàn chỉnh đi theo vòng khép kín từ duyệt tiêu chí đến xử lý finding.

```mermaid
flowchart TD
    C["1. Duyệt charter<br/>(nhận định, ngưỡng, nguồn đối chiếu,<br/>baseline, loại trừ)"]:::decision --> M["2. Tính measure<br/>(+ chạy Judge nếu cần)"]:::compute
    M --> J{"Cần Judge<br/>gán nhãn?"}:::compute
    J -->|"Không"| P["3. Trình bày kết luận,<br/>bằng chứng & tác động"]:::compute
    J -->|"Có"| SC["Bạn gán nhãn mù 5 item đầu<br/>mỗi khối 20 item"]:::decision
    SC -->|"Không khớp"| STOP["Dừng dùng số của Judge<br/>đến khi kiểm tra lại"]:::warn
    SC -->|"Khớp"| P
    P --> DEC{"4. Bạn quyết định<br/>từng finding"}:::decision
    DEC -->|"Chấp nhận / Để sau"| BL["Ghi quyết định +<br/>tạo backlog item"]:::collect
    DEC -->|"Bác bỏ"| REJ["Ghi nhận bác bỏ<br/>cùng ngày"]:::source

    classDef source fill:#f1f5f9,stroke:#475569,color:#0f172a
    classDef collect fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef compute fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef decision fill:#fff3e0,stroke:#ef6c00,color:#e65100
    classDef warn fill:#ffebee,stroke:#c62828,color:#b71c1c
```

### Quy trình audit và kiểm tra Judge theo từng bước

=== "1. Duyệt charter trước khi đọc số"

    Trước khi đọc dữ liệu cho một audit, bạn duyệt đủ 5 mục sau:

    1. Nhận định cần kiểm tra.
    2. Ngưỡng (bar).
    3. Dữ liệu và nguồn đối chiếu độc lập.
    4. Baseline, tức kết quả làm mốc để so sánh về sau.
    5. Các phần loại trừ.

=== "2. Chạy Judge (nếu cần gán nhãn)"

    **Judge** là một model gán nhãn cho mẫu dữ liệu theo câu hỏi cố định, ghi lại nhãn và bằng chứng cho từng item cùng prompt, model và mẫu đã dùng.
    Một số measure của curate và bank-memory đã được owner đặt ngoài phạm vi.

    ```sh
    node bin/bank.mjs audit judge
    ```

    `bank audit judge` chạy cho tuần ISO đã kết thúc gần nhất và bỏ qua file nhãn đã có khi chạy lại; nếu không có dữ liệu hoặc judge lỗi, lệnh báo trạng thái tương ứng.

=== "3. Kiểm tra chéo mẫu Judge"

    Bạn kiểm tra một phần mẫu của judge theo 3 bước:

    1. Với mỗi khối 20 item, bạn gán nhãn item 1 đến 5 theo thứ tự đó khi chưa thấy nhãn của judge.
    2. Một script so hai bộ nhãn.
    3. Nếu hai bộ không khớp, không dùng số do judge tạo cho đến khi kiểm tra lại.

=== "4. Trình bày finding và quyết định"

    Người thực hiện tính measure, trình bày kết luận cùng bằng chứng và ghi nhận tác động của từng finding.
    Bạn quyết định chấp nhận, bác bỏ hoặc để sau; finding được chấp nhận hoặc để sau được tạo backlog item tương ứng.

!!! danger "Quy tắc giữ tính khách quan của Judge"
    - Dùng một model cố định không thuộc họ Claude; nếu model lỗi, run thất bại cho cả tuần thay vì tự chuyển sang model khác.
    - Item từng được chính model judge xử lý bị loại khỏi mẫu.
    - Đổi prompt hoặc đổi model bắt buộc phải bắt đầu baseline mới, không so trực tiếp với baseline cũ.

## Nguồn

- `docs/spec/audit/README.md` định nghĩa luồng snapshot, report, audit và dashboard.
- `docs/spec/audit/instruments.md` định nghĩa measure, nguồn dữ liệu, giới hạn và judge.
- [Curate](curate.md) giải thích quá trình tạo và duyệt nháp được các measure Curate theo dõi.

## Thuật ngữ

Snapshot
:   Một lần thu thập dòng nguồn vào `audit/history.jsonl` kèm dấu thời điểm thu thập; chạy lại trên cùng dữ liệu không tạo bản sao.

Measure
:   Phép đo định lượng trên một nhóm dữ liệu xác định, trả về giá trị, kỳ, đơn vị, cỡ mẫu `n` và danh sách dữ liệu thiếu.

Proxy
:   Số đo thay thế cho điều thực sự muốn biết (ví dụ số lượt Read thay cho việc agent có dùng note hay không).

Report
:   Kết quả tính lại các measure từ lịch sử và nguồn sẵn có tại thời điểm chạy `bank audit report`.

Audit
:   Quá trình kiểm tra một nhận định bằng measure, bằng chứng và ngưỡng đã được bạn duyệt trước khi đọc số.

Judge
:   Model cố định ngoài họ Claude dùng để gán nhãn kèm bằng chứng cho mẫu dữ liệu theo câu hỏi cố định, có đối chiếu mù với người dùng.
