// Suite manifest for memory-protocol eval. Used by: eval/run.mjs.
import { questions } from './questions.mjs';

export const name = 'memory-protocol';
export const method = 'eval/suites/memory-protocol/run.mjs';
export const cli = 'claude';
export const owns = [
  'prompts/protocol/**',
  'bin/feature/session/context.mjs',
  'bin/feature/work/ledger-hook.mjs',
  'hooks/**',
  'adapters/**',
];
export const cases = questions.map((q) => ({ id: q.id, group: q.group, project: q.project }));
