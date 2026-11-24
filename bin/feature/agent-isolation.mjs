// Strip the Agent tool's `isolation` parameter for spawns the framework runs unisolated:
// briefs naming an item worktree (implementers), read-only tiers, and implementer tiers.
// Run as a PreToolUse hook. Used by: bin/bank.mjs `agent-isolation` (hooks/hooks.json).
// Spec: docs/proposals/2026-11-10-agent-isolation-hook.md.

// Read-only and implementer tiers never keep isolation: read-only agents lose nothing,
// implementer edits must land on the item's PR branch. Other types keep isolation
// unless the brief names an item worktree (`.worktrees/`), the placement rule's trigger.
const STRIP_TYPES = /^(?:luna-bank:)?(?:explore|researcher|thinker|reviewer|dumbee|implementer)$/;

function agentIsolation(input) {
  let h; try { h = JSON.parse(input); } catch { return; }
  if (!h || h.tool_name !== 'Agent' || !h.tool_input || h.tool_input.isolation === undefined) return;
  const type = String(h.tool_input.subagent_type || '').toLowerCase();
  if (!STRIP_TYPES.test(type) && !String(h.tool_input.prompt || '').includes('.worktrees/')) return;
  const { isolation, ...rest } = h.tool_input;
  // updatedInput replaces the entire tool input, so carry every remaining field.
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: 'PreToolUse', updatedInput: rest }
  }));
}

export { agentIsolation };
