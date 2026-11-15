// Bank file writes for curate apply. Temp files and private names live under the run dir
// (gitignored, same filesystem as the bank), so a killed write or a kept conflict copy never
// lands in the bank tree that `git add -A` commits.
import fs from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { join, dirname } from 'node:path';

export const sha256 = buf => createHash('sha256').update(buf).digest('hex');
const fsyncDir = d => { const fd = fs.openSync(d, 'r'); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); } };

function tmpFile(tmpDir, content) {
  fs.mkdirSync(tmpDir, { recursive: true });
  const tmp = join(tmpDir, `.curate-${randomUUID()}.tmp`);
  const fd = fs.openSync(tmp, 'wx');
  try { fs.writeFileSync(fd, content); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  return tmp;
}

// Replace dest with content (an EDIT target: overwriting is the intent).
export function replaceFile(dest, content, tmpDir) {
  fs.mkdirSync(dirname(dest), { recursive: true });
  const tmp = tmpFile(tmpDir, content);
  try { fs.renameSync(tmp, dest); } finally { fs.rmSync(tmp, { force: true }); }
  fsyncDir(dirname(dest));
}

// Give src a second name dest without overwrite: throws EEXIST when dest exists.
// A filesystem without hard links (exFAT, some SMB mounts) is refused, not worked around.
const NO_LINK = ['EPERM', 'ENOTSUP', 'EXDEV', 'EMLINK'];
export function linkNew(src, dest) {
  try { fs.linkSync(src, dest); }
  catch (e) {
    if (!NO_LINK.includes(e.code)) throw e;
    throw Object.assign(new Error(`${e.code}: no hard links from ${src} to ${dest}; the bank needs a filesystem with hard links (APFS, ext4)`, { cause: e }), { code: e.code });
  }
}

// Create dest without overwrite: throws EEXIST when another actor created the name after the check.
export function publishNew(dest, content, tmpDir) {
  fs.mkdirSync(dirname(dest), { recursive: true });
  const tmp = tmpFile(tmpDir, content);
  try { linkNew(tmp, dest); } finally { fs.rmSync(tmp, { force: true }); }
  fsyncDir(dirname(dest));
}

// Take path out of the bank without unlinking a name another actor can write: rename it to priv,
// unlink priv only when its bytes hash to expectedSha, else link it back without overwrite.
// A rerun after a crash resumes from priv. Returns 'removed' | 'gone' | 'changed' (put back)
// | 'conflict' (path re-created meanwhile; priv kept).
export function removeIfSha(path, expectedSha, priv) {
  if (!fs.existsSync(priv)) {
    fs.mkdirSync(dirname(priv), { recursive: true });
    try { fs.renameSync(path, priv); } catch (e) { if (e.code === 'ENOENT') return 'gone'; throw e; }
    fsyncDir(dirname(path));
  }
  if (expectedSha && sha256(fs.readFileSync(priv)) === expectedSha) { fs.unlinkSync(priv); return 'removed'; }
  try { fs.linkSync(priv, path); } catch (e) { if (e.code === 'EEXIST') return 'conflict'; throw e; }
  fs.unlinkSync(priv);
  return 'changed';
}
