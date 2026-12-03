// Bank agent adapter (`bank agent <verb> [flags...]`): routes neutral agent verbs to Orca. Used by: bin/cmd/agent.mjs.
import { AGENT_VERBS, agentArgv } from '../entity/agent-verbs.mjs';
import { orcaRun } from '../infra/orca.mjs';

export const AGENT_USAGE = [
  'usage: bank agent <verb> [flags...]',
  `verbs: ${Object.keys(AGENT_VERBS).join(', ')}`,
].join('\n');

/**
 * @param {string[]} [args]
 * @param {{ run?: (argv: string[]) => number }} [opts]
 * @returns {number}
 */
export function agentMain(args = [], { run = orcaRun } = {}) {
  if (args.length === 0) {
    console.error(AGENT_USAGE);
    return 2;
  }
  if (args[0] === '--help' || args[0] === '-h') {
    console.log(AGENT_USAGE);
    return 0;
  }
  const [verb, ...rest] = args;
  const argv = agentArgv(verb, rest);
  if (!argv) {
    console.error(AGENT_USAGE);
    return 2;
  }
  return run(argv);
}
