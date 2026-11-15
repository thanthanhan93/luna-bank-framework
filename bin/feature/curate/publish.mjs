// Bank file writes for curate apply. Temp files and private names live under the run dir
// (gitignored, same filesystem as the bank), so a killed write or a kept conflict copy never
// lands in the bank tree that `git add -A` commits.
import fs from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { join, dirname, basename } from 'node:path';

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
// Where src cannot be linked, src's bytes are copied to a private copy name (copyName) beside src
// (the gitignored run dir, or archive/ where bank check lists a kill leftover; beside dest on EXDEV, so the copy stays on one filesystem)
// and the complete copy is linked onto dest (no overwrite): a crash mid-copy never leaves a truncated dest.
// Only on a filesystem with no hard links at all is the copy renamed onto dest after an existence check:
// Node has no no-replace rename, so that leaves a narrow race against an actor creating dest.
// resume: a copy-mode dest that already holds src's bytes (a rerun after a crash) counts as published.
const NO_LINK = ['EPERM', 'ENOTSUP', 'EXDEV', 'EMLINK'];
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const copyName = destName => `.${destName}.${randomUUID()}.moving`;
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Copy names a killed linkOrCopy left in dir for dest name destName.
export const copyLeftovers = (dir, destName) => {
  const re = new RegExp(`^\\.${escapeRe(destName)}\\.${UUID}\\.moving$`);
  try { return fs.readdirSync(dir).filter(f => re.test(f)); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
};
const eexist = dest => Object.assign(new Error(`EEXIST: file already exists, ${dest}`), { code: 'EEXIST' });
export function linkOrCopy(src, dest, { resume = false } = {}) {
  let linkErr;
  try { fs.linkSync(src, dest); return; } catch (e) { if (!NO_LINK.includes(e.code)) throw e; linkErr = e; }
  const bytes = fs.readFileSync(src);
  const taken = () => fs.existsSync(dest);
  if (taken()) { if (resume && fs.readFileSync(dest).equals(bytes)) return; throw eexist(dest); }
  const tmp = join(dirname(linkErr.code === 'EXDEV' ? dest : src), copyName(basename(dest)));
  try {
    const fd = fs.openSync(tmp, 'wx');
    try { fs.writeFileSync(fd, bytes); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    try { fs.linkSync(tmp, dest); return; } catch (e) { if (!NO_LINK.includes(e.code)) throw e; }
    if (taken()) throw eexist(dest);
    fs.renameSync(tmp, dest);
  } finally { fs.rmSync(tmp, { force: true }); }
}

// Create dest without overwrite: throws EEXIST when another actor created the name after the check.
export function publishNew(dest, content, tmpDir) {
  fs.mkdirSync(dirname(dest), { recursive: true });
  const tmp = tmpFile(tmpDir, content);
  try { linkOrCopy(tmp, dest); } finally { fs.rmSync(tmp, { force: true }); }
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
