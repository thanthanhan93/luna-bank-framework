# Audit và Measures

Audit giúp bạn kiểm tra một nhận định về framework bằng bằng chứng và ngưỡng do bạn đặt.
Measure là phép đo trên một nhóm dữ liệu xác định, chẳng hạn chi phí theo tuần hoặc tỷ lệ run Curate thành công.
Bạn có thể xem measure trước khi có ngưỡng, nhưng con số đó chưa có kết luận đạt hay không đạt.

## Nhìn một lượt

```mermaid
flowchart TD
    A["Dữ liệu phiên, bank, Curate, PR"] --> B["Snapshot<br/>Lưu dòng nguồn vào lịch sử"]
    B --> C["Report<br/>Tính measure khi bạn đọc"]
    C --> D["Dashboard<br/>Hiển thị số và xu hướng"]
    C --> E["Audit<br/>Đối chiếu bằng chứng với ngưỡng bạn duyệt"]
```

| Bước | Là gì |
|---|---|
| Snapshot | Một lần thu thập dữ liệu, có dấu thời điểm thu thập. |
| Report | Tính lại measure từ lịch sử và các nguồn sẵn có khi được yêu cầu. |
| Dashboard | Trang HTML tĩnh dựng từ report và dữ liệu Curate. |
| Audit | Cần thêm câu hỏi, bằng chứng và ngưỡng để đi đến kết luận. |

## Snapshot lấy dữ liệu khi nào?

- **Tự động.** Khi bắt đầu session, hệ thống kiểm tra snapshot đã đến hạn chưa và có thể chạy thu thập ở nền.
- **Chu kỳ.** Mặc định bảy ngày, cấu hình qua `BANK_AUDIT_SNAPSHOT_DAYS`.
- **Thủ công.** `bank audit snapshot` chạy ở foreground để bạn thấy kết quả hoặc lỗi.
- **Nơi lưu.** `audit/history.jsonl` trong bank. Thu thập lại không thêm bản sao của cùng dòng nguồn.

| Tình huống | Điều xảy ra |
|---|---|
| Chưa đến hạn | `bank audit snapshot --due` báo chưa đến hạn và không thay đổi lịch sử. |
| Một nguồn lỗi | Các nguồn khác vẫn chạy; snapshot được đánh dấu thiếu một phần. |
| Bank không tồn tại, hoặc snapshot khác đang giữ lock | Lần chạy foreground báo lỗi và không tạo snapshot mới. |
| Chạy nền gặp lỗi | Session không hiện lỗi. Sửa nguyên nhân rồi chạy foreground để kiểm tra và thu thập lại. |
| Lỗi khác giữa chừng | Một số dòng đã ghi vẫn có thể còn trong lịch sử. |

## Đọc report như thế nào?

Chạy `bank audit report` để xem kỳ mới nhất của từng nhóm measure.
Mỗi kết quả cho biết giá trị, kỳ, đơn vị, cỡ mẫu `n` và dữ liệu còn thiếu nếu có.
`null` cho biết không có giá trị tính được, không phải bằng không.

| Khi muốn xem | Lệnh |
|---|---|
| Các kỳ trước | `bank audit report --all` |
| Một measure theo ID | `bank audit report --id <id>` |
| Dữ liệu máy đọc được | `bank audit report --json` |
| Không lấy dữ liệu PR từ xa | `bank audit report --offline` |
| Bối cảnh thay đổi của một PR | `bank audit report --pr <n>` |

### Khi report gặp vấn đề

- **`--offline`.** Bỏ qua các measure cần dữ liệu PR đã merge và nêu tên measure bị bỏ qua.
- **Một nguồn lỗi.** Report nêu lỗi ở measure liên quan và tiếp tục tính các measure khác.
- **Dòng lịch sử sai định dạng.** Bị bỏ qua; các dòng hợp lệ vẫn được đọc.
- **Lỗi lệnh.** ID không tồn tại, hoặc kết hợp `--pr` với `--id` hay `--all`.

### Report theo PR

Report theo PR cho thấy:

- thông tin PR, item và session liên quan;
- các kỳ measure trước và sau khi merge;
- chi phí session, PR cùng kỳ và các fix item trích dẫn PR đó.

Kỳ chứa lần merge được loại khỏi so sánh trước và sau.
Report nêu trường còn thiếu hoặc báo không có chuỗi dữ liệu theo ngày.
Các số trước và sau giúp điều tra thay đổi, nhưng tự chúng không chứng minh PR gây ra thay đổi đó.

## Các measure cho biết điều gì?

Report và dashboard có 54 measure, chia vào 4 tab của dashboard.
Mỗi measure trả lời một câu hỏi, liệt kê dưới đây theo tab.

### Tab Tổng quan (10)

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

### Tab Curate (13)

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

### Tab Orchestrate (13)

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

### Tab Bank memory (18)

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

### Ví dụ cách đọc và giới hạn

Năm measure dưới đây là ví dụ cho cách đọc kèm giới hạn; không phải toàn bộ danh sách.
Định nghĩa, dữ liệu đầu vào và giới hạn của từng measure nằm trong `docs/spec/audit/instruments.md`.

| Câu hỏi | Measure và cách đọc | Giới hạn cần xem |
|---|---|---|
| Session tốn bao nhiêu? | `session-cost-usd-per-week` cộng chi phí session theo tuần và platform. | Chi phí `agy` là ước tính; nguồn thiếu hoặc không có giá có thể làm giá trị thiếu. |
| Curate chạy có hoàn tất? | `curate-success-share` chia số run có trạng thái mới nhất là `ready`, `reviewed` hoặc `committed` cho tất cả run trong tuần. | Run còn `running` chưa được tính là thành công; thành công không đồng nghĩa mọi nháp đã được duyệt. |
| Nháp Curate được chấp nhận bao nhiêu? | `curate-accept-share` tính tỷ lệ mục được áp dụng trên các quyết định áp dụng, từ chối, veto và bỏ qua, theo layer. | Measure chỉ đọc các dòng Curate phiên bản v3; các run v1 và v2 thiếu dữ liệu cần thiết. |
| Knowledge có được tìm và đọc? | `bank-search-zero-hit-share` là tỷ lệ lượt tìm không có kết quả; `knowledge-read-count` đếm lượt đọc note. | Lượt tìm không có output không được tính vào tỷ lệ; note được inject không để lại dấu Read. |
| Guard hoạt động ra sao? | `guard-pass-fail-and-top-5` cho tỷ lệ pass, fail và các guard chạy nhiều nhất theo tuần. | Đây là kết quả guard ghi nhận, không tự chứng minh mọi rule đều được tuân thủ. |

Xem `n`, kỳ, platform và `missing` trước khi so sánh hai con số.
Một measure có thể là **proxy**, tức số đo thay thế cho điều muốn biết, hoặc chỉ có dữ liệu một phần.
Ví dụ, không thấy lượt Read không chứng minh agent chưa dùng một note được inject vào context.

## Dashboard hiển thị gì?

Chạy `node tools/audit-dashboard.mjs` để tạo dashboard trong `work/<project>/docs/audit-measures-dashboard/` của bank.

| Phần | Nội dung |
|---|---|
| Tab | Tổng quan, Curate, Orchestrate, Bank memory, và một tab hướng dẫn thuật ngữ. |
| Ô measure | Lấy từ `bank audit report --all --json`. Mỗi ô có measure, kỳ, giá trị, cỡ mẫu và dấu hiệu dữ liệu thiếu khi có. |
| Chi tiết Curate | Đọc thêm cache Curate. |
| Panel tác động thay đổi | Hiển thị khi truyền `prImpacts` vào dashboard. |

### Cách đọc dashboard

- **Xu hướng.** Vẽ khi có ít nhất ba kỳ; một hoặc hai kỳ hiển thị dưới dạng trạng thái sớm.
- **Dấu `*`.** Chỉ kỳ đang diễn ra, nên giá trị còn có thể thay đổi.
- **`tốt = tăng` hoặc `tốt = giảm`.** Chỉ hướng cải thiện của measure, không phải kết luận đạt ngưỡng.

### Khi dashboard gặp vấn đề

- **`--offline`.** Các ô bị bỏ qua vẫn hiện và banner nêu measure bị bỏ qua.
- **Report tác động của một PR lỗi.** Dashboard ghi lỗi cho PR đó và vẫn tạo phần còn lại.
- **Kiểm tra.** `node tools/audit-dashboard.mjs --verify <file>` kiểm tra ô measure khớp với dữ liệu report.

## Khi nào một con số thành kết luận audit?

Trước khi đọc dữ liệu cho một audit, bạn duyệt các mục sau.

1. Nhận định cần kiểm tra.
2. Ngưỡng.
3. Dữ liệu và nguồn đối chiếu độc lập.
4. Baseline, tức kết quả làm mốc để so sánh về sau.
5. Các phần loại trừ.

Sau đó người thực hiện tính measure, trình bày kết luận cùng bằng chứng và ghi nhận tác động của từng finding.
Bạn quyết định chấp nhận, bác bỏ hoặc để sau; finding được chấp nhận hoặc để sau có backlog item.
Không có ngưỡng được duyệt thì report chỉ đưa số, không kết luận pass hay fail.

### Judge

**Judge** là một model gán nhãn cho mẫu dữ liệu theo câu hỏi cố định.
Judge ghi nhãn và bằng chứng cho từng item; kết quả cần ghi lại prompt, model và mẫu đã dùng.
Một số measure của curate và bank-memory đã được owner đặt ngoài phạm vi.

| Chủ đề | Quy tắc |
|---|---|
| Model | Một model cố định, không thuộc họ Claude. Nếu model lỗi, run thất bại cho cả tuần thay vì chuyển sang model khác. |
| Mẫu | Item từng được chính model judge xử lý bị loại khỏi mẫu. |
| Đổi prompt hoặc model | Bắt đầu baseline mới, không so trực tiếp với baseline cũ. |
| Chạy | `bank audit judge` chạy judge cho tuần ISO đã kết thúc gần nhất. File nhãn đã có được bỏ qua khi chạy lại. |
| Không có dữ liệu, hoặc judge lỗi | Kết quả lệnh nêu trạng thái tương ứng. |

Bạn kiểm tra một phần mẫu của judge như sau.

1. Với mỗi khối 20 item, bạn gán nhãn item 1 đến 5 theo thứ tự đó, khi chưa thấy nhãn của judge.
2. Một script so hai bộ nhãn.
3. Nếu hai bộ không khớp, không dùng số do judge tạo cho đến khi kiểm tra lại.

## Nguồn

- `docs/spec/audit/README.md` định nghĩa luồng snapshot, report, audit và dashboard.
- `docs/spec/audit/instruments.md` định nghĩa measure, nguồn dữ liệu, giới hạn và judge.
- [Curate](curate.md) giải thích quá trình tạo và duyệt nháp được các measure Curate theo dõi.
