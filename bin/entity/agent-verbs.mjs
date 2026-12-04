// Agent verb mapping (bank agent <verb> -> orca argv). Used by: bin/feature/agent.mjs, bin/feature/ledger-hook.mjs.

/** @type {Record<string, readonly string[]>} */
export const AGENT_VERBS = {
  run: ['orchestration', 'run-create'],
  start: ['orchestration', 'worker-start'],
  send: ['orchestration', 'send'],
  check: ['orchestration', 'check'],
  inbox: ['orchestration', 'inbox'],
  list: ['orchestration', 'worker-list'],
  show: ['orchestration', 'worker-show'],
  tasks: ['orchestration', 'task-list'],
  tabs: ['terminal', 'list'],
  rename: ['terminal', 'rename'],
  'worktree-set': ['worktree', 'set'],
  'account-list': ['account', 'list'],
  'account-select': ['account', 'select'],
  projects: ['repo', 'list'],
  'bot-run': ['automations', 'create', '--once'],
};

/**
 * @param {string} verb
 * @param {string[]} [rest]
 * @returns {string[] | null}
 */
export function agentArgv(verb, rest = []) {
  if (!verb || !Object.hasOwn(AGENT_VERBS, verb)) return null;
  return [...AGENT_VERBS[verb], ...rest];
}
