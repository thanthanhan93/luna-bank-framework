// Dependency skill installation feature: downloads, validates, and installs dependency skills.
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEPENDENCY_SKILLS, validateSkillContent, fetchSkill } from '../entity/dependency-skill.mjs';
import { skillsHome } from '../entity/skill.mjs';

function removePathSafe(targetPath) {
  let st;
  try {
    st = lstatSync(targetPath);
  } catch {
    return;
  }
  if (st.isSymbolicLink()) {
    unlinkSync(targetPath);
  } else if (st.isDirectory()) {
    rmSync(targetPath, { recursive: true, force: true });
  } else {
    unlinkSync(targetPath);
  }
}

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
      results.push({
        name,
        status: 'dry',
        source: url,
        overwritten: false,
      });
      continue;
    }

    // Check existing installation
    let st = null;
    try {
      st = lstatSync(skillDir);
    } catch {}

    const existed = Boolean(st);
    let existingValid = false;

    if (existed && !st.isSymbolicLink() && existsSync(skillFile)) {
      try {
        const currentText = readFileSync(skillFile, 'utf8');
        existingValid = validateSkillContent(name, currentText).valid;
      } catch {
        existingValid = false;
      }
    }

    let downloadOk = false;
    let fetchedText = '';
    let failureReason = '';

    try {
      const fetchOpts = {};
      if (fetchFn) fetchOpts.fetchFn = fetchFn;
      if (timeoutMs !== undefined) fetchOpts.timeoutMs = timeoutMs;

      const res = await fetchSkill(url, fetchOpts);
      if (res.ok) {
        const validation = validateSkillContent(name, res.text);
        if (validation.valid) {
          downloadOk = true;
          fetchedText = res.text;
        } else {
          failureReason = `Invalid skill content: ${validation.error}`;
        }
      } else {
        failureReason = res.error || `HTTP ${res.status}`;
      }
    } catch (err) {
      failureReason = err?.message ?? String(err);
    }

    if (downloadOk) {
      // If skillDir was a symlink, unlink the symlink first
      if (st?.isSymbolicLink()) {
        unlinkSync(skillDir);
      } else {
        mkdirSync(skillDir, { recursive: true });
      }

      if (!existsSync(skillDir)) {
        mkdirSync(skillDir, { recursive: true });
      }

      const tmpFile = `${skillFile}.tmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      writeFileSync(tmpFile, fetchedText, 'utf8');
      renameSync(tmpFile, skillFile);

      results.push({
        name,
        status: 'installed',
        source: url,
        overwritten: existed,
      });
    } else {
      if (existingValid) {
        const msg = `Failed to update dependency skill '${name}' from ${url}: ${failureReason}; preserved existing valid version`;
        warnings.push(msg);
        results.push({
          name,
          status: 'preserved',
          source: url,
          overwritten: false,
        });
      } else {
        const msg = `Failed to install dependency skill '${name}' from ${url}: ${failureReason}`;
        errors.push(msg);
        ok = false;
        results.push({
          name,
          status: 'failed',
          source: url,
          overwritten: false,
        });
      }
    }
  }

  return { ok, warnings, errors, results };
}
