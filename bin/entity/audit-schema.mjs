// Schema language for audit history rows: the one owner of how a kind declares and checks its fields (see bin/entity/audit-kinds.mjs).
// A schema is { field: FieldSpec }. FieldSpec is a '|'-joined string of tokens (string number boolean object array null any) or a nested schema. A key starting `?` is optional.
const NULLABLE = Symbol('nullable');
const isPlain = v => v !== null && typeof v === 'object' && !Array.isArray(v);

export const nullable = schema => Object.defineProperty({ ...schema }, NULLABLE, { value: true });

const typeOf = v => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
const bare = k => (k.startsWith('?') ? k.slice(1) : k);

export function checkFields(schema, value, path = '') {
  if (!isPlain(value)) return [`${path || 'row'}: expected object`];
  const out = [], names = new Set();
  for (const [k, spec] of Object.entries(schema)) {
    const name = bare(k), at = path ? `${path}.${name}` : name;
    names.add(name);
    if (!Object.hasOwn(value, name)) { if (k === name) out.push(`${at}: missing`); continue; }
    const v = value[name];
    if (typeof spec === 'string') {
      const t = typeOf(v), toks = spec.split('|');
      if (!toks.includes('any') && !toks.includes(t)) out.push(`${at}: expected ${spec}, got ${t}`);
    } else if (v === null && spec[NULLABLE]) continue;
    else out.push(...checkFields(spec, v, at));
  }
  for (const k of Object.keys(value)) if (!names.has(k)) out.push(`${path ? `${path}.${k}` : k}: unexpected field`);
  return out;
}

const SAMPLE = { string: 'x', number: 0, boolean: false, object: {}, array: [], null: null, any: null };

export function sampleFields(schema) {
  const out = {};
  for (const [k, spec] of Object.entries(schema)) {
    if (k.startsWith('?')) continue;
    out[k] = typeof spec === 'string' ? SAMPLE[spec.split('|')[0]] : sampleFields(spec);
  }
  return out;
}

export function schemaPaths(schema, prefix = '') {
  const out = [];
  for (const [k, spec] of Object.entries(schema)) {
    const p = prefix + bare(k);
    out.push(p);
    if (typeof spec !== 'string') out.push(...schemaPaths(spec, `${p}.`));
  }
  return out;
}
