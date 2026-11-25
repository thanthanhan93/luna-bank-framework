// Collect runner: calls each collector `{kind, collect(ctx) -> rows}` of COLLECTORS; a collector that throws is reported in `failed` and the others still run.
import { COLLECTORS } from './collectors.mjs';

export async function collectRows(ctx, list = COLLECTORS) {
  const rows = [], failed = [];
  for (const { name, load } of list) {
    try { rows.push(...(await (await load()).default.collect(ctx))); }
    catch (e) { failed.push({ id: name, error: e.message }); }
  }
  return { rows, failed };
}
