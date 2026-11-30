// Bank file writes for curate apply. Temp files and private names live under the run dir
import fs from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { join, dirname } from 'node:path';

/** @param {string | Buffer} buf */
export const sha256 = buf => createHash('sha256').update(buf).digest('hex');
/** @param {string} d */
const fsyncDir = d => { const fd = fs.openSync(d, 'r'); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); } };

/**
 * @param {string} tmpDir
 * @param {string | Buffer} content
 */
function tmpFile(tmpDir, content) {
  fs.mkdirSync(tmpDir, { recursive: true });
  const tmp = join(tmpDir, `.curate-${randomUUID()}.tmp`);
  const fd = fs.openSync(tmp, 'wx');
  try { fs.writeFileSync(fd, content); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  return tmp;
}

/**
 * @param {string} dest
 * @param {string | Buffer} content
 * @param {string} tmpDir
 */
export function replaceFile(dest, content, tmpDir) {
  fs.mkdirSync(dirname(dest), { recursive: true });
  const tmp = tmpFile(tmpDir, content);
  try { fs.renameSync(tmp, dest); } finally { fs.rmSync(tmp, { force: true }); }
  fsyncDir(dirname(dest));
}

const NO_LINK = ['EPERM', 'ENOTSUP', 'EXDEV', 'EMLINK'];
/**
 * @param {string} src
 * @param {string} dest
 */
export function linkNew(src, dest) {
  try { fs.linkSync(src, dest); }
  catch (e) {
    const err = /** @type {NodeJS.ErrnoException} */ (e);
    if (!NO_LINK.includes(/** @type {string} */ (err.code))) throw e;
    throw Object.assign(new Error(`${err.code}: no hard links from ${src} to ${dest}; the bank needs a filesystem with hard links (APFS, ext4)`, { cause: e }), { code: err.code });
  }
}

/**
 * @param {string} dest
 * @param {string | Buffer} content
 * @param {string} tmpDir
 */
export function publishNew(dest, content, tmpDir) {
  fs.mkdirSync(dirname(dest), { recursive: true });
  const tmp = tmpFile(tmpDir, content);
  try { linkNew(tmp, dest); } finally { fs.rmSync(tmp, { force: true }); }
  fsyncDir(dirname(dest));
}

/**
 * @param {string} path
 * @param {string | null | undefined} expectedSha
 * @param {string} priv
 */
export function removeIfSha(path, expectedSha, priv) {
  if (!fs.existsSync(priv)) {
    fs.mkdirSync(dirname(priv), { recursive: true });
    try { fs.renameSync(path, priv); } catch (e) { if (/** @type {NodeJS.ErrnoException} */ (e).code === 'ENOENT') return 'gone'; throw e; }
    fsyncDir(dirname(path));
  }
  if (expectedSha && sha256(fs.readFileSync(priv)) === expectedSha) { fs.unlinkSync(priv); return 'removed'; }
  try { fs.linkSync(priv, path); } catch (e) { if (/** @type {NodeJS.ErrnoException} */ (e).code === 'EEXIST') return 'conflict'; throw e; }
  fs.unlinkSync(priv);
  return 'changed';
}
