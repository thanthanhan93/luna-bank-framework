// Audit combine kinds: how measure rows of one period join into a coarser period or across id suffixes. Used by: audit measures, report, UI.
/**
 * @typedef {{ id?: string, period?: string | null, value?: number | null, n?: number, num?: number, den?: number, samples?: number[], unit?: string, missing?: string[], error?: string, combine?: CombineKind }} MeasureRow
 * @typedef {{ value: number | null, n: number | null, num?: number, den?: number, samples?: number[], period?: string }} Sample
 * @typedef {'sum' | 'mean' | 'max' | 'last' | 'ratio' | 'median'} Agg
 * @typedef {Agg | 'recompute'} CombineKind
 * @typedef {CombineKind | ((suffix: string) => CombineKind)} CombineDecl
 */

export const COMBINE_KINDS = /** @type {const} */ (['sum', 'mean', 'max', 'last', 'ratio', 'median', 'recompute']);

/** @param {unknown} kind @returns {kind is CombineKind} */
export const isCombineKind = (kind) => COMBINE_KINDS.includes(/** @type {never} */ (kind));

/**
 * Resolve a measure's declared combine to the kind of one id suffix; a declaration that gives no known kind is a defect.
 * @param {unknown} decl a kind, or a function of the id suffix ('' for the bare id) returning one
 * @param {string} suffix
 * @returns {CombineKind}
 */
export function combineKindOf(decl, suffix = '') {
  const kind = typeof decl === 'function' ? decl(suffix) : decl;
  if (!isCombineKind(kind)) throw new Error(`combine must be one of ${COMBINE_KINDS.join(', ')}, got ${String(kind)} for suffix '${suffix}'`);
  return kind;
}

/**
 * The one combine kind of a series built from these rows; a row without a kind is a defect, and a mix resolves to recompute only when one of the kinds is recompute.
 * @param {Array<{ id?: string, combine?: unknown }>} rows
 * @returns {CombineKind}
 */
export function commonCombineKind(rows) {
  /** @type {Set<CombineKind>} */
  const kinds = new Set();
  for (const r of rows) {
    if (!isCombineKind(r.combine)) throw new Error(`audit row ${r.id ?? '?'} has no combine kind`);
    kinds.add(r.combine);
  }
  if (kinds.size === 1) return [...kinds][0];
  if (kinds.has('recompute')) return 'recompute';
  if (!kinds.size) return 'recompute';
  throw new Error(`audit rows of one series mix combine kinds: ${[...kinds].join(', ')}`);
}

/** @param {MeasureRow} row @returns {Sample} */
export function sampleOf(row) {
  const value = row.value == null || !Number.isFinite(Number(row.value)) ? null : Number(row.value);
  const n = typeof row.n === 'number' && Number.isFinite(row.n) ? row.n : null;
  /** @type {Sample} */
  const out = { value, n };
  if (Number.isFinite(row.num) && Number.isFinite(row.den)) { out.num = row.num; out.den = row.den; }
  if (Array.isArray(row.samples)) out.samples = row.samples.filter(Number.isFinite);
  return out;
}

/** @param {number[]} xs */
function medianOf(xs) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Combine samples of one bucket: sum, max, last (the value of the latest period, for snapshots), n-weighted mean (n is the denominator), ratio (sum num / sum den), median of raw samples, or recompute.
 * Ratio and median results keep their parts so a coarser period combines the parts, not the combined values.
 * Recompute has no combination: one sample passes through, two or more give no value.
 * @param {Sample[]} items
 * @param {CombineKind} kind
 * @returns {Sample}
 */
export function combineSamples(items, kind) {
  let totalN = 0;
  let hasN = false;
  for (const it of items) if (it.n != null) { totalN += it.n; hasN = true; }
  const n = hasN ? totalN : null;
  if (kind === 'recompute') return items.length === 1 ? { value: items[0].value, n: items[0].n } : { value: null, n };
  if (kind === 'ratio') {
    let num = 0;
    let den = 0;
    for (const it of items) if (it.num != null && it.den != null) { num += it.num; den += it.den; }
    return { value: den > 0 ? num / den : null, n, num, den };
  }
  if (kind === 'median') {
    const samples = items.flatMap((it) => it.samples ?? []);
    return { value: medianOf(samples), n, samples };
  }
  const known = /** @type {Array<{ value: number, n: number | null, period?: string }>} */ (items.filter((it) => it.value != null));
  if (kind === 'max') {
    let mx = -Infinity;
    for (const it of known) if (it.value > mx) mx = it.value;
    return { value: mx === -Infinity ? null : mx, n };
  }
  if (kind === 'last') {
    let at = null;
    for (const it of known) if (at === null || (it.period ?? '') >= (at.period ?? '')) at = it;
    return { value: at === null ? null : at.value, n };
  }
  if (kind === 'sum') return { value: known.length ? known.reduce((a, it) => a + it.value, 0) : null, n };
  let wSum = 0;
  let wTotal = 0;
  for (const it of known) {
    const w = it.n != null && it.n > 0 ? it.n : 1;
    wSum += it.value * w;
    wTotal += w;
  }
  return { value: wTotal > 0 ? wSum / wTotal : null, n };
}
