// Dependency skill entity: definitions, validation, and upstream fetching for external skills.
import { frontmatterYamlError, parse } from '../infra/frontmatter.mjs';
import { cfg } from '../infra/config.mjs';

export const DEPENDENCY_SKILLS = [
  {
    name: '9router-web-search',
    url: 'https://raw.githubusercontent.com/decolua/9router/refs/heads/master/skills/9router-web-search/SKILL.md',
  },
  {
    name: '9router-web-fetch',
    url: 'https://raw.githubusercontent.com/decolua/9router/refs/heads/master/skills/9router-web-fetch/SKILL.md',
  },
];

/** @param {string} name @param {any} text */
export function validateSkillContent(name, text) {
  if (typeof text !== 'string' || !text.trim()) {
    return { valid: false, error: 'Empty or non-string skill content' };
  }
  const { fm, body } = parse(text);
  if (!fm) {
    return { valid: false, error: 'Missing markdown frontmatter' };
  }
  const yamlError = frontmatterYamlError(text);
  if (yamlError) {
    return { valid: false, error: `Invalid YAML frontmatter: ${yamlError}` };
  }
  if (!fm.name || fm.name !== name) {
    return { valid: false, error: `Skill name '${fm.name}' does not match expected '${name}'` };
  }
  if (!fm.description || typeof fm.description !== 'string' || !fm.description.trim()) {
    return { valid: false, error: 'Missing or empty skill description' };
  }
  if (!body || !body.trim()) {
    return { valid: false, error: 'Empty markdown body' };
  }
  return { valid: true };
}

/** @param {string} url @param {{ timeoutMs?: number, fetchFn?: typeof fetch }} [opts] */
export async function fetchSkill(url, {
  timeoutMs = cfg('timeouts.fetch_skill_ms'),
  fetchFn = globalThis.fetch,
} = {}) {
  let signal;
  try {
    signal = AbortSignal.timeout(timeoutMs);
  } catch {
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(new Error('timeout')), timeoutMs);
    signal = ctrl.signal;
  }
  try {
    const res = await fetchFn(url, { signal });
    if (!res.ok) {
      return { ok: false, status: res.status, error: `HTTP ${res.status} ${res.statusText ?? ''}`.trim() };
    }
    const text = await res.text();
    return { ok: true, text, status: res.status };
  } catch (err) {
    if (signal.aborted) {
      throw err;
    }
    const errObj = /** @type {Error} */ (err);
    return { ok: false, error: errObj?.message ?? String(err) };
  }
}
