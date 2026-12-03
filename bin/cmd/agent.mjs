import { agentMain } from '../feature/agent.mjs';

export default {
  needsBank: false,
  stdin: false,
  run(args) {
    return agentMain(args);
  },
};
