// Feature: `bank guard edit`: rewrites one live guard from a declaration file under the add gate. Used by: bin/cmd/guard.mjs (lazy).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { readGuards, GUARD_FILE } from '../entity/guard.mjs';
import { readRemoved } from '../entity/guard-removed.mjs';
import { declProblems, writeGuard, storedParts, readDeclFile, guardText } from '../entity/guard-write.mjs';

const USAGE = 'bank: guard edit: usage: edit <id> --file <decl.json>';
const list = v => v == null || v === '' ? [] : [].concat(v).map(String);
const eff = v => Array.isArray(v) ? `[${list(v).join(', ')}]` : String(v ?? '');

export async function main(args, ctx) {
  const bank = ctx?.bank ?? BANK;
  const [id, ...rest] = args;
  const fi = rest.indexOf('--file');
  const file = fi < 0 ? '' : rest[fi + 1] ?? '';
  if (!id || id.startsWith('-') || !file || file.startsWith('--')) { console.error(USAGE); return 2; }
  const fail = msg => { console.error(`bank: guard edit: ${msg}`); return 2; };

  const cur = readGuards(bank).find(g => g.id === id);
  if (!cur) {
    return readRemoved(bank).some(r => r.id === id)
      ? fail(`${id} was removed; use bank guard add --restore`)
      : fail(`no guard '${id}'`);
  }
  const read = readDeclFile(file, { edit: true });
  if (read.error) return fail(read.error);
  const { decl } = read;
  if (decl.id !== id) return fail(`decl.id does not match the argument '${id}'`);
  if (decl.fm?.id !== id) return fail(`fm.id does not match the argument '${id}'`);
  if (decl.scope !== cur.scope) return fail(`scope ${decl.scope} differs from the stored scope ${cur.scope}; a scope move is remove plus add`);

  const stored = storedParts(cur.dir);
  const fm = { ...decl.fm };
  if (fm.created === undefined && cur.fm?.created !== undefined) fm.created = cur.fm.created;
  const merged = {
    ...decl,
    fm,
    fixtures: decl.fixtures ?? stored.fixtures,
    check: decl.check === undefined ? stored.check : (decl.check ?? undefined),
  };
  const { bad, warn } = declProblems(merged);
  if (bad.length) { for (const b of bad) console.error(`bank: guard edit: ${b}`); return 2; }
  for (const w of warn) console.log(`warn: ${w}`);

  const storedText = readFileSync(join(cur.dir, GUARD_FILE), 'utf8');
  if (guardText(merged) === storedText && (merged.check ?? '') === (stored.check ?? '') && JSON.stringify(merged.fixtures) === JSON.stringify(stored.fixtures)) {
    console.log(`unchanged ${cur.scope}/${id} ${cur.version}`);
    return 0;
  }

  try {
    const { runFixtures } = await import('./guard-check.mjs'); // lazy: a hot command must not reach a cold feature statically
    const { verifyOf } = await import('./guard-add.mjs');
    const { version } = await writeGuard(merged, { bank, exclusive: false, verify: verifyOf(runFixtures) });
    console.log(`edited ${cur.scope}/${id} ${cur.version} -> ${version}`);
    if (JSON.stringify(list(cur.fm?.effect)) !== JSON.stringify(list(merged.fm.effect))) console.log(`effect: ${eff(cur.fm?.effect)} -> ${eff(merged.fm.effect)}`);
    if (version === cur.version) console.log('version unchanged (check.mjs or fixtures only)');
    return 0;
  } catch (e) {
    if (e?.code === 'ENOENT') return fail('guard disappeared during edit');
    if (e?.code === 'EVERIFY') { for (const p of e.problems) console.error(`bank: guard edit: ${p}`); return 2; }
    console.error(`bank: guard edit: write failed: ${e?.code || e?.message}`);
    return 1;
  }
}
