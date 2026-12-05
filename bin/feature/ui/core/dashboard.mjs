// Bank UI pure dashboard check and context helpers. Used by: bin/feature/ui/views/dashboard.mjs.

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
