// Test helper: stamps hand-built audit rows with the combine kind their measure declares. Used by: UI audit tests.
import { MEASURES } from '../../audit/measures.mjs';
import { combineKindOf } from '../../../entity/audit-combine.mjs';
import { splitPeriodId } from '../../../entity/period.mjs';

const DECLS = new Map(await Promise.all(MEASURES.map(async (m) => /** @type {[string, import('../../../entity/audit-combine.mjs').CombineDecl]} */ ([m.name, (await m.load()).default.combine]))));
const NAMES = [...DECLS.keys()].sort((a, b) => b.length - a.length);

/** @param {string} id @returns {import('../../../entity/audit-combine.mjs').CombineKind} */
export function declaredKind(id) {
  const split = splitPeriodId(id);
  const bare = split ? (split.rest ? `${split.base}.${split.rest}` : split.base) : id;
  const name = NAMES.find((n) => bare === n || bare.startsWith(`${n}.`));
  if (!name) throw new Error(`no measure declares row id ${id}`);
  return combineKindOf(/** @type {never} */ (DECLS.get(name)), bare === name ? '' : bare.slice(name.length + 1));
}

/** @template {{ id?: string }} R @param {R[]} rows @returns {Array<R & { combine: import('../../../entity/audit-combine.mjs').CombineKind }>} */
export const withKinds = (rows) => rows.map((r) => ({ ...r, combine: declaredKind(String(r.id)) }));
