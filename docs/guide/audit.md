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

Những measure dưới đây là ví dụ để đọc report, không phải toàn bộ danh sách.
Định nghĩa, dữ liệu đầu vào và giới hạn của từng measure nằm trong `docs/spec/audit/instruments.md`.

| Câu hỏi | Measure và cách đọc | Giới hạn cần xem |
|---|---|---|
| Session tốn bao nhiêu? | `session-cost-usd-per-week` cộng chi phí session theo tuần và platform. | Chi phí `agy` là ước tính; nguồn thiếu hoặc không có giá có thể làm giá trị thiếu. |
| Curate chạy có hoàn tất? | `curate-success-share` chia số run có trạng thái `ready`, `reviewed` hoặc `committed` cho tất cả run trong tuần. | Run còn `running` chưa được tính là thành công; thành công không đồng nghĩa mọi nháp đã được duyệt. |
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
| Panel tác động thay đổi | Cho các PR đã merge gần nhất. Mặc định `12` PR (`audit.dashboard_pr_count`). |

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
