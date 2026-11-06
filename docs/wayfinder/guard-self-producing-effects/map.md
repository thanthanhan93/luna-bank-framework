---
label: wayfinder:map
status: open
---
# Map: guard self-producing effects

## Destination

An approved proposal `docs/proposals/2026-11-06-guard-self-producing-effects.md` (Status: approved) that records, at engine level:
- whether the guard engine re-introduces a self-producing effect - the `fix` PR 272 had, disabled in the effect-model cleanup - or a successor, and its exact semantics: who runs the command (engine vs check), sync vs detached, what gets recorded (`ran`), where stdout goes;
- the opencode after-tool route restored in `PATHS` and the adapter, with lint rules per (moment, effect, CLI);
- the `protocol/guard.md` and declaration-contract edits that follow;
- CLI parity (user 2026-11-06): every (moment, effect) cell routed on Claude Code, opencode and pi alike, or recorded as a probed CLI limit; the Moment-by-effect tables in `protocol/guard.md` and `docs/spec/memory/guards.md` follow the routed code.

`feat-extract-graph-on-worktree-create` is the first consumer; its implementation is backlog work after approval, not map work.

## Notes

- Backlog item: `feat-extract-graph-on-worktree-create` (branch `feat-extract-graph-worktree-1106`); this map lives on that branch.
- Terms (user 2026-11-06): **guard declaration** = `GUARD.md`, `check.mjs`, `fixtures/`, what an author writes; **guard engine** = dispatcher, effect modules, lint, `PATHS`, what runs guards. **Self-producing effect**: an effect whose outcome is produced by running a command rather than by delivering a message; a fire is a success even when no message channel exists.
- Evidence: PR 271 (`tool-call-cap-guard-1105`), PR 272 (`pull-main-bank-guard-1105`: "path-less `fix`, result `ran`, fix stdout as a message, opencode after-tool route"); current owners: `bin/entity/guard-effects.mjs` (`PATHS`, `DISABLED_EFFECTS`), proposal `docs/proposals/2026-11-06-guard-boundary-and-effect-model.md` Section 5.
- Prior maps: `docs/wayfinder/guard-definition/`, `docs/wayfinder/guard-boundary/` (both closed).
- Skills to consult: `grilling` and `domain-modeling` on every grilling ticket; `editing-agent-files` before proposal text about `protocol/`.
- Tracker: local markdown, this folder; `blocked-by`, `assignee`, `priority` in frontmatter; the frontier is picked by `priority` among open, unblocked, unassigned tickets.

## Decisions so far

- [PR 272 fix archaeology](01-pr272-fix-archaeology.md): old `fix` = engine-run shell command (3s timeout, digest-verified, result `ran`, stdout as synthetic inject); opencode route delivered nothing (stderr only); PR 291 disabled it for race conditions, hidden env mutations and silent failures inside hook lifecycles, violating guard condition 3.
- [Fix semantics](02-fix-semantics.md): check decides, engine runs the guard's `run.sh` (bash, event JSON on stdin); `run: sync|async` (sync 5s, async 120s, env overrides); outcome `ran|failed|timeout`, stderr to the agent (async via inject queue); guard condition 3 amended for async.
- [CLI effect parity verify](06-cli-effect-parity-verify.md): every (moment, effect) cell has a mechanism on Claude Code, opencode and pi (incl. after-tool script); only prompt-submit block on opencode and pi loses its reason; parity is adapter and `PATHS` work.
- [Fix identity and declaration](03-fix-identity-and-declaration.md): effect `script`, paired with the `script` key / `run.sh`; `run:` only with it; check optional; after-tool only; never combined with other effects; lint warns only on `run: async`.

- Superseded (user 2026-11-06, "nếu vậy chạy script nằm ngoài guard vì nó ko change agent behavior", "bỏ liền"): a guard only changes agent behaviour, so running a command is a native hook (git hook, CLI hook), not a guard effect. Guard condition 3 drops "or itself produces the outcome of that behaviour" (`protocol/glossary.md`). Tickets 02 and 03 are superseded; no `script` effect. The extract-graph case runs from a local git `post-checkout` hook (verified: `git worktree add` fires it inside the new worktree with old ref all zeros).

## Not yet specified

- Whether one guard can fire the self-producing effect and `inject` together, and how a ran-stdout folds into the reply where a channel exists.
- Whether several self-producing guards on one event compose (serial, parallel, dedup).
- Whether the effect applies at moments beyond after-tool (before-tool, prompt-submit) and what block+fix would mean there.

## Out of scope

- The other disabled effects (`ask`, `continue`, `replace`, `rewrite`, `snapshot`, `log`) stay disabled; this map only revives the self-producing one.
- Implementing the extract-graph guard: backlog `feat-extract-graph-on-worktree-create`, after the proposal is approved.
