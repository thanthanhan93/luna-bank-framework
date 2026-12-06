// Suite manifest for curate roles eval. Used by: eval/run.mjs.
import { CASES } from './cases.mjs';

export const name = 'curate';
export const method = 'eval/suites/curate/run.mjs';
export const cli = 'claude';
export const owns = [
  'prompts/commands/curate/**',
  'bin/feature/curate/**',
];
export const cases = CASES.map((c) => ({ id: c.id, agent: c.agent }));
