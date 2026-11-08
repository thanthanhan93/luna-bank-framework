// Infra: central config reader: cfg(), cfgDefault(), DAY_MS over config/defaults.json. Imports only node builtins.
import { readFileSync } from 'node:fs';

export const DAY_MS = 864e5;

let FILE;

const oneLine = (s) => String(s).replace(/\s*[\r\n]+\s*/g, ' ');

// Lazy parse, once per process: the first cfg/cfgDefault call, never at import.
function load() {
  if (FILE) return FILE;
  try {
    FILE = JSON.parse(readFileSync(new URL('../../config/defaults.json', import.meta.url), 'utf8'));
  } catch (e) {
    throw new Error(`bank: config/defaults.json missing or unparsable: ${oneLine(e?.message ?? e)}`);
  }
  return FILE;
}

// Own properties only, so 'timeouts', 'timeouts.constructor' and '__proto__.x' are unknown.
function entry(key) {
  const file = load();
  const [group, name, ...rest] = String(key).split('.');
  const leaf = rest.length === 0 && Object.hasOwn(file, group) && Object.hasOwn(file[group], name) ? file[group][name] : undefined;
  if (!leaf || typeof leaf !== 'object' || !Object.hasOwn(leaf, 'default')) {
    throw new Error(`bank: config: unknown key ${oneLine(key)}`);
  }
  return leaf;
}

export function cfg(key, env = process.env) {
  const { default: dflt, env: name } = entry(key);
  const raw = env[name];
  if (typeof dflt === 'number') {
    const n = Number(raw);
    return Number.isInteger(n) && n > 0 ? n : dflt;
  }
  return typeof raw === 'string' && raw !== '' ? raw : dflt;
}

export function cfgDefault(key) {
  return entry(key).default;
}
