// Feature: subagent tool-call counter and cap enforcement.
// Invariant owner of the subagent cap table, type normalisation, and counter store.
import { appendFileSync, closeSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const BLOCK_MESSAGE = 'budget spent: report now, what is done and what remains';

export const CAP_TABLE = {
  critic: 50,
  researcher: 50,
  Explore: 50,
  implementer: 60,
  'general-purpose': 60,
  'curate-drafter': 60,
};

export const DEFAULT_CAP = 60;
export const WARN_RATIO = 0.8;
export const EXEMPT_TOOLS = new Set(['SubagentHandback']);

export function normaliseAgentType(type) {
  if (typeof type !== 'string' || !type) return '';
  const parts = type.split(':');
  return parts[parts.length - 1];
}

export function getCapForType(rawType) {
  const norm = normaliseAgentType(rawType);
  if (process.env.BANK_TOOL_CAP_TABLE) {
    try {
      const overrides = JSON.parse(process.env.BANK_TOOL_CAP_TABLE);
      if (overrides && typeof overrides === 'object' && overrides[norm] !== undefined) {
        const val = Number(overrides[norm]);
        if (Number.isInteger(val) && val > 0) return val;
      }
    } catch {}
  }
  return CAP_TABLE[norm] ?? DEFAULT_CAP;
}

const safe = v => String(v ?? '').replace(/[^A-Za-z0-9_-]/g, '');

export function toolCapDir() {
  if (process.env.BANK_TOOL_CAP_DIR) return process.env.BANK_TOOL_CAP_DIR;
  return join(homedir(), '.cache', 'luna-bank', 'tool-cap');
}

export function recordAndCheckToolCall({ agent_id, agent_type, tool_use_id, tool_name } = {}) {
  try {
    if (tool_name && EXEMPT_TOOLS.has(tool_name)) return { fire: false, exempt: true };
    const aid = safe(agent_id);
    if (!aid) return { fire: false };

    const dir = toolCapDir();
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${aid}.log`);

    const tid = tool_use_id ? String(tool_use_id).replace(/\n/g, '') : `call-${Date.now()}-${Math.random()}`;

    // Atomic append of tool_use_id line: concurrent processes appending do not corrupt or overwrite lines
    appendFileSync(file, tid + '\n');

    // Count distinct tool_use_ids from the file
    let count = 0;
    try {
      const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean);
      const unique = new Set(lines);
      count = unique.size;
    } catch {
      count = 1;
    }

    const cap = getCapForType(agent_type);
    const warnThreshold = Math.ceil(cap * WARN_RATIO);
    const normType = normaliseAgentType(agent_type) || 'subagent';

    if (count >= cap) {
      return { fire: true, effect: 'block', detail: BLOCK_MESSAGE, count, cap };
    }
    if (count >= warnThreshold) {
      // Parallel calls can all read a count past the threshold: one exclusive marker per agent claims the warn once
      try {
        closeSync(openSync(join(dir, `${aid}.warned`), 'wx'));
      } catch (e) {
        if (e?.code === 'EEXIST') return { fire: false, count, cap };
        return { fire: false };
      }
      return {
        fire: true,
        effect: 'inject',
        detail: `warning: tool call ${count}/${cap} for subagent (${normType}); report soon`,
        count,
        cap,
      };
    }
    return { fire: false, count, cap };
  } catch {
    return { fire: false };
  }
}
