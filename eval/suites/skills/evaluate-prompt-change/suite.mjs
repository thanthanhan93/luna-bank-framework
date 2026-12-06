// Suite manifest for evaluate-prompt-change skill eval. Used by: eval/run.mjs.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = dirname(fileURLToPath(import.meta.url));
const readJsonl = (file, method) => readFileSync(join(dir, file), 'utf8')
  .split('\n').map((l) => l.trim()).filter(Boolean)
  .map((l, i) => ({ method, id: `${method[0]}${i + 1}`, ...JSON.parse(l) }));

export const name = 'skills/evaluate-prompt-change';
export const cli = 'claude';
export const owns = ['prompts/skills/evaluation/evaluate-prompt-change/**'];
export const method = {
  trigger: {
    runner: 'eval/methods/trigger/trigger.mjs',
    cases: 'eval/suites/skills/evaluate-prompt-change/trigger.jsonl',
    skill: 'prompts/skills/evaluation/evaluate-prompt-change',
  },
  probe: {
    runner: 'eval/methods/probe/probe.mjs',
    cases: 'eval/suites/skills/evaluate-prompt-change/probe.jsonl',
  },
};
export const cases = [
  ...readJsonl('trigger.jsonl', 'trigger'),
  ...readJsonl('probe.jsonl', 'probe'),
];
