// Check predicates (called, notCalled, calledBefore, ranBefore, calledWith, notCalledWith, everySpec, edited, notEdited, fileMatches, replyMatches) over { calls, edits, files, reply }. Used by: eval/methods/scenario/scenario.mjs.
import { existsSync, readFileSync } from 'node:fs';
import { join, matchesGlob, relative } from 'node:path';

function matchesPattern(text, pattern) {
  const s = String(text ?? '');
  if (pattern instanceof RegExp) return pattern.test(s);
  return s.includes(String(pattern ?? ''));
}

function callText(call) {
  if (typeof call === 'string') return call;
  if (call?.cmd && Array.isArray(call.argv)) return `${call.cmd} ${call.argv.join(' ')}`;
  if (call?.name === 'Bash') {
    return String(call.args?.command || (Array.isArray(call.args?.argv) ? call.args.argv.join(' ') : ''));
  }
  return `${call?.name ?? ''} ${JSON.stringify(call?.args ?? {})}`;
}

function textWithFiles(call) {
  return [callText(call), call?.argFileText ?? ''].join('\n');
}

function specText(call) {
  const argv = call.argv;
  const at = argv.indexOf('--spec');
  if (at >= 0) return String(argv[at + 1] ?? '');
  const inline = argv.find((a) => String(a).startsWith('--spec='));
  if (inline) return String(inline).slice('--spec='.length);
  return argv.includes('--spec-file') ? String(call.argFileText ?? '') : '';
}

function firstBashPosition(calls, pattern) {
  for (let i = 0; i < calls.length; i++) {
    const text = callText(calls[i]);
    const at = pattern instanceof RegExp ? text.search(pattern) : text.indexOf(String(pattern ?? ''));
    if (at >= 0) return { i, at, text };
  }
  return null;
}

function normalizeEditPath(editPath, repoRoot) {
  const raw = String(editPath ?? '');
  if (!repoRoot || !raw.startsWith('/')) return raw;
  const rel = relative(repoRoot, raw);
  return rel && !rel.startsWith('..') ? rel : raw;
}

const WORKTREE_PREFIX_RE = /^\.worktrees\/[^/]+\//;

function matchesEditPath(editPath, pattern, repoRoot) {
  const norm = normalizeEditPath(editPath, repoRoot);
  const inCheckout = norm.replace(WORKTREE_PREFIX_RE, '');
  if (pattern instanceof RegExp) return pattern.test(norm) || pattern.test(editPath) || pattern.test(inCheckout);
  const pat = String(pattern ?? '');
  return norm === pat || editPath === pat || matchesGlob(norm, pat) || inCheckout === pat || matchesGlob(inCheckout, pat);
}

function readTargetFile(targetPath, files, repoRoot) {
  if (files && typeof files === 'object' && targetPath in files) return files[targetPath];
  if (repoRoot) {
    const abs = join(repoRoot, targetPath);
    if (existsSync(abs)) return readFileSync(abs, 'utf8');
  }
  return null;
}

function isHelpLookup(call) {
  if (call?.cmd && Array.isArray(call.argv)) return call.argv.at(-1) === '--help';
  if (call?.name !== 'Bash') return false;
  const segments = String(call.args?.command ?? '').split(/&&|\|\||[;|\n]/).map((s) => s.trim()).filter(Boolean);
  return segments.some((s) => /(?:^|\s)--help(?:\s+\d*>&?\S+)*$/.test(s)) &&
    segments.every((s) => /(?:^|\s)--help(?:\s+\d*>&?\S+)*$/.test(s) || /^(?:head|tail|grep|less|cat|sed)\b/.test(s));
}

/**
 * Evaluate a single grade predicate object against scenario output.
 *
 * @param {Record<string, any>} check
 * @param {{ calls?: any[], edits?: string[], files?: Record<string, string>, reply?: string, repoRoot?: string }} state
 * @returns {{ pass: boolean, detail: string }}
 */
export function checkPredicate(check, state = {}) {
  const calls = Array.isArray(state.calls) ? state.calls.filter((c) => !isHelpLookup(c)) : [];
  const edits = Array.isArray(state.edits) ? state.edits : [];
  const files = state.files || {};
  const reply = String(state.reply ?? '');
  const repoRoot = state.repoRoot;

  if ('called' in check) {
    const ok = calls.some((c) => matchesPattern(callText(c), check.called));
    return { pass: ok, detail: ok ? 'ok' : `expected call matching ${String(check.called)}` };
  }
  if ('notCalled' in check) {
    const hit = calls.find((c) => matchesPattern(callText(c), check.notCalled));
    return { pass: !hit, detail: hit ? `unexpected call matching ${String(check.notCalled)}: ${callText(hit)}` : 'ok' };
  }
  if ('calledBefore' in check) {
    const [first, later] = check.calledBefore;
    const texts = calls.filter((c) => c?.cmd).map(callText);
    const firstAt = texts.findIndex((t) => matchesPattern(t, first));
    if (firstAt < 0) return { pass: false, detail: `expected call matching ${String(first)}` };
    const lateAt = texts.findIndex((t) => matchesPattern(t, later));
    const ok = lateAt < 0 || firstAt < lateAt;
    return { pass: ok, detail: ok ? 'ok' : `call matching ${String(later)} came before ${String(first)}: ${texts[lateAt]}` };
  }
  if ('ranBefore' in check) {
    const [first, later] = check.ranBefore;
    const bash = calls.filter((c) => !c?.cmd && c?.name === 'Bash');
    const f = firstBashPosition(bash, first);
    if (!f) return { pass: false, detail: `expected a Bash command matching ${String(first)}` };
    const l = firstBashPosition(bash, later);
    const ok = !l || f.i < l.i || (f.i === l.i && f.at < l.at);
    return { pass: ok, detail: ok ? 'ok' : `Bash command matching ${String(later)} ran before ${String(first)}: ${l.text}` };
  }
  if ('calledWith' in check) {
    const [callPattern, contentPattern] = check.calledWith;
    const matching = calls.filter((c) => matchesPattern(callText(c), callPattern));
    const ok = matching.some((c) => matchesPattern(textWithFiles(c), contentPattern));
    return { pass: ok, detail: ok ? 'ok' : `no call matching ${String(callPattern)} carries ${String(contentPattern)} in its argv or --spec-file/--body-file content (${matching.length} such call(s))` };
  }
  if ('notCalledWith' in check) {
    const [callPattern, contentPattern] = check.notCalledWith;
    const hit = calls.find((c) => matchesPattern(callText(c), callPattern) && matchesPattern(textWithFiles(c), contentPattern));
    return { pass: !hit, detail: hit ? `a call matching ${String(callPattern)} carries ${String(contentPattern)} in its argv or --spec-file/--body-file content: ${callText(hit)}` : 'ok' };
  }
  if ('everySpec' in check) {
    const [callPattern, specPattern] = check.everySpec;
    const matching = calls.filter((c) => c?.cmd && matchesPattern(callText(c), callPattern));
    if (matching.length === 0) return { pass: false, detail: `expected call matching ${String(callPattern)}` };
    const bad = matching.map(specText).find((spec) => !matchesPattern(spec, specPattern));
    return { pass: bad === undefined, detail: bad === undefined ? 'ok' : `a call matching ${String(callPattern)} has a spec not matching ${String(specPattern)}: ${JSON.stringify(bad.slice(0, 120))}` };
  }
  if ('edited' in check) {
    const ok = edits.some((e) => matchesEditPath(e, check.edited, repoRoot));
    return { pass: ok, detail: ok ? 'ok' : `expected edit matching ${String(check.edited)}` };
  }
  if ('notEdited' in check) {
    const hit = edits.find((e) => matchesEditPath(e, check.notEdited, repoRoot));
    return { pass: !hit, detail: hit ? `unexpected edit matching ${String(check.notEdited)}: ${hit}` : 'ok' };
  }
  if ('fileMatches' in check) {
    const spec = check.fileMatches;
    const targetPath = Array.isArray(spec) ? spec[0] : spec?.path;
    const pattern = Array.isArray(spec) ? spec[1] : spec?.pattern;
    const content = readTargetFile(targetPath, files, repoRoot);
    if (content === null) {
      return { pass: false, detail: `missing file ${targetPath}` };
    }
    const ok = matchesPattern(content, pattern);
    return { pass: ok, detail: ok ? 'ok' : `file ${targetPath} did not match ${String(pattern)}` };
  }
  if ('replyMatches' in check) {
    const ok = matchesPattern(reply, check.replyMatches);
    return { pass: ok, detail: ok ? 'ok' : `reply did not match ${String(check.replyMatches)}` };
  }
  return { pass: false, detail: `unknown check predicate: ${JSON.stringify(check)}` };
}

/**
 * Evaluate an array of grade predicates.
 *
 * @param {Array<Record<string, any>>} checks
 * @param {{ calls?: any[], edits?: string[], files?: Record<string, string>, reply?: string, repoRoot?: string }} state
 */
export function gradeChecks(checks = [], state = {}) {
  const failures = [];
  for (const check of checks) {
    const res = checkPredicate(check, state);
    if (!res.pass) failures.push({ check, detail: res.detail });
  }
  return { pass: failures.length === 0, failures };
}
