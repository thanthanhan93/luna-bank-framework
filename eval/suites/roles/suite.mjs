// Suite manifest for role invariant evals (lead, dispatcher, brainstormer). Used by: eval/run.mjs.
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadScenarioCases } from '../../methods/scenario/scenario.mjs';

const dir = dirname(fileURLToPath(import.meta.url));

export const name = 'roles';
export const method = 'eval/methods/scenario/scenario.mjs';
export const cli = 'agy';
export const supportedClis = ['agy', 'claude'];
export const acceptsModelEffort = true;
export const owns = [
  'prompts/commands/lead/**',
  'prompts/commands/dispatcher/**',
  'prompts/commands/brainstormer/**',
  'prompts/bots/dispatcher.md',
  'prompts/bots/brainstormer.md',
  'prompts/pstack/orca.md',
  'prompts/pstack/bank.md',
  'prompts/pstack/models.md',
  'prompts/protocol/dispatch.md',
  'prompts/protocol/kanban.md',
  'prompts/protocol/backlog.md',
  'prompts/protocol/glossary.md',
];
export const cases = (await loadScenarioCases(dir)).map((c) => ({
  id: c.id,
  role: c.role,
  invariant: c.invariant,
  ...(c.failsOn ? { failsOn: c.failsOn } : {}),
}));
