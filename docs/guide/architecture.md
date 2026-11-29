# Kiến trúc code

!!! abstract "Tóm tắt trong 10 giây"
    Code trong `bin/` được tổ chức theo **layer** là các thư mục con (`cmd`, `feature`, `entity`, `infra`, `source`), với hướng import một chiều đi xuống.
    Mỗi định dạng file của bank có đúng một **entity** sở hữu duy nhất để tránh trôi bản sao, và bộ **structure test** trong `bin/map.test.mjs` tự động bắt code đặt sai chỗ.
    Nguồn chính thức: `docs/map/code-architecture.md`, `docs/proposals/2026-10-31-code-architecture.md` (các quyết định `1C`/`2A`/`3B`/`4B`/`5B`), `docs/policies/coding-standards.md`; bản đồ trực quan nằm ở `docs/overview/08-code-dependencies.html` và `docs/overview/09-module-catalog.html`.

## Các layer trong `bin/`

<div class="grid cards" markdown>

-   :material-door-open:{ .lg } **Entry (`bin/bank.mjs`, `bin/registry.mjs`)**

    ---

    Điểm vào CLI đọc đối số, tra bảng `COMMANDS` và nạp lười descriptor lệnh tương ứng.
    `bin/registry.mjs` giữ tên lệnh, dòng `--help` và hàm `load: () => import(...)` mà không import tĩnh bất kỳ lệnh nào.

-   :material-console-line:{ .lg } **`cmd` (`bin/cmd/`)**

    ---

    Descriptor mỏng của từng lệnh con, chỉ khai báo `needsBank`, `stdin` và `run(args)`.
    Mỗi file trong `bin/cmd/` chỉ được import đúng một module trong `bin/feature/`.

-   :material-cogs:{ .lg } **`feature` (`bin/feature/`)**

    ---

    Chứa use case hoặc luồng nghiệp vụ như `recent.mjs`, `setup-pstack.mjs` hay cụm `curate/`.
    Layer này điều phối các `entity`, `infra` và `source` để thực hiện trọn vẹn một lệnh.

-   :material-database-outline:{ .lg } **`entity` (`bin/entity/`)**

    ---

    Chủ sở hữu duy nhất của một loại file hoặc schema trong bank như `note.mjs`, `log.mjs`, `layers.mjs`.
    Mọi thao tác đường dẫn, regex, parse và write của định dạng đó đều tập trung tại đây.

-   :material-toolbox-outline:{ .lg } **`infra` (`bin/infra/`)**

    ---

    Các tiện ích hạ tầng không gắn với một định dạng bank cụ thể như `roots.mjs`, `fs.mjs`, `git.mjs`, `time.mjs`, `config.mjs`, `frontmatter.mjs`, `shell-parse.mjs`.
    Mọi layer phía trên đều có thể gọi xuống `infra`, kể cả `tools/`.

-   :material-file-document-outline:{ .lg } **`source` (`bin/source/`)**

    ---

    Bộ đọc transcript của từng CLI (`claude.mjs`, `opencode.mjs`, `agy.mjs`) nằm ở mép hệ thống.
    `source` chỉ nằm dưới `feature/` và chỉ được phép import `infra/`.

</div>

## Chiều import cho phép

Import chỉ đi một chiều từ trên xuống dưới và không bao giờ tạo vòng lặp (`structure[imports]`).
Import cùng tầng được phép bên trong `entry`, `entity`, `infra` và `feature` lạnh.
Riêng `cmd` bị khóa chặt hơn: descriptor trong `bin/cmd/` không được import `infra` (`structure[cmd-thin]`) hay `entity` (`structure[imports]`).

```mermaid
flowchart TD
    E["entry<br/>bin/bank.mjs, bin/registry.mjs"]:::entry
    C["cmd<br/>bin/cmd/"]:::cmd
    F["feature<br/>bin/feature/"]:::feature
    EN["entity<br/>bin/entity/"]:::entity
    S["source<br/>bin/source/"]:::source
    I["infra<br/>bin/infra/"]:::infra

    E --> C
    E --> I
    C --> F
    F --> EN
    F --> I
    F --> S
    EN --> EN
    EN --> I
    S --> I
    I --> I

    classDef entry fill:#f1f5f9,stroke:#475569,color:#0f172a
    classDef cmd fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef feature fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef entity fill:#fff3e0,stroke:#ef6c00,color:#e65100
    classDef source fill:#f3e5f5,stroke:#6a1b9a,color:#4a148c
    classDef infra fill:#e0f2f1,stroke:#00695c,color:#004d40
```

## Code mới đặt ở đâu?

Dùng **placement test** (phép thử đặt chỗ) từ `docs/policies/coding-standards.md` trước khi tạo file hoặc thêm hàm mới.
Ngoài ra, áp dụng quy tắc **một lý do để thay đổi**: một hàm mới chỉ gia nhập module hiện có nếu nó dùng chung flow hoặc định dạng dữ liệu với các export của module đó; kích thước file chỉ là tín hiệu để chạy lại placement test chứ không phải quy tắc tách file máy móc.

```mermaid
flowchart TD
    Q1{"Thay đổi theo cái gì<br/>hoặc làm việc gì?"}
    Q1 -->|"Đọc transcript của một CLI"| S["Đặt ở bin/source/"]:::source
    Q1 -->|"Helper fs, git, time,<br/>roots, config, shell-parse"| I["Đặt ở bin/infra/"]:::infra
    Q1 -->|"Parse args, khai báo<br/>needsBank / stdin, gọi 1 feature"| C["Đặt ở bin/cmd/"]:::cmd
    Q1 -->|"Câu trả lời đổi khi<br/>file format / path / regex đổi"| EN["Đặt ở bin/entity/"]:::entity
    Q1 -->|"Câu trả lời đổi khi<br/>flow / use case đổi"| F["Đặt ở bin/feature/"]:::feature

    classDef cmd fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef feature fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef entity fill:#fff3e0,stroke:#ef6c00,color:#e65100
    classDef source fill:#f3e5f5,stroke:#6a1b9a,color:#4a148c
    classDef infra fill:#e0f2f1,stroke:#00695c,color:#004d40
```

## Ví dụ: thêm lệnh `bank stats` từ đầu đến cuối

Giả sử bạn cần thêm lệnh giả định `bank stats` để in ra số lượng note theo từng layer (`rules`, `knowledge`, `skills`).
Các bước dưới đây đối chiếu trực tiếp với lệnh thật `recent` (`bin/cmd/recent.mjs`, `bin/feature/recent.mjs`) đang có trong repo.

=== "1. Registry (`bin/registry.mjs`)"

    Thêm một entry mới vào mảng `COMMANDS` trong `bin/registry.mjs`.
    `bin/registry.mjs` sở hữu tên lệnh, dòng hướng dẫn `help` và hàm `load` động để không kéo code lệnh vào bộ nhớ trước khi cần (tương tự entry `recent`):

    ```js
    {
      name: 'stats',
      help: ['stats [--json]'],
      load: () => import('./cmd/stats.mjs'),
    },
    ```

=== "2. Descriptor (`bin/cmd/stats.mjs`)"

    Tạo descriptor mỏng `bin/cmd/stats.mjs` chỉ import từ `../feature/stats.mjs`, giống hệt cấu trúc của `bin/cmd/recent.mjs`:

    ```js
    import { statsMain } from '../feature/stats.mjs';

    export default {
      needsBank: false,
      stdin: false,
      run(args) {
        return statsMain(args);
      },
    };
    ```

=== "3. Feature (`bin/feature/stats.mjs`)"

    Đặt toàn bộ luồng xử lý của lệnh (kiểm tra đối số, kiểm tra `BANK` tồn tại, gọi `entity` và `infra`, in ra stdout) vào `bin/feature/stats.mjs`, giống `bin/feature/recent.mjs`:

    ```js
    import { existsSync } from 'node:fs';
    import { BANK, NO_BANK } from '../infra/roots.mjs';
    import { LAYERS } from '../entity/layers.mjs';

    export function statsMain(args) {
      if (!existsSync(BANK)) {
        console.error(NO_BANK);
        return 2;
      }
      // Duyệt LAYERS và đếm item qua entity tương ứng
      return 0;
    }
    ```

=== "4. Entity & Infra"

    Khi đếm note hay duyệt layer trong `stats`, đi qua `bin/entity/note.mjs` và bảng `LAYERS` trong `bin/entity/layers.mjs` thay vì tự viết lại đường dẫn `join(BANK, 'knowledge')` hay mảng `['rules', 'knowledge', 'skills']`.
    Nếu phát sinh helper thuần túy hệ thống như đọc file hoặc phân tích chuỗi shell không gắn với format bank (ví dụ `bin/infra/shell-parse.mjs`), hãy đặt nó vào `bin/infra/`.

=== "5. Chạy & kiểm tra cấu trúc"

    Sau khi nối xong 3 tầng, chạy thử lệnh thật và chạy bộ structure test để chắc chắn không vi phạm chiều import, registry hoặc owner:

    ```sh
    node bin/bank.mjs stats
    node --test bin/map.test.mjs
    ```

    Nếu đặt nhầm thư mục hoặc copy regex/mảng layer sang `bin/feature/stats.mjs`, bảng đối chiếu ở mục ngay dưới đây cho biết test nào sẽ chặn lại.

## Đặt sai chỗ thì test nào bắt?

| Lỗi đặt sai chỗ | Structure test trong `bin/map.test.mjs` |
|---|---|
| Tạo file mới ở thư mục gốc `bin/` (ngoài `bank.mjs`, `registry.mjs`, `testkit.mjs`, `*.test.mjs`) | `structure[root]` |
| Descriptor trong `bin/cmd/` import `bin/infra/` | `structure[cmd-thin]` |
| Descriptor trong `bin/cmd/` import `bin/entity/` | `structure[imports]` |
| `entity` import `feature`, import ngược lên trên, hoặc tạo vòng lặp import | `structure[imports]` |
| `bin/registry.mjs` import tĩnh một file trong `bin/cmd/` | `structure[hotpath-registry]` |
| Một hot command kéo theo module lạnh (`feature/` khác) trong import closure | `structure[hotpath]` |
| `adapters/` hoặc `hooks/` import trực tiếp code trong `bin/` | `structure[boundary]` |
| Script trong `tools/` (như các module dưới `tools/audit-dashboard/`: `collect.mjs`, `render.mjs`, `render-charts.mjs`, `render-tabs.mjs`, `verify.mjs`) import `bin/` ngoài `bin/infra/` | `structure[tools]` |
| Tự viết mảng tên layer `['rules', 'knowledge', 'skills']` ngoài `bin/entity/layers.mjs` | `structure[layers]` |
| Copy regex hoặc path literal của một format (run id, project-name, `.cache`, stub marker) ra ngoài entity sở hữu | `structure[owners]` |

??? info "Các structure test khác trong `bin/map.test.mjs`"
    Ngoài 9 quy tắc vị trí và phụ thuộc ở trên, `bin/map.test.mjs` còn kiểm tra `structure[timeouts]` (không hard-code số timeout), `structure[envnames]` (biến env cấu hình chỉ đọc qua `bin/infra/config.mjs`), `structure[adapter-defaults]`, `structure[swallow]`, `structure[git-timeout]`, `structure[parity]` và `structure[guard-parity]`.

## Hot path và ranh giới tiến trình

!!! warning "Hot path chỉ được chạm `entity`, `infra` và `source`"
    Các **hot command** (được `bin/map.test.mjs` suy ra tự động từ `hooks/hooks.json`, `adapters/opencode/bank.js` và `adapters/agy/bank.mjs`: `agent-isolation`, `audit`, `backlog`, `context`, `context-check` với alias `context-guard`, `curate-bg`, `git-guard`, `guard`, `ledger-hook`, `log-stub`, `log-sweep`, `skills-sync`, `sync`) chạy ở mọi prompt hoặc mọi lần gọi tool.
    Import closure tĩnh của chúng chỉ được chạm `entity`, `infra` và `source`, không được kéo `feature` lạnh khác; riêng `context` phải luôn exit `0` vì một import chậm hoặc ném lỗi sẽ làm rơi context của agent.

!!! danger "Ranh giới tiến trình: `adapters/` và `hooks/` không bao giờ import `bin/`"
    `adapters/` và `hooks/` chỉ được phép spawn `bin/bank.mjs` như một tiến trình con (`structure[boundary]`).
    Tuyệt đối không dùng `import` hay `require` từ `adapters/` hoặc `hooks/` trỏ vào `bin/`.

## Thuật ngữ

Layer
:   Tầng kiến trúc tương ứng với một thư mục con dưới `bin/` (`cmd`, `feature`, `entity`, `infra`, `source`), dùng để giới hạn chiều import.

Entity
:   Module trong `bin/entity/` giữ quyền sở hữu duy nhất đối với đường dẫn, regex, schema, parse và write của một loại file trong bank.

Feature
:   Module trong `bin/feature/` thực hiện một use case hoặc luồng nghiệp vụ bằng cách điều phối `entity`, `infra` và `source`.

Invariant
:   Quy ước định dạng hoặc cấu trúc (như `RUN_RE`, `.cache` root, mảng layer) chỉ được định nghĩa tại một nơi duy nhất để tránh trôi bản sao.

Placement test
:   Câu hỏi phân loại từ `docs/policies/coding-standards.md`: đổi theo file format thì vào `entity`, đổi theo flow thì vào `feature`.

Hot path
:   Tập hợp các lệnh được hook và adapter gọi tự động trong phiên làm việc, bị giới hạn chặt về import closure để giữ thời gian khởi động nhanh.

Structure test
:   Các bài test tĩnh trong `bin/map.test.mjs` kiểm tra quy tắc kiến trúc trực tiếp trên cây file và đồ thị import.
