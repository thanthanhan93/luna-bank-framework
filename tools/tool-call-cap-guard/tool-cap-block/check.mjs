// Owner of the cap logic for tool-cap-block: counts every before-tool attempt per subagent (agent_id).
// The cap table is duplicated in tool-cap-warn on purpose (a guard folder is copied alone); each test pins it.
// Imports node: builtins only.
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const CAPS = { critic: 50, 'luna-bank:critic': 50, researcher: 50, Explore: 50, implementer: 60, 'general-purpose': 60, 'curate-drafter': 60, 'curate-writer': 100 };
const DEFAULT_CAP = 60;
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
    if (!id || !dir || event.tool_name === 'SubagentHandback') return { fire: false };
    const file = join(dir, 'count-' + id);
    appendFileSync(file, '.');
    const count = readFileSync(file).length, cap = capFor(event.agent_type);
    return count >= cap ? { fire: true, detail: 'attempt ' + count + ' of ' + cap } : { fire: false };
  } catch {
    return { fire: false };
  }
};
