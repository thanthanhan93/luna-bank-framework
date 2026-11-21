# Beads (`bd` 1.3.4) Feasibility Probe Report

Probe environment: `bd version 1.3.4 (Homebrew)`, `dolt version 2.7.6`, tested strictly under `/tmp/beads-probe` on 2026-11-21.

## Verdict Summary for Orca Multi-CLI Dispatcher

Beads (`bd` 1.3.4) **can** serve as a local task board for a dispatcher session, with two important caveats:
1. **Multi-project sharing is convention-based** (shared `BEADS_DIR`/`.beads/redirect` or `--shared-server --global`/`--database`, plus labels/metadata/quoted-wildcard `bd query` for per-project filtering, since `bd list` has no `--repo` or `--prefix` filter).
2. **Dolt is mandatory** (embedded binary store by default; SQLite and JSONL-only backends are removed). To avoid polluting project git repos with 19 auto-committed agent/hook files, use `--stealth` or a dedicated hub `.beads` via `BEADS_DIR` / `.beads/redirect` (or `--shared-server` if multiple CLIs write concurrently).

---

## Summary Table

| Question | Answer | Evidence | Exact Commands Run |
|---|---|---|---|
| **1. Custom statuses (`blocked`, `review`)** | **yes** | `blocked` is built-in (`[wip]`). `review` fails initially (exit 1) until configured via `bd config set status.custom "review:wip"`. Issue `probe-op9` moved through `open` → `in_progress` → `blocked` → `review` → `closed`; `bd list --status review` returns it and `bd ready` excludes `[wip]`. Note: `status.custom` lives in Dolt's `config` table (not `config.yaml` or `issues.jsonl`), so `bd import` into a fresh repo rejects `review` until `status.custom` is configured there too. | `bd statuses`<br>`bd create "Test status transitions" --silent`<br>`bd update probe-op9 --status in_progress`<br>`bd update probe-op9 --status blocked`<br>`bd update probe-op9 --status review` *(failed, exit 1)*<br>`bd config set status.custom "review:wip"`<br>`bd update probe-op9 --status review`<br>`bd list --status review --json`<br>`bd ready --json`<br>`bd close probe-op9 --reason "done"` |
| **2. One DB for many projects, filterable per project** | **partial** | Multiple git repos (`projA`, `projB`) can share one DB via: (a) `BEADS_DIR=<hub>/.beads` or `.beads/redirect`, (b) `bd init --shared-server --database shared_db` or `bd --global` (`beads_global` DB on shared Dolt server; fails with exit 1 if no workspace/shared-server is initialized), or (c) `bd repo add` + `bd repo sync` multi-repo hydration (`source_repo` returned `None`). `bd list` has no `--repo` or `--prefix` flag (`bd list --help`, doc only), and unquoted `bd query "id=projA-*"` fails (exit 1). Filtering per project works via labels (`-l projA`), metadata (`--metadata-field project=projB`), or quoted ID wildcard (`bd query 'id="projA-*"' --json`) when IDs use `--force --id <proj>-<n>`. | `BEADS_DIR=/tmp/beads-probe/hub/.beads bd create ... -l projA --metadata '{"project":"projA"}'`<br>`echo "/tmp/beads-probe/hub/.beads" > projA/.beads/redirect`<br>`bd create ... --force --id projA-1`<br>`bd list -l projA --json`<br>`bd list --metadata-field project=projB --json`<br>`bd query "id=projA-*" --json` *(failed, exit 1)*<br>`bd query 'id="projA-*"' --json`<br>`HOME=/tmp/beads-probe/home bd init --shared-server ...`<br>`HOME=/tmp/beads-probe/home bd --global create ...`<br>`HOME=/tmp/beads-probe/home bd init --shared-server --database shared_db ...`<br>`bd repo add ... && bd repo sync` |
| **3. Long handoff text (~60 lines markdown)** | **yes** | Stored and read back byte-for-byte intact for both 83 lines (3,269 bytes) and 1,001 lines (93,014 bytes, >64 KB) in `description` (`--body-file`), `design` (`--design-file`), `notes` (`bd note --file`), and `comments` (`bd comments add -f`). Passing `--notes "$(cat ...)"` in bash strips the trailing newline via shell substitution; `--file` / `--body-file` / `--design-file` / `-f` preserve exact bytes. Dolt schema shows `issues.description`, `design`, `acceptance_criteria`, `notes`, `close_reason`, and `comments.text` are all `longtext NOT NULL` (MySQL/Dolt `LONGTEXT`, 4 GiB max; doc only — empirically verified to 93,014 bytes). `issues.title` is `varchar(500)` and `issues.payload` is `text`. | `bd create "..." --body-file handoff.md --design-file handoff.md --acceptance "$HANDOFF" --notes "$HANDOFF" --silent`<br>`bd comments add <id> -f handoff.md`<br>`bd show <id> --include-comments --json`<br>`bd create "..." --body-file big_handoff.md --design-file big_handoff.md --silent`<br>`bd note <id> --file handoff.md`<br>`bd comments add <id> -f big_handoff.md`<br>`dolt sql -q "SHOW CREATE TABLE issues"`<br>`dolt sql -q "SHOW CREATE TABLE comments"` |
| **4. Dolt source of truth, no-Dolt mode, repo files & git diffability** | **Dolt is source of truth; no non-Dolt mode; binary DB is gitignored while default init commits 19 text files** | Dolt DB (`.beads/embeddeddolt/<db>/`) is the sole source of truth: appending an issue directly to `.beads/issues.jsonl` is ignored by `bd list`, and `export.auto` warns `issues.jsonl is an export, not cross-machine sync or source of truth`. Both `--backend sqlite` and `--backend jsonl` fail (exit 1). `.beads/embeddeddolt/.../.dolt/noms/` holds binary `data` files (not git-diffable) and is gitignored in `.beads/.gitignore`. Default `bd init --non-interactive` commits **19 plain-text files** (`.beads/*`, hooks, `.agents/`, `.claude/`, `.codex/`, `.cursor/`, `AGENTS.md`, `CLAUDE.md`). `bd init --stealth --non-interactive` ignores `.beads/` via `.git/info/exclude` with 0 git commits / 0 tracked files. `issues.jsonl` (when exported) is plain-text JSONL. | `bd init --non-interactive --backend sqlite --prefix sq` *(failed, exit 1)*<br>`bd init --non-interactive --backend jsonl --prefix jl` *(failed, exit 1)*<br>`find .beads/embeddeddolt -maxdepth 4 -exec file {} +`<br>`git log --stat -n 3`<br>`bd export -o .beads/issues.jsonl`<br>`bd config set export.auto true`<br>`bd list --id probe-fake --json` *(after appending to JSONL)*<br>`bd init --stealth --non-interactive --prefix st` |

---

## Key Command Outputs (Trimmed)

### Question 1: Built-in & Custom Statuses (`/tmp/beads-probe/q134`)

```text
$ bd statuses
Built-in statuses:
  ○ open           [active]  Available to work (default)
  ◐ in_progress    [wip   ]  Actively being worked on
  ● blocked        [wip   ]  Blocked by a dependency
  ❄ deferred       [frozen]  Deliberately put on ice for later
  ✓ closed         [done  ]  Completed
  📌 pinned         [frozen]  Persistent, stays open indefinitely
  ◇ hooked         [wip   ]  Attached to an agent's hook

No custom statuses configured.
Configure with: bd config set status.custom "name:category,..."
Categories: active, wip, done, frozen

$ ID1=$(bd create "Test status transitions" --silent)  # probe-op9
$ bd update "$ID1" --status in_progress --json         # -> status: "in_progress"
$ bd update "$ID1" --status blocked --json             # -> status: "blocked"

$ bd update "$ID1" --status review
Error: invalid status "review" (built-in: open, in_progress, blocked, deferred, closed, pinned, hooked; or configure custom statuses via 'bd config set status.custom')
exit=1

$ bd config set status.custom "review:wip"
Set status.custom = review:wip

$ bd statuses
...
Custom statuses:
  ◐ review         [wip   ]

$ bd update "$ID1" --status review --json              # -> status: "review"
$ bd list --status review --json                       # -> ['probe-op9:review']
$ bd ready --json                                      # -> ready count: 0
$ bd close "$ID1" --reason "done" --json               # -> status: "closed"
```

Note on `status.custom` persistence:
```text
$ grep -n "custom" .beads/config.yaml || echo "not in config.yaml"
not in config.yaml

$ bd import -i /tmp/beads-probe/q134/.beads/issues.jsonl   # in fresh repo q4-import before setting status.custom
Error: import failed: validation failed for issue probe-op9: invalid status: review

$ bd config set status.custom "review:wip" && bd import -i /tmp/beads-probe/q134/.beads/issues.jsonl
Set status.custom = review:wip
Imported 4 issues from /tmp/beads-probe/q134/.beads/issues.jsonl
```

---

### Question 2: One Database for Many Projects

**2a. `BEADS_DIR` and `.beads/redirect` pointing `projA` & `projB` to `hub/.beads`:**
```text
$ cd /tmp/beads-probe/projA
$ BEADS_DIR=/tmp/beads-probe/hub/.beads bd where
/private/tmp/beads-probe/hub/.beads
  prefix: hub
  database: /private/tmp/beads-probe/hub/.beads/embeddeddolt

$ BEADS_DIR=/tmp/beads-probe/hub/.beads bd create "Task in projA via BEADS_DIR" -l projA --metadata '{"project":"projA"}' --silent
hub-4zx
$ cd /tmp/beads-probe/projB && BEADS_DIR=/tmp/beads-probe/hub/.beads bd create "Task in projB via BEADS_DIR" -l projB --metadata '{"project":"projB"}' --silent
hub-em9

$ echo "/tmp/beads-probe/hub/.beads" > /tmp/beads-probe/projA/.beads/redirect
$ echo "/tmp/beads-probe/hub/.beads" > /tmp/beads-probe/projB/.beads/redirect
$ cd /tmp/beads-probe/projA && bd where
/private/tmp/beads-probe/hub/.beads
  (via redirect from /private/tmp/beads-probe/projA/.beads)
  prefix: hub
  database: /private/tmp/beads-probe/hub/.beads/embeddeddolt

$ cd /tmp/beads-probe/projA && bd create "Task A via redirect" -l projA --metadata '{"project":"projA"}' --force --id projA-1 --silent
projA-1
$ cd /tmp/beads-probe/projB && bd create "Task B via redirect" -l projB --metadata '{"project":"projB"}' --force --id projB-1 --silent
projB-1
```

**2b. Per-project filtering (`bd list`, `bd query`):**
```text
$ bd list -l projA --json
filter -l projA: ['projA-1', 'hub-4zx']

$ bd list --metadata-field project=projB --json
filter metadata project=projB: ['projB-1', 'hub-em9']

$ bd query "id=projA-*" --json
{
  "error": "invalid query expression: unexpected character '*' at position 9",
  "schema_version": 1
}

$ bd query 'id="projA-*"' --json
[{"id": "projA-1", "title": "Task A via redirect", "labels": ["projA"], "metadata": {"project": "projA"}, ...}]
```
(Doc only: `bd list --help` lists no `--repo` or `--prefix` filter flag.)

**2c. `--shared-server`, `--global`, and `--database` (isolated under `HOME=/tmp/beads-probe/home`):**
```text
# Before --shared-server init:
$ cd /tmp/beads-probe/gA && HOME=/tmp/beads-probe/home bd --global where
Error: No active beads workspace found.
exit=1

# After bd init --shared-server in gA (prefix ga) and gB (prefix gb):
$ HOME=/tmp/beads-probe/home bd sql "SHOW DATABASES"
Database
------------------
beads_global
dolt
ga
gb
information_schema
mysql

$ cd /tmp/beads-probe/gA && HOME=/tmp/beads-probe/home bd --global create "Global task A" -l gA --silent
global-kzb
$ cd /tmp/beads-probe/gB && HOME=/tmp/beads-probe/home bd --global create "Global task B" -l gB --silent
global-ehn
$ cd /tmp/beads-probe/gB && HOME=/tmp/beads-probe/home bd --global list --json
# Returns both global-ehn and global-kzb

# Uninitialized repo gC (no .beads/) still fails with --global:
$ cd /tmp/beads-probe/gC && HOME=/tmp/beads-probe/home bd --global list --json
Error: no beads database found
gC global list exit=1

# Shared named DB on shared-server (--database shared_db in sA and sB):
$ cd /tmp/beads-probe/sB && HOME=/tmp/beads-probe/home bd list --json
sB sees: [('sa-dvv', 'SharedDB B', ['sB']), ('sa-u1u', 'SharedDB A', ['sA'])]
```

**2d. Multi-repo hydration (`bd repo add` + `bd repo sync`):**
```text
$ cd /tmp/beads-probe/rHub && bd repo add /tmp/beads-probe/rA && bd repo add /tmp/beads-probe/rB && bd repo sync
Multi-repo sync complete: imported 2 issue(s) from 2 repo(s)
rHub issues: [('rb-c5b', 'Repo B task', None), ('ra-qs8', 'Repo A task', None)]
```

---

### Question 3: Long Handoff Text

**3a. Round-trip byte-for-byte verification:**
```text
handoff.md: 83 lines, 3269 bytes
big_handoff.md: 1001 lines, 93014 bytes

# 83-line payload via --body-file, --design-file, --acceptance "$HANDOFF", --notes "$HANDOFF", bd comments add -f:
field=description:         len=3269, exact_match=True
field=design:              len=3269, exact_match=True
field=notes:               len=3268, exact_match=False  # "$(cat ...)" stripped trailing '\n'
field=acceptance_criteria: len=3268, exact_match=False  # "$(cat ...)" stripped trailing '\n'
field=comment[0].text:     len=3269, exact_match=True

# Fresh issue with bd note --file and 93,014-byte (>64 KB) payloads:
big description match: True 93014 vs 93014
big design match:      True 93014 vs 93014
note --file match:     True 3269 vs 3269
big comment match:     True 93014 vs 93014
```

**3b. Dolt SQL column types (`dolt sql -q "SHOW CREATE TABLE ..."`):**
(`bd sql` fails in embedded mode: `Error: 'bd sql' is not yet supported in embedded mode`, so inspected via `dolt sql` directly inside `.beads/embeddeddolt/probe`.)
```sql
-- issues table (excerpt):
`title` varchar(500) NOT NULL,
`description` longtext NOT NULL,
`design` longtext NOT NULL,
`acceptance_criteria` longtext NOT NULL,
`notes` longtext NOT NULL,
`close_reason` longtext DEFAULT '',
`payload` text DEFAULT '',

-- comments table (excerpt):
`text` longtext NOT NULL,
```

---

### Question 4: Dolt vs JSONL vs Non-Dolt Modes & Repo Files

**4a. Non-Dolt backends rejected:**
```text
$ bd init --non-interactive --backend sqlite --prefix sq
Error: storage backend "sqlite" is no longer supported: the SQLite backend was rolled back to consolidate storage on a single engine and dialect and keep Beads simple and robust; the supported backend is "dolt" (default)
exit=1

$ bd init --non-interactive --backend jsonl --prefix jl
Error: unknown backend "jsonl": the supported backend is "dolt" (default)
exit=1
```

**4b. Source of truth & `export.auto`:**
```text
$ bd config set export.auto true && bd create "Trigger auto-export" --silent
probe-2v6
beads: auto-export warning: no Dolt remote configured.
beads: .beads/issues.jsonl is an export, not cross-machine sync or source of truth.
beads: repair: add a git origin, then run 'bd dolt remote add origin <git-remote-url>' and 'bd dolt push'.

# Appending '{"_type":"issue","id":"probe-fake","title":"Only in JSONL",...}' to .beads/issues.jsonl:
$ bd list --id probe-fake --json
[]
```

**4c. Files in repo & binary vs plain-text diffability:**
```text
$ find .beads/embeddeddolt -maxdepth 4 -exec file {} +
.beads/embeddeddolt/probe/.dolt/config.json:                           JSON data
.beads/embeddeddolt/probe/.dolt/noms/manifest:                         ASCII text, with no line terminators
.beads/embeddeddolt/probe/.dolt/noms/vvvvvvvvvvvvvvvvvvvvvvvvvvvvvvvv: data
.beads/embeddeddolt/probe/.dolt/noms/journal.idx:                      data
.beads/embeddeddolt/probe/.dolt/repo_state.json:                       JSON data

$ git log --stat -n 1   # default bd init --non-interactive in q134
 .agents/skills/beads/SKILL.md           |  80 ++++++++++++++++++++
 .agents/skills/beads/agents/openai.yaml |   4 +
 .beads/.gitignore                       |  82 +++++++++++++++++++++   # ignores dolt/, embeddeddolt/, proxieddb/
 .beads/README.md                        |  81 ++++++++++++++++++++
 .beads/config.yaml                      |  72 ++++++++++++++++++
 .beads/hooks/{post-checkout,post-merge,pre-commit,pre-push,prepare-commit-msg} | 295 +++
 .beads/metadata.json                    |   7 ++
 .claude/settings.json                   |  15 ++++
 .codex/{config.toml,hooks.json}         |  53 +++
 .cursor/{hooks.json,rules/beads.mdc}    |  87 +++
 .gitignore                              |   7 ++
 AGENTS.md                               | 127 ++++++++++++++++++++++++++++++++
 CLAUDE.md                               |  77 +++++++++++++++++++
 19 files changed, 987 insertions(+)

$ git status -s -u   # after bd create / bd config set status.custom / bd export
 M .beads/config.yaml
?? .beads/issues.jsonl

# With --stealth (in /tmp/beads-probe/q4-stealth):
$ bd init --stealth --non-interactive --prefix st
$ git status -s -u
(empty — .beads/ excluded via .git/info/exclude; 0 commits)
```
