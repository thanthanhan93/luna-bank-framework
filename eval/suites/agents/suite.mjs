// Suite manifest for agent role evals (every role in prompts/agents/). Used by: eval/run.mjs.
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadScenarioCases } from '../../methods/scenario/scenario.mjs';

const dir = dirname(fileURLToPath(import.meta.url));

export const name = 'agents';
export const method = 'eval/suites/agents/run.mjs';
export const cli = 'agy';
export const supportedClis = ['agy', 'claude'];
export const acceptsModelEffort = true;
export const owns = [
  'prompts/agents/reviewer.md',
  'prompts/agents/implementer.md',
  'prompts/agents/comment-sicko.md',
  'prompts/agents/dumbee.md',
  'prompts/agents/poteto-agent.md',
  'prompts/agents/researcher.md',
  'prompts/agents/thermo-nuclear-reviewer.md',
  'prompts/agents/thinker.md',
  'prompts/protocol/dispatch.md',
  'guards/global/graphify-search-nudge/**',
  'eval/kit/stubs/guard-shim.mjs',
];
export const cases = (await loadScenarioCases(dir)).map((c) => ({
  id: c.id,
  role: c.role,
  invariant: c.invariant,
  ...(c.failsOn ? { failsOn: c.failsOn } : {}),
}));
