# Chốt ranh giới dispatch: call nào sang Orca, call nào ở lại

Label: `wayfinder:grilling` (HITL)
Claimed: `orca-dispatch-map-1106` 2026-11-06

## Question

Dựa trên hai spike: những call loại nào của orchestrate và curate chuyển sang agent Orca (session độc lập, theo dõi qua card), những call nào ở lại subagent cùng session (vd: plan, review cần context của coordinator), và tiêu chí phân biệt là gì? Quyết định này khóa mọi ticket sau.

Blocked by: [01-spike-orchestrate-implementer-qua-orca](01-spike-orchestrate-implementer-qua-orca.md), [02-spike-curate-stage-qua-orca](02-spike-curate-stage-qua-orca.md)
