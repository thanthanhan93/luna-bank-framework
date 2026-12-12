// Infra: macOS sandbox-exec profile that confines agy file reads and writes to named dirs; agy ignores its own allow rules. Used by: bin/feature/curate/runner.mjs, tools/agy-sandbox/agy-sandbox.mjs.
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { realOrSelf } from './fs.mjs';

export const SANDBOX_EXEC = '/usr/bin/sandbox-exec';

// What agy 1.5.30 needs to start, authenticate and run (source: drop-one probes with the real agy, 2026-12-12; removing any entry fails the run).
/** @param {string} home @returns {{ readSubpaths: string[], readLiterals: string[], writeSubpaths: string[], writeLiterals: string[] }} */
const agyRuntime = home => ({
  readSubpaths: ['/System'],
  readLiterals: ['/', join(home, 'Library', 'Keychains', 'login.keychain-db'), '/dev/null', '/dev/urandom'],
  writeSubpaths: [join(home, '.gemini', 'antigravity-cli'), join(home, '.gemini', 'config')],
  writeLiterals: ['/dev/null'],
});

/** @param {string} p @returns {string} */
const quote = p => `"${p.replace(/[\\"]/g, c => `\\${c}`)}"`;

/** @param {string} kind @param {string[]} paths @returns {string[]} */
const filters = (kind, paths) => [...new Set(paths.map(realOrSelf))].map(p => `(${kind} ${quote(p)})`);

/**
 * SBPL profile: file reads and writes are denied outside the agy runtime set plus the given dirs; file metadata stays readable so path lookups work.
 * @param {{ readDirs?: string[], writeDirs?: string[], home?: string }} opts
 * @returns {string}
 */
export function agySandboxProfile({ readDirs = [], writeDirs = [], home = homedir() }) {
  const rt = agyRuntime(home);
  const writes = [...filters('subpath', [...rt.writeSubpaths, ...writeDirs]), ...filters('literal', rt.writeLiterals)];
  const reads = [...filters('subpath', [...rt.readSubpaths, ...readDirs]), ...filters('literal', rt.readLiterals), ...writes];
  return [
    '(version 1)',
    '(allow default)',
    `(deny file-read* (require-not (require-any ${[...new Set(reads)].join(' ')})))`,
    '(allow file-read-metadata)',
    `(deny file-write* (require-not (require-any ${writes.join(' ')})))`,
  ].join('\n');
}

/**
 * @param {string} bin
 * @param {string[]} argv
 * @param {string} profile
 * @returns {{ cmd: string, args: string[] }}
 */
export const sandboxed = (bin, argv, profile) => ({ cmd: SANDBOX_EXEC, args: ['-p', profile, bin, ...argv] });

/** @param {NodeJS.Platform} [platform] @param {(p: string) => boolean} [exists] @returns {boolean} */
export const sandboxAvailable = (platform = process.platform, exists = existsSync) => platform === 'darwin' && exists(SANDBOX_EXEC);
