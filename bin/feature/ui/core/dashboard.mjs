// Bank UI pure dashboard check, context, and freshness helpers. Used by: bin/feature/ui/views/dashboard.mjs, bin/feature/ui/main.mjs.
import { formatAge } from './time.mjs';

/**
 * @typedef {{
 *   glossary: number,
 *   protocol: number,
 *   globalRules: number,
 *   globalSkills: number,
 * }} SharedSizes
 * @typedef {{ rules: number, index: number, skills: number }} SwitchParts
 * @typedef {{
 *   scope: string,
 *   rules: number,
 *   index: number,
 *   lines: number,
 *   skills: number,
 *   parts: SwitchParts,
 *   session: number,
 * }} CheckSize
 * @typedef {{
 *   bad: string[],
 *   warn: string[],
 *   sizes: CheckSize[],
 *   shared: SharedSizes,
 *   scope: string,
 * }} CheckData
 * @typedef {{
 *   switchable: Array<keyof SwitchParts>,
 *   off: string[],
 *   subagent: { switchable: Array<'rules' | 'skills'>, off: string[] },
 *   shared: SharedSizes,
 * }} ContextData
 * @typedef {{
 *   key: string,
 *   label: string,
 *   group: 'always',
 *   src: keyof SharedSizes,
 *   css: string,
 * }} AlwaysPart
 * @typedef {{
 *   key: keyof SwitchParts,
 *   label: string,
 *   group: 'switch',
 *   css: string,
 * }} SwitchPart
 * @typedef {AlwaysPart | SwitchPart} DashPart
 */

/**
 * @param {number} n
 * @returns {string}
 */
export const fmt = (n) => n.toLocaleString('en-US');

export const CTX_LIMIT = 45000;

/** @type {Record<keyof SwitchParts, string>} */
export const CTX_SUB = {
  rules: 'project rules',
  index: 'knowledge note summaries',
  skills: 'project skill index',
};

/** @type {readonly DashPart[]} */
export const PARTS = [
  { key: 'protocol', label: 'protocol', group: 'always', src: 'protocol', css: '--part-protocol' },
  { key: 'glossary', label: 'glossary', group: 'always', src: 'glossary', css: '--part-glossary' },
  { key: 'globalRules', label: 'global rules', group: 'always', src: 'globalRules', css: '--part-global-rules' },
  { key: 'globalSkills', label: 'global skills', group: 'always', src: 'globalSkills', css: '--part-global-skills' },
  { key: 'rules', label: 'rules', group: 'switch', css: '--part-rules' },
  { key: 'index', label: 'index', group: 'switch', css: '--part-index' },
  { key: 'skills', label: 'skills', group: 'switch', css: '--part-skills' },
];

/**
 * @param {DashPart} p
 * @param {SharedSizes} sh
 * @param {CheckSize} z
 * @returns {number}
 */
export const partChars = (p, sh, z) => (p.group === 'always' ? sh[p.src] : z.parts[p.key]) ?? 0;

/**
 * @param {CheckData} c
 * @param {string} scope
 * @returns {CheckSize | undefined}
 */
export const scopeRow = (c, scope) => c.sizes.find((r) => r.scope === scope);

/**
 * @param {readonly DashPart[]} list
 * @param {SharedSizes} sh
 * @param {CheckSize} z
 * @returns {number}
 */
export const sumParts = (list, sh, z) => list.reduce((n, p) => n + partChars(p, sh, z), 0);

/**
 * @typedef {{ lastAt: number | null, periodMs: number, running?: boolean }} FreshnessEntry
 * @typedef {{ snapshot: FreshnessEntry, curate: FreshnessEntry }} FreshnessPayload
 * @typedef {{ lastAt: number | null, ageMs: number | null, periodMs: number, running: boolean, stale: boolean, label: string }} FreshnessItemState
 * @typedef {{ snapshot: FreshnessItemState, curate: FreshnessItemState, staleKinds: Array<'snapshot' | 'curate'> }} FreshnessViewState
 */

/**
 * @param {FreshnessEntry | null | undefined} entry
 * @param {number} now
 * @returns {FreshnessItemState}
 */
function itemFreshness(entry, now) {
  const lastAt = typeof entry?.lastAt === 'number' && Number.isFinite(entry.lastAt) ? entry.lastAt : null;
  const periodMs = typeof entry?.periodMs === 'number' && entry.periodMs > 0 ? entry.periodMs : 86400000;
  const running = !!entry?.running;
  const ageMs = lastAt === null ? null : Math.max(0, now - lastAt);
  const stale = !running && (ageMs === null || ageMs > periodMs);
  const label = running ? 'running' : (ageMs === null ? 'never' : `${formatAge(ageMs)} ago`);
  return { lastAt, ageMs, periodMs, running, stale, label };
}

/**
 * @param {FreshnessPayload | null | undefined} freshness
 * @param {number} [now]
 * @returns {FreshnessViewState | null}
 */
export function freshnessState(freshness, now = Date.now()) {
  if (!freshness || typeof freshness !== 'object') return null;
  const snapshot = itemFreshness(freshness.snapshot, now);
  const curate = itemFreshness(freshness.curate, now);
  /** @type {Array<'snapshot' | 'curate'>} */
  const staleKinds = [];
  if (snapshot.stale) staleKinds.push('snapshot');
  if (curate.stale) staleKinds.push('curate');
  return { snapshot, curate, staleKinds };
}

/**
 * @param {FreshnessViewState | null} state
 * @returns {string}
 */
export function freshnessChipText(state) {
  if (!state) return 'snap — · curate —';
  const s = `${state.snapshot.stale ? '⚠ ' : ''}snap ${state.snapshot.label}`;
  const c = `${state.curate.stale ? '⚠ ' : ''}curate ${state.curate.label}`;
  return `${s} · ${c}`;
}

/**
 * @param {FreshnessViewState | null} state
 * @returns {Array<{ kind: 'snapshot' | 'curate', text: string, command: string }>}
 */
export function needsYouLines(state) {
  if (!state) return [];
  /** @type {Array<{ kind: 'snapshot' | 'curate', text: string, command: string }>} */
  const out = [];
  if (state.snapshot.stale) {
    const text = state.snapshot.ageMs === null
      ? 'Audit snapshot has never run'
      : `Audit snapshot is ${formatAge(state.snapshot.ageMs)} old (period ${formatAge(state.snapshot.periodMs)})`;
    out.push({ kind: 'snapshot', text, command: 'bank audit snapshot --due' });
  }
  if (state.curate.stale) {
    const text = state.curate.ageMs === null
      ? 'Background curate has never run'
      : `Background curate is ${formatAge(state.curate.ageMs)} old (period ${formatAge(state.curate.periodMs)})`;
    out.push({ kind: 'curate', text, command: 'bank curate-bg' });
  }
  return out;
}
