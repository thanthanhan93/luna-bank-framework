# pstack: playbook, skill, principle và agent

!!! abstract "Tóm tắt trong 10 giây"
    **pstack** (ghim ở bản `0.9.155` trong `prompts/pstack/version`) là plugin quy trình giúp agent đi từ lúc nhận yêu cầu đến khi mở PR đã kiểm chứng, gồm **22** playbook, **44** skill chủ động, **24** principle bị động và **4** agent chuyên biệt.
    Trong repo này, `prompts/pstack/bank.md` nối quy trình với memory bank và `prompts/pstack/orca.md` định tuyến bước thực thi sang subagent trong phiên hoặc worker Orca theo `prompts/protocol/dispatch.md`.
    Định nghĩa gốc nằm ở `~/.claude/plugins/cache/pstack-claude/pstack/0.9.155/`.

## Bốn thành phần của pstack

<div class="grid cards" markdown>

-   :material-playlist-check:{ .lg } **22 Playbook (`skills/poteto-mode/playbooks/*.md`)**

    ---

    Danh sách bước cụ thể theo từng loại việc (sửa bug, thêm feature, điều tra, dọn worktree).
    Playbook không có lệnh slash riêng; `/poteto-mode` tự khớp yêu cầu và chép các bước vào todo list.

-   :material-flash-outline:{ .lg } **44 Skill chủ động (`skills/*/SKILL.md`)**

    ---

    Kỹ năng độc lập có `user-invocable` mặc định `true`.
    Model tự gọi khi mô tả khớp ngữ cảnh, hoặc bạn gọi thẳng qua `/<tên-skill>`.

-   :material-compass-outline:{ .lg } **24 Principle (`skills/principle-*/SKILL.md`)**

    ---

    Quy tắc một-nguyên-lý với `user-invocable: false`, ẩn khỏi menu slash trên Claude Code.
    `poteto-mode` hoặc playbook tự đọc khi điều kiện khớp và trích dẫn lại trong câu trả lời.

-   :material-robot-outline:{ .lg } **4 Agent chuyên biệt (`agents/*.md`)**

    ---

    Worker chạy qua công cụ `Agent` hoặc subagent trong phiên: `poteto-agent`, `comment-sicko`, `thermo-nuclear-review-subagent` và `thermo-nuclear-code-quality-review-subagent`.

</div>

## Một phiên chạy bắt đầu và đi qua các bước nào?

Khi mở phiên, `hooks/hooks.json` chạy `hooks/session-start.sh` cho các sự kiện `startup|resume|clear|compact`.
Nếu chưa tắt hook, script nạp `hooks/session-start-context.md` (hoặc bản tương ứng theo runtime) vào đầu phiên để kích hoạt cơ chế chọn luồng dưới đây.

```mermaid
flowchart TD
    Start["Mở phiên: SessionStart hook"]:::hook --> Check{"Sửa >=2 file, thiết kế,<br/>bug chưa rõ, hay perf?"}
    Check -->|"Có"| Mode["Kích hoạt poteto-mode"]:::mode
    Check -->|"Việc nhỏ 1 file"| Direct["Làm thẳng và tự kiểm chứng"]:::skill
    Check -->|"Ý định đã rõ"| Skill["Vào thẳng skill:<br/>/tdd, /architect, /arena..."]:::skill
    Mode --> Match["Khớp 1 trong 22 playbook"]:::playbook
    Match --> Steps["Chép bước vào todo + gọi skill/principle"]:::principle
    Steps --> Agent["Ủy thác qua subagent / Orca worker"]:::agent

    classDef hook fill:#f1f5f9,stroke:#475569,color:#0f172a
    classDef mode fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef playbook fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef skill fill:#fff3e0,stroke:#ef6c00,color:#e65100
    classDef principle fill:#f3e5f5,stroke:#6a1b9a,color:#4a148c
    classDef agent fill:#e0f2f1,stroke:#00695c,color:#004d40
```

### Ba đường kích hoạt chính

1. **Tự động qua `poteto-mode`**: theo `hooks/session-start-context.md`, agent bắt buộc gọi `poteto-mode` khi việc chạm hơn một file, đổi signature được chỗ khác gọi, cần quyết định kiến trúc/thiết kế, là bug chưa rõ nguyên nhân hoặc bài toán hiệu năng.
2. **Gọi thẳng skill hoặc playbook**: khi ý định đã rõ, `hooks/session-start-context.md` cho phép vào thẳng `/tdd`, `/architect`, `/how`, `/why`, `/arena`, `/interrogate`, hoặc bạn gõ `/<tên-skill>`. Bên trong `/poteto-mode`, `skills/poteto-help/SKILL.md` ghi nhận các cụm gọi thẳng playbook: `"babysit this pr"`, `"land the stack"`, `"take over this branch"`, `"pause safely"`, `"full autopilot on this queue"`, `"stack them, don't ship"`, `"run the eval playbook"`.
3. **Override tự hành trong phiên**: `skills/poteto-mode/SKILL.md` (`Autonomy`) quy định các cụm `"Don't stop"`, `"going to bed"`, `"run until done"`, `"be fully autonomous"` giữ agent chạy tiếp qua các bước có thể đảo ngược mà không dừng hỏi.

Nếu quên lệnh hoặc cần hỏi cách cấu hình, dùng `/poteto-help` (`skills/poteto-help/SKILL.md`); lệnh này chỉ trả lời cách dùng và gợi ý prompt mẫu, không tự khởi chạy tác vụ tốn token.

!!! tip "Ràng buộc mặc định của mọi playbook sửa code hoặc viết tài liệu"
    `skills/poteto-mode/SKILL.md` áp đặt các **Non-negotiables** (`/deslop` trước commit, `no-comments` trước review, `unslop` và `technical-writing` cho văn bản) và mặc định **Subagents** là `pstack:poteto-agent`.

!!! warning "Tắt `SessionStart` hook khi cần"
    Bạn có thể tắt nạp ngữ cảnh đầu phiên bằng `session hook: off` trong `pstack-models.md` hoặc đặt biến môi trường `PSTACK_SESSION_HOOK=off`.

!!! danger "Thao tác không thể đảo ngược luôn phải dừng hỏi"
    Ngay cả khi bật override tự hành (`"Don't stop"`, `"run until done"`), agent tuyệt đối không tự chạy thao tác không thể đảo ngược như force-push nhánh chung, deploy, xóa dữ liệu hay gửi tin ra ngoài.

### Ví dụ: luồng một task `feature` từ lúc nhận prompt

=== "1. Nạp hook & định tuyến"

    Bạn mở phiên và yêu cầu thêm một cờ CLI mới chạm 3 file.
    `SessionStart` hook đã nạp `hooks/session-start-context.md`, thấy điều kiện sửa hơn 1 file nên agent tự kích hoạt `poteto-mode`.

=== "2. Khớp playbook `feature`"

    `poteto-mode` khớp yêu cầu vào playbook `feature` (`skills/poteto-mode/playbooks/feature.md`) và chép các bước vào todo list.
    Playbook kích hoạt các principle nền (`principle-model-the-domain`, `principle-separate-before-serializing-shared-state`, `principle-sequence-verifiable-units`).

=== "3. Thiết kế & thực thi"

    Agent chạy `architect` để chốt ranh giới hàm trước, rồi delegate phần viết code cho `poteto-agent` (hoặc Orca `implementer` nếu chạy dưới `/lead`).
    Nếu có nhiều hướng thiết kế hợp lệ, bước này có thể gọi thêm `arena` hoặc `interrogate`.

=== "4. Dọn sạch & mở PR"

    Trước khi commit, Non-negotiables chạy `/deslop` để xóa code thừa và `no-comments` (gọi `comment-sicko`) trước bước review.
    Cuối cùng, playbook `opening-a-pr` hoàn tất commit, merge `origin/<default-branch>` (theo `bank.md`) và mở PR.

## Playbook nào chạy khi nào?

Playbook không có lệnh slash; bên trong `/poteto-mode`, mô tả công việc hoặc cụm từ kích hoạt chính thức từ `skills/poteto-help/SKILL.md` sẽ chọn một trong 22 playbook dưới đây.

| Playbook | Khi nào dùng | Bạn gõ hoặc yêu cầu |
|---|---|---|
| `investigation` | Giải thích có trích dẫn hoặc khuyến nghị (chỉ đọc) | Mô tả câu hỏi, ví dụ `"why is X shaped this way"` (`"how does X work"` thường gọi thẳng `/how`) |
| `bug-fix` | Sửa bug chưa rõ nguyên nhân hoặc hồi quy | Mô tả lỗi và cách tái hiện (`"fix this bug: ..."` / `"repro: ..."`) |
| `perf-issue` | Xử lý một điểm nghẽn hiệu năng đơn lẻ | Mô tả điểm nghẽn và thước đo hiện tại |
| `hillclimb` | Tối ưu lặp nhiều vòng một chỉ số đo được | `"hillclimb <metric> toward <target>"` (mỗi lần một thay đổi, một phép đo) |
| `runtime-forensics` | Chẩn đoán tiến trình đang chạy (CPU, heap, CDP trace) | `"profile this live process"` hoặc `"capture a heap/CPU trace"` |
| `trace-forensics` | Chẩn đoán từ file trace hoặc capture có sẵn | `"analyze this cpuprofile / trace / spindump"` |
| `feature` | Xây hành vi mới qua nhiều file hoặc ranh giới | Nêu mục tiêu và tiêu chí hoàn thành kiểm chứng được |
| `refactoring` | Tái cấu trúc code mà không đổi hành vi | `"refactor <module> keeping behavior unchanged"` |
| `prototype` | Chốt ngã rẽ thiết kế bằng code nháp bỏ đi trước | `"prototype 2-3 approaches for <problem>"` |
| `visual-parity` | Đạt tương đương từng pixel UI qua so ảnh | `"match <target UI> with visual parity"` |
| `authoring-a-skill` | Tạo mới hoặc sửa một quy trình `SKILL.md` | `"/poteto-mode write a skill for <workflow>"` (chính thức) |
| `eval` | Chạy thử nghiệm mù đa model cho một skill | `"run the eval playbook"` (chính thức) |
| `babysit` | Đưa PR đang mở tới mức sẵn sàng merge (không tự merge) | `"babysit this pr"` hoặc `"check on pr 123"` (chính thức) |
| `shipping` | Kiểm chứng và land một stack PR đã xanh | `"land the stack"` (chính thức) |
| `autonomous-run` | Chạy một task tới khi đạt điều kiện dừng kiểm tra được | `"run until <predicate> is true"` |
| `autopilot-full` | Xử lý hết hàng đợi các item sẵn sàng qua từng owner | `"full autopilot on this queue"` (chính thức) |
| `autopilot-stack` | Chạy hàng đợi PR xếp chồng nhưng dừng trước khi merge | `"stack them, don't ship"` (chính thức) |
| `session-pickup` | Nối lại công việc từ handoff hoặc nhánh trước đó | `"take over this branch"` (chính thức) |
| `pause-safely` | Dừng sạch ở ranh giới an toàn và ghi handoff | `"pause safely"` (chính thức) |
| `multi-phase-plan` | Lập kế hoạch đa PR kiểm chứng được, không viết code | `"write a multi-phase plan for <goal>"` |
| `worktree-cleanup` | Kiểm tra và dọn worktree, simulator không còn dùng | `"clean up old worktrees"` |
| `opening-a-pr` | Hoàn thiện, deslop và mở PR | Tự chạy ở bước cuối các playbook sửa code/skill |

### Quan hệ giữa playbook, skill, principle và agent

Các quan hệ dưới đây được đọc trực tiếp từ 22 file trong `skills/poteto-mode/playbooks/` và `skills/poteto-mode/SKILL.md`.
Mở từng mục `??? info` bên dưới biểu đồ để xem danh sách skill và principle gắn với từng playbook.

#### Nhóm Code & Thiết kế

```mermaid
flowchart LR
    Feature["feature"]:::playbook --> Architect["architect"]:::skill
    Feature --> Arena["arena"]:::skill
    Feature --> Interrogate["interrogate"]:::skill
    Feature --> OpenPR["opening-a-pr"]:::playbook
    Proto["prototype"]:::playbook --> Architect
    Proto -.-> Feature
    Visual["visual-parity"]:::playbook --> OpenPR

    classDef playbook fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef skill fill:#fff3e0,stroke:#ef6c00,color:#e65100
```

```mermaid
flowchart LR
    BugFix["bug-fix"]:::playbook --> HowWhy["how / why"]:::skill
    BugFix --> TDD["tdd"]:::skill
    BugFix --> Architect2["architect"]:::skill
    BugFix --> Interrogate2["interrogate"]:::skill
    BugFix --> OpenPR2["opening-a-pr"]:::playbook
    Refactor["refactoring"]:::playbook --> Architect2
    Refactor --> FigureOut["figure-it-out"]:::skill
    Refactor --> OpenPR2

    classDef playbook fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef skill fill:#fff3e0,stroke:#ef6c00,color:#e65100
```

??? info "Chi tiết skill & principle của nhóm Code & Thiết kế"
    - **`feature`**: gọi `architect`, `arena` (khi có nhiều hướng hợp lệ), `interrogate` (khi thiết kế gây tranh cãi), các principle `principle-model-the-domain`, `principle-separate-before-serializing-shared-state`, `principle-sequence-verifiable-units`, rồi chạy `opening-a-pr` ở bước cuối.
    - **`bug-fix`**: dùng `how`/`why` truy vết và xem lịch sử hồi quy, chạy `tdd` khi có test cục bộ rẻ, dùng `architect` hoặc `interrogate` sau khi có bằng chứng cơ chế lỗi, giữ `principle-sequence-verifiable-units`, rồi chạy `opening-a-pr`.
    - **`refactoring`**: dùng `architect`, `figure-it-out`, kích hoạt 9 principle tinh gọn (`principle-foundational-thinking`, `principle-laziness-protocol`, `principle-minimize-reader-load`, `principle-migrate-callers-then-delete-legacy-apis`, `principle-subtract-before-you-add`, `principle-redesign-from-first-principles`, `principle-model-the-domain`, `principle-prove-it-works`, `principle-sequence-verifiable-units`), rồi chạy `opening-a-pr`.
    - **`prototype`**: dùng `architect`, `principle-exhaust-the-design-space`, sau đó nối tiếp sang `feature` nếu giữ hướng đã chọn.
    - **`visual-parity`**: áp dụng `principle-separate-before-serializing-shared-state` khi nhiều nhánh hoặc tác vụ chạm UI cùng lúc, rồi chạy `opening-a-pr`.

#### Nhóm Điều tra & Hiệu năng

```mermaid
flowchart LR
    Inv["investigation"]:::playbook --> Why2["why"]:::skill
    Inv --> Unslop["unslop"]:::skill
    Inv -.->|"Cần sửa code"| BugFeat["bug-fix / feature"]:::playbook
    Foren["runtime/trace-forensics"]:::playbook --> GuardCtx["principle-guard-the-context-window"]:::principle
    Foren -.->|"Rõ nguyên nhân"| PerfBug["bug-fix / perf-issue"]:::playbook

    classDef playbook fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef skill fill:#fff3e0,stroke:#ef6c00,color:#e65100
    classDef principle fill:#f3e5f5,stroke:#6a1b9a,color:#4a148c
```

```mermaid
flowchart LR
    Perf["perf-issue"]:::playbook --> Bench["benchmark-checklist"]:::skill
    Perf --> Hill["hillclimb"]:::playbook
    Perf --> OpenPR3["opening-a-pr"]:::playbook
    Hill --> AutoRun["autonomous-run"]:::playbook
    Hill --> Lever["principle-build-the-lever"]:::principle
    Hill --> OpenPR3

    classDef playbook fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef skill fill:#fff3e0,stroke:#ef6c00,color:#e65100
    classDef principle fill:#f3e5f5,stroke:#6a1b9a,color:#4a148c
```

??? info "Chi tiết skill & principle của nhóm Điều tra & Hiệu năng"
    - **`investigation`**: dùng `unslop` cho câu trả lời và `why` khi câu hỏi là về lý do thiết kế; nếu phát hiện cần sửa code thì bàn giao sang `bug-fix` hoặc `feature` (không tự gọi `how`, `architect` hay `babysit`).
    - **`perf-issue`**: dựa vào `architect`, `benchmark-checklist`, `principle-sequence-verifiable-units`, chuyển sang `hillclimb` khi cần tối ưu lặp nhiều vòng, rồi chạy `opening-a-pr`.
    - **`hillclimb`**: phối hợp `autonomous-run`, `benchmark-checklist`, `show-me-your-work`, các principle (`principle-build-the-lever`, `principle-guard-the-context-window`, `principle-laziness-protocol`, `principle-prove-it-works`, `principle-separate-before-serializing-shared-state`, `principle-sequence-verifiable-units`), rồi chạy `opening-a-pr`.
    - **`runtime-forensics`** và **`trace-forensics`**: đều áp dụng `principle-guard-the-context-window` (đẩy log lớn cho subagent đọc) và đều bàn giao sang `bug-fix` hoặc `perf-issue` khi đã rõ nguyên nhân.

#### Nhóm PR & Bàn giao nhánh

```mermaid
flowchart LR
    OpenPR["opening-a-pr"]:::playbook --> Deslop["deslop"]:::skill
    Ship["shipping"]:::playbook -->|"Xử lý BLOCKER"| BabysitPB["babysit playbook"]:::playbook
    Clean["worktree-cleanup"]:::playbook --> Lever2["principle-build-the-lever"]:::principle
    Clean --> GuardCtx2["principle-guard-the-context-window"]:::principle

    classDef playbook fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef skill fill:#fff3e0,stroke:#ef6c00,color:#e65100
    classDef principle fill:#f3e5f5,stroke:#6a1b9a,color:#4a148c
```

!!! warning "Playbook `babysit` thay thế skill `babysit`"
    Playbook `babysit` thay thế trực tiếp skill `babysit` đi kèm plugin (`babysit.md:3`, `poteto-mode/SKILL.md:30`), nên yêu cầu trong `poteto-mode` không định tuyến sang skill đó.

??? info "Chi tiết của `opening-a-pr`, `shipping` và `worktree-cleanup`"
    - **`opening-a-pr`**: chạy `deslop` trước khi commit; không tự gọi `why` hay `babysit`.
    - **`shipping`**: ở bước 5 (`shipping.md:15`), chuyển các lý do `BLOCKER` từ watcher sang `playbooks/babysit.md` để xử lý.
    - **`worktree-cleanup`**: dùng `principle-build-the-lever`, `principle-encode-lessons-in-structure`, `principle-guard-the-context-window`, `principle-prove-it-works` để kiểm tra transcript trước khi xóa worktree.

#### Nhóm Chạy dài, Đa pha, Meta & Eval

```mermaid
flowchart LR
    AutoStack["autopilot-stack"]:::playbook --> AutoFull["autopilot-full"]:::playbook
    AutoStack --> OpenPR2["opening-a-pr"]:::playbook
    AutoFull --> OpenPR2
    AutoFull --> Babysit["babysit"]:::playbook
    AutoFull --> Shipping["shipping"]:::playbook
    AutoFull --> Swarm["swarm"]:::skill
    AutoFull --> NoComm["no-comments"]:::skill
    NoComm --> Sicko["comment-sicko"]:::agent

    classDef playbook fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef skill fill:#fff3e0,stroke:#ef6c00,color:#e65100
    classDef agent fill:#e0f2f1,stroke:#00695c,color:#004d40
```

```mermaid
flowchart LR
    Pickup["session-pickup"]:::playbook --> GuardCtx3["principle-guard-the-context-window"]:::principle
    Eval["eval"]:::playbook --> Arena2["arena"]:::skill
    Auth["authoring-a-skill"]:::playbook --> Encode["principle-encode-lessons-in-structure"]:::principle
    Auth --> OpenPR4["opening-a-pr"]:::playbook
    Thermos["thermos"]:::skill --> TNR["thermo-nuclear-review-subagent"]:::agent
    Thermos --> TNCQ["thermo-nuclear-code-quality-review-subagent"]:::agent

    classDef playbook fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef skill fill:#fff3e0,stroke:#ef6c00,color:#e65100
    classDef principle fill:#f3e5f5,stroke:#6a1b9a,color:#4a148c
    classDef agent fill:#e0f2f1,stroke:#00695c,color:#004d40
```

??? info "Chi tiết nhóm Chạy dài, Đa pha, Meta & Eval"
    - **`autonomous-run`**: dùng `show-me-your-work` và `principle-sequence-verifiable-units`.
    - **`autopilot-full`**: kết hợp `opening-a-pr`, `babysit`, `shipping`, `deslop`, `no-comments` (kéo `comment-sicko`), `ketchup`, `show-me-your-work`, `swarm`.
    - **`autopilot-stack`**: điều phối hàng đợi PR xếp chồng qua `autopilot-full` và `opening-a-pr`.
    - **`multi-phase-plan`**: chia pha kiểm chứng được qua `principle-sequence-verifiable-units` và `prototype`.
    - **`pause-safely`**: ghi checkpoint bàn giao qua `resume-storage.md` / `resume.mjs` (không gọi `show-me-your-work`); trong repo này, `prompts/pstack/bank.md` thay `resume.mjs` bằng mục `Handoff:` của session log.
    - **`session-pickup`**: đọc lại bối cảnh với `principle-guard-the-context-window` và `principle-prove-it-works`.
    - **`authoring-a-skill`**: bám `principle-encode-lessons-in-structure` và kết thúc bằng `opening-a-pr`.
    - **`eval`**: chạy thử nghiệm mù qua `arena` (chấm chéo đa model với nhãn ẩn danh).
    - **`thermos`**: skill review độc lập gọi song song hai agent `thermo-nuclear-review-subagent` và `thermo-nuclear-code-quality-review-subagent`.

## Có những skill và principle nào?

Với các việc chuyên biệt không cần cả playbook, bạn gọi thẳng skill chủ động: `/architect` (phác thảo type/ranh giới), `/tdd` (viết test trước), `/arena` (đấu song song nhiều phương án), `/interrogate` (phản biện đa model), `/thermos` hoặc `/no-comments` (kiểm tra trước merge), `/technical-writing` + `/unslop` (viết docs/PR), và `/reflect` hoặc `/recall` (rút bài học, dựng lại ngữ cảnh).

24 **Principle** (`skills/principle-*/SKILL.md`) có `user-invocable: false`; bạn không cần gõ slash mà nhắc tên nguyên lý hoặc để `poteto-mode` tự đọc khi gặp điều kiện khớp.

??? info "Review & Kiểm chứng (12 skill)"
    - **`blast-radius`** (`skills/blast-radius/SKILL.md`): tìm điểm dễ vỡ ngoài diff và chạy code thật chứng minh thay đổi an toàn.
    - **`create-formal-verification-skill`** (`skills/create-formal-verification-skill/SKILL.md`): sinh skill kiểm chứng hình thức (TLA+, model check) cho race condition hoặc invariant khó test.
    - **`create-verification-skill`** (`skills/create-verification-skill/SKILL.md`): tạo skill/driver tự động điều khiển app như người dùng thật.
    - **`deslop`** (`skills/deslop/SKILL.md`): chạy trước commit để xóa code thừa, comment sáo rỗng và slop do AI sinh ra.
    - **`interrogate`** (`skills/interrogate/SKILL.md`): nhiều model phản biện thiết kế hoặc diff và chứng minh lỗi bằng chạy thật.
    - **`maintain-formal-verification-skill`** (`skills/maintain-formal-verification-skill/SKILL.md`): đồng bộ lại model kiểm chứng hình thức khi code đổi, phân biệt lỗi code với lệch model.
    - **`maintain-verification-skill`** (`skills/maintain-verification-skill/SKILL.md`): rà và cập nhật định kỳ verification skill khớp với app hiện tại.
    - **`no-comments`** (`skills/no-comments/SKILL.md`): chạy trước review để gọi agent `comment-sicko` dọn comment thừa và code vá tạm.
    - **`tdd`** (`skills/tdd/SKILL.md`): viết test trước (red-green-refactor) hoặc cho bug có test cục bộ rẻ.
    - **`thermo-nuclear-code-quality-review`** (`skills/thermo-nuclear-code-quality-review/SKILL.md`): kiểm tra gắt độ phình file, cấu trúc và độ phức tạp bảo trì.
    - **`thermo-nuclear-review`** (`skills/thermo-nuclear-review/SKILL.md`): kiểm tra sâu bug, breaking change, bảo mật và rò feature-flag trên diff nhánh.
    - **`thermos`** (`skills/thermos/SKILL.md`): chạy song song cả hai audit thermo-nuclear (bug/security và code quality) rồi tổng hợp.

??? info "Thiết kế & Kiến trúc (9 skill)"
    - **`architect`** (`skills/architect/SKILL.md`): thiết kế type, signature và ranh giới module trước khi viết logic qua ranh giới hàm.
    - **`arena`** (`skills/arena/SKILL.md`): cho N worker làm song song cùng một đề bài rồi ghép phần tốt nhất qua chấm chéo.
    - **`benchmark-checklist`** (`skills/benchmark-checklist/SKILL.md`): kiểm tra limiter, độ lặp, nhiễu trước khi tin hoặc báo cáo số đo hiệu năng.
    - **`how`** (`skills/how/SKILL.md`): giải thích code đang chạy thế nào hoặc code mới nên đặt ở tầng nào.
    - **`statechart`** (`skills/statechart/SKILL.md`): kiểm tra mô hình trạng thái TLA+ và vẽ Mermaid statechart chỉ ra đường dẫn tới lỗi.
    - **`swarm`** (`skills/swarm/SKILL.md`): chia việc thành nhiều lát song song hoặc chạy đua nhiều worker và gom một báo cáo.
    - **`teach`** (`skills/teach/SKILL.md`): giải thích trọn vẹn một hệ thống con bằng cách kết hợp `how` và `why`.
    - **`typescript-best-practices`** (`skills/typescript-best-practices/SKILL.md`): dùng khi đọc hoặc sửa file `.ts` / `.tsx`.
    - **`why`** (`skills/why/SKILL.md`): truy nguồn gốc thiết kế, lý do chọn ngưỡng hoặc lịch sử hồi quy.

??? info "Chạy dài & Ngữ cảnh (6 skill)"
    - **`figure-it-out`** (`skills/figure-it-out/SKILL.md`): dùng cho migration lớn hoặc việc nhiều phần không khớp playbook hẹp nào.
    - **`ketchup`** (`skills/ketchup/SKILL.md`): tóm tắt nhanh những gì đã đổi trong phiên hiện tại và các mục đang chờ bạn chốt.
    - **`ketchup-video`** (`skills/ketchup-video/SKILL.md`): bản tóm tắt kiểu `ketchup` kèm video slide ngắn có phụ đề.
    - **`poteto-mode`** (`skills/poteto-mode/SKILL.md`): kích hoạt chế độ điều phối chính của pstack (khớp playbook, quản lý subagent, nguyên lý).
    - **`recall`** (`skills/recall/SKILL.md`): dựng lại bối cảnh từ các phiên chat và ghi chép gần đây về một chủ đề.
    - **`show-me-your-work`** (`skills/show-me-your-work/SKILL.md`): ghi nhật ký quyết định dạng TSV khi chạy dài hoặc tự động qua đêm.

??? info "Viết lách & Làm rõ (6 skill)"
    - **`bro`** (`skills/bro/SKILL.md`): diễn giải lại câu trả lời vừa rồi bằng ngôn ngữ đời thường, bỏ biệt ngữ.
    - **`in-your-own-words`** (`skills/in-your-own-words/SKILL.md`): agent nhắc lại mục tiêu và bài toán theo cách nó hiểu trước khi bắt đầu.
    - **`reframe`** (`skills/reframe/SKILL.md`): tìm thuật ngữ chuyên môn từ các lĩnh vực liên quan để viết lại mô tả bài toán.
    - **`sharpen`** (`skills/sharpen/SKILL.md`): đào sâu chất lượng prompt trước khi gửi thực thi (không tự làm task).
    - **`technical-writing`** (`skills/technical-writing/SKILL.md`): viết hoặc review tài liệu kỹ thuật, RFC, README, mô tả PR hay commit message.
    - **`unslop`** (`skills/unslop/SKILL.md`): cắt bỏ giọng văn máy móc và các mẫu câu AI thừa khỏi mọi đoạn văn.

??? info "Git & PR (6 skill)"
    - **`babysit`** (`skills/babysit/SKILL.md`): theo dõi CI sau khi mở PR, xử lý comment đơn giản và đưa PR tới lúc merge được.
    - **`fix-ci`** (`skills/fix-ci/SKILL.md`): đọc log và sửa tập trung khi PR có check CI đỏ.
    - **`fix-merge-conflicts`** (`skills/fix-merge-conflicts/SKILL.md`): xử lý merge conflict không tương tác rồi chạy lại build và test.
    - **`get-pr-comments`** (`skills/get-pr-comments/SKILL.md`): gom và tóm tắt toàn bộ review comment trên PR hiện tại.
    - **`make-pr-easy-to-review`** (`skills/make-pr-easy-to-review/SKILL.md`): dọn lịch sử commit ồn, viết lại mô tả PR và chú thích hướng dẫn reviewer.
    - **`what-did-i-get-done`** (`skills/what-did-i-get-done/SKILL.md`): tổng hợp các commit đã làm trong một khoảng thời gian.

??? info "Học hỏi & Cấu hình (5 skill)"
    - **`automate-me`** (`skills/automate-me/SKILL.md`): đóng gói thói quen làm việc cá nhân thành một skill `-mode` riêng.
    - **`correct`** (`skills/correct/SKILL.md`): khóa lỗi agent lặp lại bằng kiến trúc, type, lint hoặc test.
    - **`poteto-help`** (`skills/poteto-help/SKILL.md`): hướng dẫn cài đặt, chọn skill/playbook hoặc sửa phiên pstack bị lệch.
    - **`reflect`** (`skills/reflect/SKILL.md`): rút bài học cuối phiên từ transcript thành chỉnh sửa cụ thể cho skill hiện có.
    - **`setup-pstack`** (`skills/setup-pstack/SKILL.md`): cấu hình model mặc định theo vai trò, effort hoặc bật/tắt `SessionStart` hook.

??? info "24 Principle bị động (`skills/principle-*/SKILL.md`)"
    - **`principle-attack-the-premise`**: khi từ 2 bản vá trở lên cùng tiền đề đều trượt một cổng kiểm tra; viết tiền đề ra và test thẳng nó.
    - **`principle-boundary-discipline`**: dồn kiểm tra/validation ở biên hệ thống, giữ logic lõi thuần khiết.
    - **`principle-build-the-lever`**: cho việc không tầm thường; làm công cụ/script tự động hóa thay vì sửa tay.
    - **`principle-encode-lessons-in-structure`**: khi phải nhắc lại cùng một luật lần thứ hai; biến nó thành lint, check hoặc script.
    - **`principle-exhaust-the-design-space`**: khi thiết kế UI hoặc kiến trúc chưa có tiền lệ; dựng 2-3 prototype so sánh trước khi chốt.
    - **`principle-experience-first`**: khi cân nhắc giữa trải nghiệm người dùng và sự tiện lợi cài đặt; ưu tiên sản phẩm tinh gọn.
    - **`principle-explain-the-number`**: trước khi tin hoặc báo cáo số đo; tìm nút thắt cổ chai và loại trừ đo nhầm.
    - **`principle-fix-root-causes`**: khi debug; lần ngược về chỗ sai đầu tiên thay vì thêm guard che triệu chứng.
    - **`principle-foundational-thinking`**: trước khi viết logic; chốt cấu trúc dữ liệu và thứ tự nền móng trước.
    - **`principle-guard-the-context-window`**: khi context sắp đầy (output lớn, file dài); đẩy việc đọc thô sang subagent.
    - **`principle-laziness-protocol`**: khi refactor hoặc tính thêm tầng trừu tượng; ưu tiên xóa bớt và thay đổi nhỏ nhất.
    - **`principle-make-operations-idempotent`**: khi viết lệnh hoặc vòng lặp có thể crash/retry; bảo đảm chạy lại vẫn hội tụ về cùng trạng thái cuối.
    - **`principle-migrate-callers-then-delete-legacy-apis`**: khi đổi API nội bộ; chuyển hết caller và xóa API cũ trong cùng đợt.
    - **`principle-minimize-reader-load`**: khi code khó lần theo; bỏ wrapper một caller và thu hẹp phạm vi biến đổi.
    - **`principle-model-the-domain`**: khi code rẽ nhánh nhiều hoặc lặp giả định cấu trúc; mô hình hóa bằng state machine, bảng hoặc type.
    - **`principle-never-block-on-the-human`**: khi định hỏi xác nhận cho việc đảo ngược được; làm trước rồi báo kết quả.
    - **`principle-outcome-oriented-execution`**: trong rewrite có ranh giới pha rõ; đi thẳng tới kiến trúc đích thay vì giữ lớp tương thích tạm.
    - **`principle-prove-it-works`**: trước khi báo xong; kiểm chứng trên artifact thật chứ không chỉ dựa vào "compile xanh".
    - **`principle-redesign-from-first-principles`**: khi ghép yêu cầu mới vào thiết kế cũ; thiết kế lại như thể yêu cầu đó có từ ngày đầu.
    - **`principle-separate-before-serializing-shared-state`**: khi nhiều worker có thể ghi chung file/branch/key; tách sở hữu trước khi khóa tuần tự.
    - **`principle-sequence-verifiable-units`**: cho việc nhiều bước hoặc stack PR; chia thành từng đơn vị kiểm chứng được nối tiếp nhau.
    - **`principle-subtract-before-you-add`**: trước khi thêm mới hoặc refactor; dọn code chết và validator thừa trước.
    - **`principle-test-behavior-not-implementation`**: khi viết hoặc giữ test; assert hành vi quan sát được thay vì chi tiết nội bộ.
    - **`principle-type-system-discipline`**: khi thiết kế type/signature; làm trạng thái bất hợp lệ không thể biểu diễn được.

## Repo này nối pstack với Bank, Orca và `/lead` thế nào?

Repo này ghi đè hành vi mặc định của pstack bằng hai file mở rộng trong `prompts/pstack/` để khớp memory bank và điều phối qua Orca.
Xem [Orchestration](orchestration.md) để biết cơ chế Orca, bảng preset, cờ CLI, đổi account và vòng đời worker.

### Hai lớp mở rộng: `bank.md` và `orca.md`

- **`prompts/pstack/bank.md`** mở rộng **8** playbook (`feature`, `bug-fix`, `refactoring`, `opening-a-pr`, `shipping`, `pause-safely`, `session-pickup`, `autopilot-full`) để đặt worktree ở `.worktrees/<branch>`, ghi backlog/session log và giữ quy tắc PR của repo.
- **`prompts/pstack/orca.md`** mở rộng **6** playbook (`feature`, `bug-fix`, `refactoring`, `perf-issue`, `investigation`, `autopilot-full`) để định tuyến role sang Orca worker khi khác CLI, tự đổi account `agy` khi chạm quota và quy định `autopilot-full` mở `/lead` qua Orca.

??? info "Các thay thế cụ thể trong `bank.md` và `orca.md`"
    **`prompts/pstack/bank.md`**:

    - Chuyển worktree sang `.worktrees/<branch>` off `origin/<default-branch>` thay vì `isolation: "worktree"`.
    - Bỏ rebase nhánh đã push; thay bằng commit thoải mái rồi merge `origin/<default-branch>` trước khi mở PR.
    - Bắt buộc cập nhật trạng thái backlog (`prompts/protocol/kanban.md`), ghi session log (`prompts/protocol/log.md`), thêm bảng `## Asked vs delivered` vào PR body, và hỏi duyệt từng PR trước khi merge (xóa worktree sau khi merge).
    - Lưu handoff trong session log (`Handoff:`) thay vì cơ chế resume checkpoint riêng của pstack; trên hàng đợi autopilot, mọi lựa chọn đảo ngược được tự chốt kèm comment `DEFAULT:`.

    **`prompts/pstack/orca.md`**:

    - Giữ bước subagent trong phiên khi CLI đích trùng CLI của phiên, và chỉ đổi sang `orca orchestration worker-start` khi `prompts/protocol/dispatch.md` (`Target CLI` và `Route`) định tuyến vai trò sang CLI khác.
    - Định tuyến bước truy vết code của `investigation` bằng vai trò `researcher` (`prompts/agents/researcher.md`, model `judgment and prose`).
    - Áp dụng cờ model/effort theo từng CLI, tự đổi account khi `agy` chạm quota, và kiểm tra qua `worker.startOptions.launch.effective` theo `prompts/pstack/orca.md` và `prompts/pstack/models.md` (chi tiết tại [Orchestration](orchestration.md)).
    - Với `autopilot-full`, mỗi item ready được giao cho một Orca `/lead` riêng trong `.worktrees/<id>` thay vì subagent nền (vì `no-nested-subagent`).

### Định tuyến có điều kiện và preset (`prompts/protocol/dispatch.md`)

`Target CLI` chọn CLI đích qua ba bước, sau đó `Route` quyết định chạy subagent trong phiên hay mở Orca worker.
Xem [Orchestration](orchestration.md) cho bảng preset (`cheap` mặc định, `cross-family`, `claude-only`) và `prompts/pstack/models.md` cho tên model cụ thể.

```mermaid
flowchart TD
    Role["Bước playbook cần gọi role"]:::playbook --> U{"User có chỉ định<br/>CLI hoặc model?"}
    U -->|"Có"| PickU["Dùng CLI / model user nêu"]:::mode
    U -->|"Không"| M{"Phiên đa CLI<br/>(/dispatcher, /lead, nhiều CLI)?"}
    M -->|"Có & role có cột Presets"| Pre["Lấy cột trong preset<br/>(agy ghi bank -> opencode)"]:::mode
    M -->|"Không / thiếu cột"| Cur["Dùng CLI của phiên hiện tại"]:::mode
    PickU --> R{"CLI đích ==<br/>CLI phiên?"}
    Pre --> R
    Cur --> R
    R -->|"Trùng"| Sub["Subagent trong phiên"]:::skill
    R -->|"Khác"| Orca["Orca worker<br/>(orca orchestration worker-start)"]:::agent

    classDef mode fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef playbook fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef skill fill:#fff3e0,stroke:#ef6c00,color:#e65100
    classDef agent fill:#e0f2f1,stroke:#00695c,color:#004d40
```

### Ví dụ: `/lead` chạy một backlog item qua pstack + Orca

=== "1. Khởi tạo worktree & claim"

    `/lead <item-id>` (`prompts/commands/lead/SKILL.md`) tạo worktree `.worktrees/<id>` trên nhánh `<id>` từ `origin/<default-branch>`, chạy `bank backlog claim` và gọi `poteto-mode`.
    Nếu item quá nhỏ không đáng gọi worker, `/lead` báo lại ngay thay vì tự sửa code.

=== "2. Giao `implementer` qua Orca"

    Ở preset `cheap`, bước viết code của `feature` hay `bug-fix` định tuyến `implementer` sang `agy` (`prompts/pstack/models.md`).
    `/lead` tạo run, gọi `orca orchestration worker-start` kèm `worker.md` và `prompts/agents/implementer.md`; nếu `worker-start` lỗi thì báo blocker và dừng, không tự code thay.

=== "3. Review & escalation"

    Diff của `implementer` được gửi sang worker Orca `reviewer` (`prompts/agents/reviewer.md`) cùng khoảng commit SHA `<base-sha>..<head-sha>`.
    Nếu fail review 2 lần, `/lead` chạy lại `implementer` trên `agy` theo hàng `escalation` của `prompts/pstack/models.md`.

=== "4. Kiểm tra tại chỗ & mở PR"

    Các bước `no-comments` và `/thermos` luôn chạy tại chỗ trong phiên Claude (`prompts/pstack/orca.md`).
    `/lead` merge `origin/<default-branch>` (không rebase), mở PR kèm `## Asked vs delivered`, ghi session log và gửi `worker_done` (không tự merge); nếu thiếu đường dẫn session log trong `worker_done`, `/dispatcher` trả về qua `orca orchestration send` để ghi bổ sung.

### `poteto-mode` vs `/lead`: ai chạy việc gì?

Theo `prompts/commands/lead/SKILL.md`, `/lead` tự giữ: lập kế hoạch và chia unit cho item, viết brief và đọc diff/báo cáo, thao tác git worktree/merge (merge `origin/<default-branch>`, merge worktree con và `git worktree remove`), chỉ sửa backlog item, session log (hoặc PR docs quyết định đã chốt), và báo cáo PR sẵn sàng merge.

| Bước playbook | `poteto-mode` chạy một mình | Dưới `/lead` (preset `cheap`) |
|---|---|---|
| Viết code (`feature`, `refactoring` vs `bug-fix`, `perf-issue`) | Subagent trong phiên theo dòng tương ứng của CLI hiện tại | Worker Orca `implementer` trên `agy` (model theo hàng `feature, refactoring`, `bug-fix`, hoặc `perf-issue` của `prompts/pstack/models.md`); trùng CLI giữ trong phiên |
| Review | Subagent độc lập trong phiên | Worker Orca `reviewer` trên `agy` (model theo hàng `reviewer` của `prompts/pstack/models.md`) đọc `prompts/agents/reviewer.md` và khoảng SHA |
| Fail review 2 lần → escalation | Quy tắc riêng của repo; `poteto-mode` độc lập chỉ dùng `strongest judgment` khi bạn chỉ định cho task hoặc 2 lượt `xhigh` cùng brief trên model gốc đã trượt kiểm tra | Chạy lại worker Orca `implementer` trên `agy` theo hàng `escalation` của `prompts/pstack/models.md` |
| `no-comments`, `/thermos` | Subagent trong phiên | Luôn chạy tại chỗ trong phiên Claude (`prompts/pstack/orca.md`) |
| `investigation` (truy vết code) | Subagent trong phiên trên CLI hiện tại | `researcher` (`prompts/agents/researcher.md`, `judgment and prose` → worker Orca `agy` ở preset `cheap`) |
| `arena` | Subagent của skill `arena` trong phiên | Chạy trên CLI của phiên (`claude`) qua subagent `arena` (không có cột trong `Presets` của `dispatch.md`) |
| Follow-up cơ học (merge nhánh mặc định, chạy lại check) | Xử lý trong phiên hoặc qua subagent | Worker Orca `agy` mới (hàng `feature, refactoring`); không dùng `orca orchestration send` trên dispatch Claude |
| `opening-a-pr` / `shipping` | Commit, rebase (hoặc merge theo `bank.md`), mở PR, land khi được duyệt | Lead merge `origin/<default-branch>` (không rebase), mở PR, ghi log, gửi `worker_done`; không tự merge |

`autopilot-full` mở một Orca `/lead` cho mỗi item `ready`, ở bất kỳ phiên nào.

### Vai trò của repo vs agent của pstack (`prompts/agents/`)

| Vai trò repo (`prompts/agents/`) | Loại | Agent / bước pstack tương ứng |
|---|---|---|
| `implementer` | Vai trò lõi | Bước delegate viết code trong `feature`, `bug-fix`, `refactoring`, `perf-issue` và lần chạy `escalation` |
| `reviewer` | Vai trò lõi | Review độc lập diff/artifact trước `worker_done` hoặc PR (`APPROVE` / `CHANGES` / `REJECT`) |
| `researcher` | Vai trò lõi | Bước truy vết code của `investigation` ("Trace the code the question is about.") |
| `thinker` | Vai trò lõi | Vai trò đã đăng ký và có cột trong `Presets`; hiện chưa có bước pstack nào định tuyến tới |
| `dumbee` | Vai trò lõi | Trả lời một tra cứu đơn giản (file, grep, liệt kê hoặc output ngắn được chỉ định) trực tiếp từ nguồn |
| `poteto-agent` | Spec mỏng | Trỏ sang `pstack:poteto-agent` (`agents/poteto-agent.md`) cho delegate viết code/hỗ trợ trong `/poteto-mode` |
| `comment-sicko` | Spec mỏng | Trỏ sang `pstack:comment-sicko` (`agents/comment-sicko.md`) cho `no-comments` |
| `thermo-nuclear-reviewer` | Spec mỏng | Trỏ sang `pstack:thermo-nuclear-review-subagent` và `pstack:thermo-nuclear-code-quality-review-subagent` cho `/thermos` |

### Khi nào dùng `/dispatcher` vs `autopilot-full` vs `/lead`

Xem [Orchestration](orchestration.md) để biết định nghĩa đầy đủ của Brainstormer (`prompts/commands/brainstormer/SKILL.md`), Dispatcher (`prompts/commands/dispatcher/SKILL.md`) và Lead (`prompts/commands/lead/SKILL.md`).

<div class="grid cards" markdown>

-   :material-hubspot:{ .lg } **`/dispatcher`**

    ---

    Phiên điều phối dài hạn cho dự án: nhận item từ bạn hoặc `/brainstormer`, mở một Orca `/lead` cho mỗi item, chuyển lane kanban (`--by dispatcher`) và gom các PR sẵn sàng merge chờ bạn duyệt.
    Dùng khi chạy hàng đợi dự án hoặc nhận bàn giao từ `/brainstormer`.

-   :material-fast-forward:{ .lg } **`"full autopilot on this queue"` (`autopilot-full`)**

    ---

    Playbook của `/poteto-mode` tự lấy các item `ready` từ `bank backlog list`, mở một Orca `/lead` cho từng item tại `.worktrees/<id>` và tự chốt lựa chọn đảo ngược bằng comment `DEFAULT:`.
    Dùng khi muốn xả hàng đợi tự động mà không cần mở phiên `/dispatcher` riêng.

-   :material-account-tie:{ .lg } **`/lead <id>` trực tiếp**

    ---

    Chạy một backlog item từ đầu đến cuối trong `.worktrees/<id>` và báo cáo thẳng cho bạn không qua dispatcher.
    Dùng cho một item khó cần bạn theo dõi trực tiếp.

</div>

!!! tip "Truyền override tự hành vào `/lead`"
    Vì `/lead` (`prompts/commands/lead/SKILL.md`) gọi `poteto-mode` và kế thừa các session override của `skills/poteto-mode/SKILL.md`, bạn có thể viết trực tiếp:
    `/lead <item-id> — run until done, be fully autonomous`

## Thuật ngữ

Playbook
:   Checklist các bước cho một loại công việc trong `skills/poteto-mode/playbooks/*.md`; không có lệnh slash riêng và được `/poteto-mode` tự khớp.

Active skill
:   Kỹ năng độc lập trong `skills/*/SKILL.md` (`user-invocable` mặc định `true`) mà model tự gọi hoặc bạn kích hoạt bằng `/<tên-skill>`.

Principle
:   Quy tắc một-nguyên-lý (`skills/principle-*/SKILL.md`, `user-invocable: false`) được `poteto-mode` hoặc playbook tự đọc khi điều kiện áp dụng khớp.

Non-negotiables
:   Các bước bắt buộc trong `skills/poteto-mode/SKILL.md` áp dụng cho mọi playbook sửa code hoặc viết tài liệu (`/deslop`, `no-comments`, `unslop`, `technical-writing`).

Autonomy override
:   Cụm từ khóa phiên (`"Don't stop"`, `"going to bed"`, `"run until done"`, `"be fully autonomous"`) cho phép agent chạy liên tục qua mọi bước đảo ngược được.

Target CLI & Route
:   Hai quy tắc trong `prompts/protocol/dispatch.md` quyết định role chạy trên CLI nào và bằng subagent trong phiên hay Orca worker.

Escalation
:   Mức model dự phòng (`prompts/pstack/models.md`) dùng khi `implementer` dưới `/lead` trượt review 2 lần.
