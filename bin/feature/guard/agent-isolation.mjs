// Strip the Agent tool's `isolation` parameter for spawns the framework runs unisolated:

import { isWorkerRole } from '../../entity/role-map.mjs';

// Worker roles come from the ROLE_MODES registry; `explore` is the built-in read-only agent.
/** @param {string} type */
const stripType = type => type === 'explore' || isWorkerRole(type.replace(/^luna-bank:/, ''));

/** @param {string} input */
function agentIsolation(input) {
  let h; try { h = JSON.parse(input); } catch { return; }
  if (!h || h.tool_name !== 'Agent' || !h.tool_input || h.tool_input.isolation === undefined) return;
  const type = String(h.tool_input.subagent_type || '').toLowerCase();
  if (!stripType(type) && !String(h.tool_input.prompt || '').includes('.worktrees/')) return;
  const rest = { ...h.tool_input };
  delete rest.isolation;
  // updatedInput replaces the entire tool input, so carry every remaining field.
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: 'PreToolUse', updatedInput: rest }
  }));
}

export { agentIsolation };
