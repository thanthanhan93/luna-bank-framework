// Downloads, validates and installs dependency skills into the bank. Used by: bin/feature/setup/setup.mjs.
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEPENDENCY_SKILLS, validateSkillContent, fetchSkill } from '../../entity/dependency-skill.mjs';
import { skillsHome } from '../../entity/skill.mjs';

/** @param {string} name @param {string} status @param {string} source @param {boolean} [overwritten] */
const entry = (name, status, source, overwritten = false) => ({ name, status, source, overwritten });

/** @param {string} name @param {string} skillDir @param {string} skillFile */
function inspectExisting(name, skillDir, skillFile) {
  let st = null;
  try {
    st = lstatSync(skillDir);
  } catch {}
  let existingValid = false;
  if (st && !st.isSymbolicLink() && existsSync(skillFile)) {
    try {
      existingValid = validateSkillContent(name, readFileSync(skillFile, 'utf8')).valid;
    } catch {
      existingValid = false;
    }
  }
  return { st, existed: Boolean(st), existingValid };
}

/**
 * @param {{ name: string, url: string }} dep
 * @param {typeof fetch | undefined} fetchFn
 * @param {number | undefined} timeoutMs
 * @returns {Promise<{ ok: true, text: string } | { ok: false, reason: string }>}
 */
async function download({ name, url }, fetchFn, timeoutMs) {
  try {
    /** @type {{ fetchFn?: typeof fetch, timeoutMs?: number }} */
    const fetchOpts = {};
    if (fetchFn) fetchOpts.fetchFn = fetchFn;
    if (timeoutMs !== undefined) fetchOpts.timeoutMs = timeoutMs;
    const res = await fetchSkill(url, fetchOpts);
    if (!res.ok) return { ok: false, reason: res.error || `HTTP ${res.status}` };
    const validation = validateSkillContent(name, res.text);
    if (!validation.valid) return { ok: false, reason: `Invalid skill content: ${validation.error}` };
    return { ok: true, text: /** @type {string} */ (res.text) };
  } catch (err) {
    return { ok: false, reason: /** @type {Error} */ (err)?.message ?? String(err) };
  }
}

/** @param {import('node:fs').Stats | null} st @param {string} skillDir @param {string} skillFile @param {string} text */
function writeSkill(st, skillDir, skillFile, text) {
  if (st?.isSymbolicLink()) unlinkSync(skillDir);
  mkdirSync(skillDir, { recursive: true });
  const tmpFile = `${skillFile}.tmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  writeFileSync(tmpFile, text, 'utf8');
  renameSync(tmpFile, skillFile);
}

/** @param {{ destDir?: string, dryRun?: boolean, fetchFn?: typeof fetch, dependencies?: typeof DEPENDENCY_SKILLS, timeoutMs?: number }} [opts] */
export async function installDependencySkills({
  destDir = skillsHome(),
  dryRun = false,
  fetchFn,
  dependencies = DEPENDENCY_SKILLS,
  timeoutMs,
} = {}) {
  let ok = true;
  const warnings = [];
  const errors = [];
  const results = [];

  for (const dep of dependencies) {
    const { name, url } = dep;
    const skillDir = join(destDir, name);
    const skillFile = join(skillDir, 'SKILL.md');

    if (dryRun) {
      results.push(entry(name, 'dry', url));
      continue;
    }

    const { st, existed, existingValid } = inspectExisting(name, skillDir, skillFile);
    if (st && !st.isDirectory() && !st.isSymbolicLink()) {
      ok = false;
      results.push(entry(name, 'conflict', url));
      continue;
    }

    const got = await download(dep, fetchFn, timeoutMs);
    if (got.ok) {
      writeSkill(st, skillDir, skillFile, got.text);
      results.push(entry(name, 'installed', url, existed));
    } else if (existingValid) {
      warnings.push(`Failed to update dependency skill '${name}' from ${url}: ${/** @type {{ ok: false, reason: string }} */ (got).reason}; preserved existing valid version`);
      results.push(entry(name, 'preserved', url));
    } else {
      errors.push(`Failed to install dependency skill '${name}' from ${url}: ${/** @type {{ ok: false, reason: string }} */ (got).reason}`);
      ok = false;
      results.push(entry(name, 'failed', url));
    }
  }

  return { ok, warnings, errors, results };
}
