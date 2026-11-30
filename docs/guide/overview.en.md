---
hide:
  - toc
---

# Overview: system diagrams

!!! abstract "10-second summary"
    10 interactive HTML diagrams mapping the system top-down: components, session lifecycle, subsystems, and code structure.
    Served via `bank ui` (path `/overview/`); sources live in `docs/overview/`, diagram specs in `docs/overview/specs/`.

## Whole system

<div class="grid cards" markdown>

-   :material-sitemap-outline:{ .lg } **Component map**

    One framework, three pillars: remember (curate), retrieve, and guard.

    [:octicons-link-external-16: Open diagram](/overview/01-component-map.html){ target=_blank }

-   :material-timeline-outline:{ .lg } **Session lifecycle**

    Hook sequence and interactions from session open to close.

    [:octicons-link-external-16: Open diagram](/overview/02-session-lifecycle.html){ target=_blank }

-   :material-swap-horizontal:{ .lg } **Adapter parity**

    Claude Code, opencode, agy: equivalent events and asymmetries.

    [:octicons-link-external-16: Open diagram](/overview/04-adapter-parity.html){ target=_blank }

</div>

## Subsystems

<div class="grid cards" markdown>

-   :material-recycle:{ .lg } **Curate**

    Write path of `/curate`: logs into notes, rules, and skills.

    [:octicons-link-external-16: Open diagram](/overview/06-curate.html){ target=_blank }

-   :material-download-outline:{ .lg } **Retrieval and context**

    Push context paths per CLI and the pull path via `bank search`.

    [:octicons-link-external-16: Open diagram](/overview/12-retrieval-context.html){ target=_blank }

-   :material-shield-check-outline:{ .lg } **Guard engine**

    From hook event to reply inject or block.

    [:octicons-link-external-16: Open diagram](/overview/10-guard-engine.html){ target=_blank }

-   :material-account-group-outline:{ .lg } **Backlog and dispatch**

    Dispatch flow: subagents and Orca workers.

    [:octicons-link-external-16: Open diagram](/overview/11-backlog-orchestrate.html){ target=_blank }

-   :material-check-decagram-outline:{ .lg } **Verification**

    Three tiers — Static, Dynamic, Formal — and evals.

    [:octicons-link-external-16: Open diagram](/overview/15-verification.html){ target=_blank }

</div>

## Code structure

<div class="grid cards" markdown>

-   :material-graph-outline:{ .lg } **Code dependencies**

    Dependencies across layers in `bin/`.

    [:octicons-link-external-16: Open diagram](/overview/08-code-dependencies.html){ target=_blank }

-   :material-view-list-outline:{ .lg } **Module catalog**

    Module catalog in `bin/`.

    [:octicons-link-external-16: Open diagram](/overview/09-module-catalog.html){ target=_blank }

</div>
