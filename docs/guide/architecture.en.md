# Code Architecture

!!! abstract "10-second summary"
    Code under `bin/` is organized into **layers** as subdirectories (`cmd`, `feature`, `entity`, `infra`, `source`), with one-way downward imports.
    Each bank file format has a single owning **entity** to prevent copy drift, and **structure tests** in `bin/map.test.mjs` automatically catch misplaced code.
    Authoritative sources: `docs/map/code-architecture.md`, `docs/proposals/2026-10-31-code-architecture.md` (decisions `1C`/`2A`/`3B`/`4B`/`5B`), `docs/policies/coding-standards.md`; visual maps live in `docs/overview/08-code-dependencies.html` and `docs/overview/09-module-catalog.html`.

## Layers in `bin/`

<div class="grid cards" markdown>

-   :material-door-open:{ .lg } **Entry (`bin/bank.mjs`, `bin/registry.mjs`)**

    ---

    CLI entry point that parses arguments, looks up the `COMMANDS` table, and lazy-loads the matching command descriptor.
    `bin/registry.mjs` owns command names, `--help` lines, and `load: () => import(...)` without statically importing any command.

-   :material-console-line:{ .lg } **`cmd` (`bin/cmd/`)**

    ---

    Thin descriptor for a subcommand declaring only `needsBank`, `stdin`, and `run(args)`.
    Each file in `bin/cmd/` may import only one module from `bin/feature/`.

-   :material-cogs:{ .lg } **`feature` (`bin/feature/`)**

    ---

    Holds a use case or workflow such as `recent.mjs`, `setup-pstack.mjs`, or the `curate/` group.
    This layer orchestrates `entity`, `infra`, and `source` modules to complete a command.

-   :material-database-outline:{ .lg } **`entity` (`bin/entity/`)**

    ---

    Sole owner of a bank file type or schema such as `note.mjs`, `log.mjs`, or `layers.mjs`.
    All path builders, regexes, parsers, and writers for that format live here.

-   :material-toolbox-outline:{ .lg } **`infra` (`bin/infra/`)**

    ---

    Shared infrastructure independent of bank file formats, including `roots.mjs`, `fs.mjs`, `git.mjs`, `time.mjs`, `config.mjs`, `frontmatter.mjs`, and `shell-parse.mjs`.
    Every layer above may import `infra`, and `tools/` may import from `bin/infra/` only.

-   :material-file-document-outline:{ .lg } **`source` (`bin/source/`)**

    ---

    CLI transcript readers (`claude.mjs`, `opencode.mjs`, `agy.mjs`) sitting at the edge of the system.
    `source` sits below `feature/` and may import `infra/` only.

</div>

## Allowed import direction

Imports flow strictly downward in one direction and must never form a cycle (`structure[imports]`).
Same-layer imports are allowed within `entry`, `entity`, `infra`, and cold `feature`.
`cmd` is further restricted: a descriptor in `bin/cmd/` may not import `infra` (`structure[cmd-thin]`) or `entity` (`structure[imports]`).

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

## Where does new code go?

Apply the **placement test** from `docs/policies/coding-standards.md` before creating a file or adding a function.
In addition, follow the **one reason to change** rule: a new function joins an existing module only if it shares the flow or data format of its exports; file size is a signal to re-run the placement test, not a mechanical split rule.

```mermaid
flowchart TD
    Q1{"What drives the change<br/>or what does it do?"}
    Q1 -->|"Reads a CLI transcript"| S["Place in bin/source/"]:::source
    Q1 -->|"Helper for fs, git, time,<br/>roots, config, shell-parse"| I["Place in bin/infra/"]:::infra
    Q1 -->|"Parses args, declares<br/>needsBank / stdin, calls 1 feature"| C["Place in bin/cmd/"]:::cmd
    Q1 -->|"Answer changes when a<br/>file format / path / regex changes"| EN["Place in bin/entity/"]:::entity
    Q1 -->|"Answer changes when a<br/>flow / use case changes"| F["Place in bin/feature/"]:::feature

    classDef cmd fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef feature fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef entity fill:#fff3e0,stroke:#ef6c00,color:#e65100
    classDef source fill:#f3e5f5,stroke:#6a1b9a,color:#4a148c
    classDef infra fill:#e0f2f1,stroke:#00695c,color:#004d40
```

## Worked example: adding a `bank stats` command end to end

Suppose you want to add a hypothetical `bank stats` command that prints note counts across layers (`rules`, `knowledge`, `skills`).
The steps below mirror the real `recent` command (`bin/cmd/recent.mjs`, `bin/feature/recent.mjs`) already in the repo.

=== "1. Registry (`bin/registry.mjs`)"

    Add an entry to `COMMANDS` in `bin/registry.mjs`.
    `bin/registry.mjs` owns the command name, its `help` lines, and a dynamic `load` function so cold command code is never loaded before it is invoked (matching the `recent` entry):

    ```js
    {
      name: 'stats',
      help: ['stats [--json]'],
      load: () => import('./cmd/stats.mjs'),
    },
    ```

=== "2. Descriptor (`bin/cmd/stats.mjs`)"

    Create a thin descriptor `bin/cmd/stats.mjs` that imports only from `../feature/stats.mjs`, matching `bin/cmd/recent.mjs`:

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

    Put the command's workflow (argument validation, checking that `BANK` exists, calling `entity` and `infra`, printing output) in `bin/feature/stats.mjs`, matching `bin/feature/recent.mjs`:

    ```js
    import { existsSync } from 'node:fs';
    import { BANK, NO_BANK } from '../infra/roots.mjs';
    import { LAYERS } from '../entity/layers.mjs';

    export function statsMain(args) {
      if (!existsSync(BANK)) {
        console.error(NO_BANK);
        return 2;
      }
      // Iterate LAYERS and count items through each entity
      return 0;
    }
    ```

=== "4. Entity & Infra"

    When counting notes or iterating layers in `stats`, go through `bin/entity/note.mjs` and the `LAYERS` table in `bin/entity/layers.mjs` instead of duplicating `join(BANK, 'knowledge')` or `['rules', 'knowledge', 'skills']`.
    If you need a new general-purpose system helper not tied to a bank format (such as `bin/infra/shell-parse.mjs`), place it in `bin/infra/`.

=== "5. Run & verify structure"

    After wiring all three layers, run the command and execute the structure test suite to verify import direction, registry lazy loading, and invariant ownership:

    ```sh
    node bin/bank.mjs stats
    node --test bin/map.test.mjs
    ```

    If a file lands in the wrong directory or duplicates a regex or layer array into `bin/feature/stats.mjs`, the mapping table below shows which test fails.

## Misplacement to failing test mapping

| Misplacement | Structure test in `bin/map.test.mjs` |
|---|---|
| New file placed in `bin/` root (other than `bank.mjs`, `registry.mjs`, `testkit.mjs`, `*.test.mjs`) | `structure[root]` |
| Descriptor in `bin/cmd/` imports `bin/infra/` | `structure[cmd-thin]` |
| Descriptor in `bin/cmd/` imports `bin/entity/` | `structure[imports]` |
| `entity` imports `feature`, imports upward, or introduces a cycle | `structure[imports]` |
| `bin/registry.mjs` statically imports a `bin/cmd/` file | `structure[hotpath-registry]` |
| A hot command pulls a cold module (another `feature/`) into its import closure | `structure[hotpath]` |
| `adapters/` or `hooks/` directly imports from `bin/` | `structure[boundary]` |
| A script in `tools/` (such as `tools/audit-dashboard/` modules: `collect.mjs`, `render.mjs`, `render-charts.mjs`, `render-tabs.mjs`, `verify.mjs`) imports `bin/` outside `bin/infra/` | `structure[tools]` |
| Hand-written layer-name array `['rules', 'knowledge', 'skills']` outside `bin/entity/layers.mjs` | `structure[layers]` |
| Duplicated regex or path literal for a format (run id, project-name, `.cache`, stub marker) outside its owning entity | `structure[owners]` |

??? info "Other structure tests in `bin/map.test.mjs`"
    In addition to the 9 placement and dependency checks above, `bin/map.test.mjs` enforces `structure[timeouts]` (no numeric timeout literals), `structure[envnames]` (config env vars read only via `bin/infra/config.mjs`), `structure[adapter-defaults]`, `structure[swallow]`, `structure[git-timeout]`, `structure[parity]`, and `structure[guard-parity]`.

## Hot path and process boundary

!!! warning "Hot path may touch only `entity`, `infra`, and `source`"
    **Hot commands** (derived automatically by `bin/map.test.mjs` from `hooks/hooks.json`, `adapters/opencode/bank.js`, and `adapters/agy/bank.mjs`: `agent-isolation`, `audit`, `backlog`, `context`, `context-check` aliased as `context-guard`, `curate-bg`, `git-guard`, `guard`, `ledger-hook`, `log-stub`, `log-sweep`, `skills-sync`, `sync`) run on every prompt or tool call.
    Their static import closure may reach only `entity`, `infra`, and `source`, never another cold `feature`; `context` must always exit `0` because a slow or throwing import drops agent context.

!!! danger "Process boundary: `adapters/` and `hooks/` never import `bin/`"
    `adapters/` and `hooks/` must only spawn `bin/bank.mjs` as a subprocess (`structure[boundary]`).
    Never use `import` or `require` from `adapters/` or `hooks/` into `bin/`.

## Glossary

Layer
:   Architectural tier mapped to a subdirectory under `bin/` (`cmd`, `feature`, `entity`, `infra`, `source`) that constrains import direction.

Entity
:   Module in `bin/entity/` acting as the single owner of path builders, regexes, schemas, parsers, and writers for one bank file type.

Feature
:   Module in `bin/feature/` implementing a use case or workflow by orchestrating `entity`, `infra`, and `source`.

Invariant
:   Format or structural convention (such as `RUN_RE`, `.cache` root, or the `LAYERS` table) defined in exactly one place to prevent copy drift.

Placement test
:   Classification rule from `docs/policies/coding-standards.md`: if it changes with a file format, it belongs in `entity`; if it changes with a flow, it belongs in `feature`.

Hot path
:   Commands invoked automatically by hooks and adapters during a session, strictly bounded in import closure to keep startup fast.

Structure test
:   Static checks in `bin/map.test.mjs` verifying architectural rules directly against the file tree and import graph.
