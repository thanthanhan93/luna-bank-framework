// Owner of the cap logic for tool-cap-block: counts read attempts per subagent (agent_id).
// The cap table is duplicated in tool-cap-warn on purpose (a guard folder is copied alone); each test pins it.
// Imports node: builtins only.
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const CAPS = {
  critic: 50,
  'luna-bank:critic': 50,
  researcher: 50,
  Explore: 50,
  implementer: 60,
  'general-purpose': 80,
  'curate-drafter': 60,
  'curate-extractor': 60,
  'curate-writer': 100,
  'poteto-agent': 80,
  'pstack:poteto-agent': 80,
  reviewer: 50,
  thinker: 50,
  dumbee: 50,
  'comment-sicko': 50,
  'thermo-nuclear-reviewer': 50,
  'thermo-nuclear-review-subagent': 50,
  'thermo-nuclear-code-quality-review-subagent': 50,
};
const DEFAULT_CAP = 120;
const isRead = event => ['Read', 'Grep'].includes(event.tool_name) || (event.tool_name === 'Bash' && /(?:^|[\s;&|()])(?:cat|grep|rg)(?=[\s;|&()]|$)/.test(event.tool_input?.command || ''));
const valid = n => Number.isInteger(n) && n > 0;

const capFor = type => {
  const keys = type ? [type, type.slice(type.lastIndexOf(':') + 1)] : [];
  let env = {};
  try { env = JSON.parse(process.env.BANK_TOOL_CAP_TABLE) || {}; } catch {}
  for (const table of [env, CAPS]) for (const k of keys) if (valid(table[k])) return table[k];
  return DEFAULT_CAP;
};

export default (event, ctx) => {
  try {
    const id = String(event.agent_id || '').replace(/[^A-Za-z0-9_-]/g, '');
    const dir = ctx?.state?.dir;
    if (!id || !dir || !isRead(event)) return { fire: false };
    const file = join(dir, 'read-count-' + id);
    if (isRead(event)) appendFileSync(file, '.');
    let count = 0;
    try { count = readFileSync(file).length; } catch {}
    const cap = capFor(event.agent_type);
    return count >= cap ? { fire: true, detail: 'attempt ' + count + ' of ' + cap } : { fire: false };
  } catch {
    return { fire: false };
  }
};
