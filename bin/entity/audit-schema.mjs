// Schema language for audit history rows: the one owner of how a kind declares and checks its fields (see bin/entity/audit-kinds.mjs).
const NULLABLE = Symbol('nullable');
/** @param {unknown} v @returns {v is Record<string, unknown>} */
const isPlain = v => v !== null && typeof v === 'object' && !Array.isArray(v);

/** @param {Record<string, unknown>} schema */
export const nullable = schema => Object.defineProperty({ ...schema }, NULLABLE, { value: true });

/** @param {unknown} v */
const typeOf = v => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
/** @param {string} k */
const bare = k => (k.startsWith('?') ? k.slice(1) : k);

/** @param {Record<string, unknown>} schema @param {unknown} value @param {string} [path] @returns {string[]} */
export function checkFields(schema, value, path = '') {
  if (!isPlain(value)) return [`${path || 'row'}: expected object`];
  const out = /** @type {string[]} */ ([]), names = new Set();
  for (const [k, spec] of Object.entries(schema)) {
    const name = bare(k), at = path ? `${path}.${name}` : name;
    names.add(name);
    if (!Object.hasOwn(value, name)) { if (k === name) out.push(`${at}: missing`); continue; }
    const v = value[name];
    if (typeof spec === 'string') {
      const t = typeOf(v), toks = spec.split('|');
      if (!toks.includes('any') && !toks.includes(t)) out.push(`${at}: expected ${spec}, got ${t}`);
    } else if (v === null && /** @type {Record<symbol, unknown>} */ (spec)[NULLABLE]) continue;
    else out.push(...checkFields(/** @type {Record<string, unknown>} */ (spec), v, at));
  }
  for (const k of Object.keys(value)) if (!names.has(k)) out.push(`${path ? `${path}.${k}` : k}: unexpected field`);
  return out;
}

/** @type {Record<string, unknown>} */
const SAMPLE = { string: 'x', number: 0, boolean: false, object: {}, array: [], null: null, any: null };

/** @param {Record<string, unknown>} schema @returns {Record<string, unknown>} */
export function sampleFields(schema) {
  const out = /** @type {Record<string, unknown>} */ ({});
  for (const [k, spec] of Object.entries(schema)) {
    if (k.startsWith('?')) continue;
    out[k] = typeof spec === 'string' ? SAMPLE[spec.split('|')[0]] : sampleFields(/** @type {Record<string, unknown>} */ (spec));
  }
  return out;
}

/** @param {Record<string, unknown>} schema @param {string} [prefix] @returns {string[]} */
export function schemaPaths(schema, prefix = '') {
  const out = /** @type {string[]} */ ([]);
  for (const [k, spec] of Object.entries(schema)) {
    const p = prefix + bare(k);
    out.push(p);
    if (typeof spec !== 'string') out.push(...schemaPaths(/** @type {Record<string, unknown>} */ (spec), `${p}.`));
  }
  return out;
}
