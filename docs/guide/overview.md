---
hide:
  - toc
---

# Overview: sơ đồ toàn cảnh

!!! abstract "Tóm tắt trong 10 giây"
    10 sơ đồ HTML tương tác vẽ hệ thống từ trên xuống: thành phần, luồng phiên, từng subsystem và cấu trúc code.
    Mở qua `bank ui` (đường dẫn `/overview/`); nguồn ở `docs/overview/`, spec dựng sơ đồ ở `docs/overview/specs/`.

## Toàn hệ thống

<div class="grid cards" markdown>

-   :material-sitemap-outline:{ .lg } **Component map**

    Một framework, ba trụ cột: nhớ (curate), lấy (retrieve), chặn (guard).

    [:octicons-link-external-16: Mở sơ đồ](/overview/01-component-map.html){ target=_blank }

-   :material-timeline-outline:{ .lg } **Vòng đời session**

    Trình tự hook và tương tác từ mở phiên đến kết thúc.

    [:octicons-link-external-16: Mở sơ đồ](/overview/02-session-lifecycle.html){ target=_blank }

-   :material-swap-horizontal:{ .lg } **Adapter parity**

    Claude Code, opencode, agy: event nào tương đương, chỗ nào bất đối xứng.

    [:octicons-link-external-16: Mở sơ đồ](/overview/04-adapter-parity.html){ target=_blank }

</div>

## Từng subsystem

<div class="grid cards" markdown>

-   :material-recycle:{ .lg } **Curate**

    Write path của `/curate`: log thành note, rule, skill.

    [:octicons-link-external-16: Mở sơ đồ](/overview/06-curate.html){ target=_blank }

-   :material-download-outline:{ .lg } **Retrieval và context**

    Đường đẩy context theo CLI và đường kéo `bank search`.

    [:octicons-link-external-16: Mở sơ đồ](/overview/12-retrieval-context.html){ target=_blank }

-   :material-shield-check-outline:{ .lg } **Guard engine**

    Từ hook event đến reply inject hoặc block.

    [:octicons-link-external-16: Mở sơ đồ](/overview/10-guard-engine.html){ target=_blank }

-   :material-account-group-outline:{ .lg } **Backlog và dispatch**

    Luồng dispatch: subagent và Orca worker.

    [:octicons-link-external-16: Mở sơ đồ](/overview/11-backlog-orchestrate.html){ target=_blank }

-   :material-check-decagram-outline:{ .lg } **Verification**

    Ba lớp Static, Dynamic, Formal và eval.

    [:octicons-link-external-16: Mở sơ đồ](/overview/15-verification.html){ target=_blank }

</div>

## Cấu trúc code

<div class="grid cards" markdown>

-   :material-graph-outline:{ .lg } **Code dependencies**

    Phụ thuộc giữa các layer trong `bin/`.

    [:octicons-link-external-16: Mở sơ đồ](/overview/08-code-dependencies.html){ target=_blank }

-   :material-view-list-outline:{ .lg } **Module catalog**

    Danh mục module trong `bin/`.

    [:octicons-link-external-16: Mở sơ đồ](/overview/09-module-catalog.html){ target=_blank }

</div>
