// Fires on an Agent call made by a subagent: the event carries agent_id and is not a dispatched top-level worker (top_level_worker, set by the opencode adapter). Fails open on any other shape.
export default event => {
  const e = event && typeof event === 'object' ? event : {};
  const id = e.agent_id;
  return { fire: e.tool_name === 'Agent' && typeof id === 'string' && id !== '' && e.top_level_worker !== true };
};
