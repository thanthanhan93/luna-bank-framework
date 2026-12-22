---
hide:
  - navigation
  - toc
---

# Luna Bank Framework

Bộ nhớ dùng chung cho agent trên Claude Code, opencode và agy: mỗi phiên để lại bài học, phiên sau nhận lại đúng phần cần dùng.
Mới dùng? Bắt đầu ở [Cài đặt](setup.md).

## Hệ thống chạy thế nào

Một vòng lặp bốn chặng; mỗi chặng có một trang riêng.

```mermaid
flowchart LR
  S["Phiên làm việc<br/>agent + hook"]:::cli --> L["Log và stub<br/>work/&lt;project&gt;/log"]:::store
  L --> C["Curate<br/>log thành rule và skill"]:::feature
  C --> K["Rules, skills<br/>(phiên tự ghi knowledge)"]:::knowledge
  K -->|"context lúc mở phiên"| S
```

<div class="lb-overview" markdown>
:material-map-outline:{ .lg } **Sơ đồ toàn cảnh** · 10 sơ đồ HTML tương tác: component map, vòng đời phiên, adapter parity, curate, guard engine...
[Xem Overview :octicons-arrow-right-24:](overview.md){ .md-button }
</div>

## Đi theo việc bạn cần

### Bắt đầu

<div class="grid cards lb-cards" markdown>

-   :material-cog-outline:{ .lg } **Cài đặt**

    ---

    Chạy `bank setup`, link skill/command/hook vào Claude Code, opencode và agy, gỡ cài đặt khi cần.

    [:octicons-arrow-right-24: Cài đặt](setup.md)

-   :material-database-outline:{ .lg } **Memory Bank**

    ---

    Năm layer `knowledge/`, `work/`, `rules/`, `skills/`, `guards/` trong một kho git riêng.

    [:octicons-arrow-right-24: Memory Bank](memory-bank.md)

-   :material-book-open-page-variant-outline:{ .lg } **Wiki**

    ---

    Kho tri thức cá nhân theo mẫu Karpathy LLM Wiki trong `~/bank/wiki`, tách biệt với năm layer của bank.

    [:octicons-arrow-right-24: Wiki](wiki.md)

-   :material-monitor-dashboard:{ .lg } **Bank UI**

    ---

    Giao diện web cục bộ `bank ui`: dashboard, tìm kiếm, Kanban, Guards, thùng rác và phục vụ `/guide/` cùng `/overview/`.

    [:octicons-arrow-right-24: Bank UI](ui.md)

-   :material-map-outline:{ .lg } **Overview**

    ---

    10 sơ đồ HTML tương tác vẽ hệ thống từ thành phần, vòng đời phiên đến cấu trúc code.

    [:octicons-arrow-right-24: Overview](overview.md)

-   :material-slash-forward-box:{ .lg } **Commands và Skills**

    ---

    Danh mục slash command và framework skill kèm mục đích sử dụng của từng lệnh.

    [:octicons-arrow-right-24: Commands và Skills](commands-skills.md)

</div>

### Bộ nhớ

<div class="grid cards lb-cards" markdown>

-   :material-magnify:{ .lg } **Search**

    ---

    Tìm knowledge note bằng từ khoá (FTS) và theo nghĩa; tự rơi về `fts-only` khi embedding lỗi.

    [:octicons-arrow-right-24: Search](search.md)

-   :material-recycle:{ .lg } **Curate**

    ---

    Biến log phiên thành rule và skill; curate không ghi note (phiên tự ghi khi xác minh fact). `curate-bg` tự chạy khi đủ `8` log đã kết thúc.

    [:octicons-arrow-right-24: Curate](curate.md)

-   :material-chart-line:{ .lg } **Audit**

    ---

    72 measure từ `audit/history.jsonl`, đối chiếu số đo với ngưỡng bạn duyệt để ra kết luận.

    [:octicons-arrow-right-24: Audit](audit.md)

</div>

### Tự động trong session

<div class="grid cards lb-cards" markdown>

-   :material-hook:{ .lg } **Hooks**

    ---

    Nạp context khi mở phiên, ghi stub khi kết thúc, chạy git hook và đối chiếu parity giữa các CLI.

    [:octicons-arrow-right-24: Hooks](hooks.md)

-   :material-shield-check-outline:{ .lg } **Guards**

    ---

    Chặn (`block`) hoặc thêm hướng dẫn (`inject`) tại đúng thời điểm trong phiên; fail open khi lỗi.

    [:octicons-arrow-right-24: Guards](guards.md)

</div>

### Công việc và điều phối

<div class="grid cards lb-cards" markdown>

-   :material-view-column-outline:{ .lg } **Backlog**

    ---

    Theo dõi việc kéo dài nhiều phiên qua các làn từ tạo mới tới hoàn tất trên Kanban.

    [:octicons-arrow-right-24: Backlog](backlog.md)

-   :material-account-group-outline:{ .lg } **Orchestration**

    ---

    Chia việc cho agent qua Orca, mỗi việc một worktree riêng, hộp thư bất đồng bộ và review độc lập.

    [:octicons-arrow-right-24: Orchestration](orchestration.md)

-   :material-layers-triple-outline:{ .lg } **pstack**

    ---

    Plugin quy trình với 22 playbook, 44 skill chủ động, 24 principle bị động và 4 agent chuyên biệt.

    [:octicons-arrow-right-24: pstack](pstack.md)

</div>

### Chất lượng

<div class="grid cards lb-cards" markdown>

-   :material-check-decagram-outline:{ .lg } **Verification**

    ---

    Kiểm chứng ba tầng tĩnh, động và hình thức (TLA+) từ cấu trúc file đến hành vi khi chạy.

    [:octicons-arrow-right-24: Verification](verification.md)

-   :material-graph-outline:{ .lg } **Kiến trúc code**

    ---

    Các layer một chiều trong `bin/` (`cmd`, `feature`, `entity`, `infra`, `source`) và structure test.

    [:octicons-arrow-right-24: Kiến trúc code](architecture.md)

</div>

## Ba lệnh đầu tiên

=== "1. Cài đặt"

    ```bash
    node bin/bank.mjs setup
    ```

    Link skill, command, hook vào CLI và tạo lệnh `bank`.

=== "2. Kiểm tra"

    ```bash
    bank check
    ```

    Báo lỗi cấu trúc bank và cỡ context phiên sau sẽ nhận.

=== "3. Mở giao diện"

    ```bash
    bank ui
    ```

    Dashboard, Kanban, Guards, `/overview/` và chính trang guide này ở `/guide/`.
