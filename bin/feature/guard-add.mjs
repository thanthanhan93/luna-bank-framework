// Feature: `bank guard add`: validates a declaration file and writes the guard folder. Used by: bin/cmd/guard.mjs (lazy).
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { readGuards } from '../entity/guard.mjs';
import { readRemoved } from '../entity/guard-removed.mjs';
import { declProblems, writeGuard, gateOf, readDeclFile } from '../entity/guard-write.mjs';
import { list } from '../entity/guard-lint.mjs';

// Verify gate: fixtures first; then a fix guard's effect runs once in a fresh temp dir and must not fail.
export const verifyOf = runFixtures => async guard => {
  const problems = await gateOf(runFixtures)(guard);
  if (problems.length || !list(guard.fm?.effect).includes('fix')) return problems;
  const dir = mkdtempSync(join(tmpdir(), 'bank-guard-fix-'));
  try {
    const { default: perform } = await import('./guard-effect-fix.mjs'); // lazy: a hot command must not reach a cold feature statically
    const own = guard.fm.paths == null || guard.fm.paths === '' ? [] : [].concat(guard.fm.paths).map(String);
    const r = await perform({ command: guard.fm.command, paths: own.length ? own : ['.'] }, { cwd: dir });
    return r.result === 'failed' ? [`effect fix failed in a temporary directory: ${r.detail}`] : [];
  } catch (e) {
    return [`effect fix failed in a temporary directory: ${e?.message ?? e}`];
  } finally { rmSync(dir, { recursive: true, force: true }); }
};

const USAGE = 'bank: guard add: usage: add --file <decl.json> [--restore] [--import]';

export async function main(args, ctx) {
  const bank = ctx?.bank ?? BANK;
  if (!existsSync(bank)) { console.error(`bank: guard add: no bank at ${bank}`); return 2; }
  const flag = k => { const i = args.indexOf(k); return i < 0 ? '' : args[i + 1] ?? ''; };
  const file = flag('--file');
  if (!file || file.startsWith('--') || args.some((a, i) => a.startsWith('--') && !['--file', '--restore', '--import'].includes(a) && args[i - 1] !== '--file')) { console.error(USAGE); return 2; }
  const restore = args.includes('--restore'), imp = args.includes('--import');
  const fail = msg => { console.error(`bank: guard add: ${msg}`); return 2; };
  const read = readDeclFile(file);
  if (read.error) return fail(read.error);
  const { decl } = read;
  if (imp && (typeof decl.registration !== 'string' || !decl.registration.trim())) return fail('--import needs a registration in the declaration (the old hook entry to delete by hand)');
  const { bad, warn } = declProblems(decl);
  if (bad.length) { for (const b of bad) console.error(`bank: guard add: ${b}`); return 2; }
  for (const w of warn) console.log(`warn: ${w}`);
  const live = readGuards(bank).some(g => g.id === decl.id);
  if (!live) {
    const rec = readRemoved(bank).find(r => r.id === decl.id);
    if (rec && !restore) {
      const last = rec.removed.at(-1);
      return fail(`${decl.id} was removed${last ? ` on ${last.date} (${last.class}): ${last.reason}` : ''}; add --restore to add it back`);
    }
    if (restore && !rec) return fail(`--restore: no removal record for ${decl.id}`);
  }
  try {
    const { runFixtures } = await import('./guard-check.mjs'); // lazy: a hot command must not reach a cold feature statically
    const { version } = await writeGuard(decl, { bank, exclusive: true, verify: verifyOf(runFixtures) });
    console.log(`added ${decl.scope}/${decl.id} ${version}`);
    if (imp) console.log(`delete this registration by hand: ${decl.registration}`);
    return 0;
  } catch (e) {
    if (e?.code === 'EEXIST') return fail(`${decl.id} exists; use bank guard edit`);
    if (e?.code === 'EVERIFY') { for (const p of e.problems) console.error(`bank: guard add: ${p}`); return 2; }
    console.error(`bank: guard add: write failed: ${e?.code || e?.message}`);
    return 1;
  }
}
