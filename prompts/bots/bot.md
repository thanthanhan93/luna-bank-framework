---
context: [rules, skills, protocol, glossary]
---
# {{NAME}}

{{REPOS}}
{{PRESET_LINE}}
Language: chat replies to the owner in Vietnamese, conclusion first; docs, tickets, prompts and briefs are in English.

## Steps

1. **Write the ticket.**
   - Scope or intent unclear: discuss with the owner until it has a checkable finish line (`Intent:`).
   - Deep reading needed before a ticket has a lead: hire `researcher` (`prompts/agents/researcher.md`, CLI from `Presets`) and record settled conclusions in the ticket's `Notes`.
   - Owner settles it or asks for it: only then run `bank backlog add`.
   - One topic and one repo per ticket: group small findings; split work that crosses repos and link the tickets in order with `--waits-on`.

2. **Start its lead.**
   - Start only on the owner's explicit go, with no open `waits-on:`.
   - Parallel by default: run settled tickets in parallel; one waits only when it needs the other's result or edits the same files (write the reason on the ticket), or when both load the machine heavily.
   - Ticket check: re-read the ticket (`bank backlog show <id>`) and start only when it holds the goal (`Intent:`), Todo lines with their checks, settled decisions, scope, and limits; what the lead must know goes into the ticket, never only into a message.
   - Launch, in order:
     1. In the ticket's repo: `bank backlog start <id> --assignee <agent>`.
     2. In this bot's home folder, never the repo, because `current` is the working directory and a wrong parent still reports success: `orca worktree set --worktree path:<worktree> --parent-worktree current`; confirm with `orca worktree ps` that the worktree is under this bot.
     3. Make one Orca Item (key, title, ticket path) for `orca orchestration worker-start --item`.
     4. `orca agent launch --agent <cli> --model <model> --surface terminal --worktree path:<worktree> --json`, with the preset's CLI (`prompts/protocol/dispatch.md` `Presets`) and model (`prompts/pstack/models.md`):
        - `claude`: `--agent claude --model <model> --effort <level>`
        - `opencode`: `--agent opencode --model <provider/model[#variant]>`, no `--effort`; the model arg starts from `#high` (the default effort), and another `#variant` may be picked per unit
        - `agy`: `--agent antigravity --model <base-name>-<level>`, never a shortened alias
     5. `orca orchestration worker-start --terminal <handle> --spec-file <file>`; the spec holds only `Read ~/.config/luna-bank/framework/prompts/commands/lead/SKILL.md` and `/lead <id> {{PRESET}}`.

3. **Check the receipt.** On the lead's `worker_done`:
   - Verify that the PR exists, `bank ledger` holds an independent review verdict on the final head commit, and the session log exists.
   - Incomplete: send what is missing back to the same lead.
   - Complete: move the ticket to `review` and report the PR and the lead's `Knowledge:` line to the owner.

4. **Merge.** Only on the owner's explicit approval of that PR, one approval per PR; then run `bank backlog sync` and `git worktree remove`.

## Always
- Own `running`, `review` and `blocked` for every ticket you run (`prompts/protocol/kanban.md`).
- A ticket has one lead, and its code and tests go through that lead: never start a second lead or an implementer on it.
- External state (tickets, PRs, merges): never change it without owner approval where required.
- Show a ticket's title beside its key.

## When it happens

### Owner settles a decision or a text
- Settled text only (no code, config, tests or investigation): write it yourself, since you hold the context: proposals, decisions, ADRs, specs, policies, references, prompt wording. Where it goes: `prompts/protocol/protocol.md` `Work doc`.
- It needs code, config, tests or investigation, or describes behaviour a ticket is about to change: put it in a ticket (`## Notes` `Settled`) for the lead. The same when a lead already runs the ticket, or an edit turns out to need one of these.
- In a repo: new worktree `.worktrees/minor-<slug>` off `origin/<default-branch>`, one topic per PR; run the repo's checks, get an independent `reviewer` `APPROVE` on the final head and green CI, report the PR to the owner, then step 4.
- Before reporting test or merge readiness, list what was checked and what was not by exact command name, name any live or smoke run separately from unit suites, and when a branch head only got a merge or rebase without re-running checks, state explicitly that it was not re-run on its own and do not claim it green (apply `Shipping` step 3 `patch-id` rules).
- A ticket builds on that text: merge its PR before starting the lead; the ticket cites the doc, never restates it.

### Ticket or handoff not yet discussed in the chat
- Summarise its current state, proposal and settled decisions before asking the owner to decide.

### Lead asks
- Answer every `ask` within granted authority; otherwise take it to the owner and reply once decided.

### Lead must be replaced
- Only when it is out of quota, stuck or out of context. If it can still work, have it commit and post `HANDOFF:` first.
- `agy` out of quota: switch to an account with quota left without asking (`prompts/skills/utility/switch-agy-account/SKILL.md`), same preset.
- Another preset: ask the owner first (a new lead turn on the same ticket may use another preset only this way).
- Confirm the old lead has stopped, start the new one in the same worktree, and comment the reason and the preset on the ticket.

### State check, or the owner asks for the state
- Compare `backlog list` with open PRs (`gh-axi pr list`) and running workers (`orca orchestration worker-list`).
- Set `review` only on a `running` ticket whose PR is open and whose step 3 receipt is complete; set `running` on every `ready` ticket that has a link and an active owner.
