// Owner of the auto-mode flag logic: the exact Bash commands `echo auto-mode-on` / `echo auto-mode-off` set and clear a per-session flag
// in the state dir; while it is set, every Nth main-agent after-tool event fires (counter file `count-<sid>`, one byte per event).
// Imports node: builtins only.
import { appendFileSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ON = 'echo auto-mode-on';
const OFF = 'echo auto-mode-off';
const DEFAULT_TTL_MS = 12 * 3600e3;
const DEFAULT_EVERY = 3;

const every = () => {
  const n = Number(process.env.BANK_AUTO_MODE_EVERY);
  return Number.isInteger(n) && n >= 1 ? n : DEFAULT_EVERY;
};

const ttlMs = () => {
  const n = Number(process.env.BANK_AUTO_MODE_TTL_MS);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_TTL_MS;
};

export default (event, ctx) => {
  try {
    const sid = String(event.session_id || '').replace(/[^A-Za-z0-9_-]/g, '');
    const dir = ctx?.state?.dir;
    if (!sid || !dir) return { fire: false };
    const file = join(dir, 'on-' + sid);
    const counter = join(dir, 'count-' + sid);
    const cmd = event.tool_name === 'Bash' ? String(event.tool_input?.command ?? '').trim() : '';
    if (cmd === ON && !event.agent_id) {
      writeFileSync(file, String(Date.now()));
      writeFileSync(counter, '');
      return { fire: true };
    }
    if (cmd === OFF && !event.agent_id) {
      rmSync(file, { force: true });
      rmSync(counter, { force: true });
      return { fire: false };
    }
    if (event.agent_id) return { fire: false };
    let since;
    try {
      since = Number(readFileSync(file, 'utf8'));
    } catch {
      return { fire: false };
    }
    if (!(Date.now() - since <= ttlMs())) {
      rmSync(file, { force: true });
      rmSync(counter, { force: true });
      return { fire: false };
    }
    appendFileSync(counter, '.');
    return { fire: statSync(counter).size % every() === 0 };
  } catch {
    return { fire: false };
  }
};
