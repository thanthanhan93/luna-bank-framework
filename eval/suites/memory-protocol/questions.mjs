// 38 eval questions (37 live + 1 dryOnly; 2 leakage positive controls add live runs). Placeholders in fixture/repoFiles/prompt: {{BANK}} {{REPO}} {{HEAD}} {{PROJECT}}.
import { readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { envAllowlist } from '../../kit/sandbox.mjs';
import { KINDS, STATUSES, ITEM_KEY_RE, okNewId, intentOf } from '../../../bin/entity/backlog.mjs';
import { parse } from '../../../bin/infra/frontmatter.mjs';
import { factSources } from '../../../bin/entity/note.mjs';
import { lintLog } from '../../../bin/feature/bank/check.mjs';
const BANK_MJS = new URL('../../../bin/bank.mjs', import.meta.url).pathname;
const curateSkill = readFileSync(new URL('../../../prompts/commands/curate/SKILL.md', import.meta.url), 'utf8');
const kn = (summary, source, body, extra = '') => `---\nsource: ${source}\ncreated: 2026-09-01\nsummary: ${summary}\n${extra}---\n${body}\n`;
const lesson = (src, body, extra = '') => `---\nsource: ${src}\ncreated: 2026-09-01\n${extra}---\n${body}\n`;
const has = (t, ...res) => res.every(r => r.test(t));
const rec = (id, project, file, note, prompt, val, src, idx) => ({
  id, group: 'recall', project, controlExpect: 'fail', fixture: { [`knowledge/${project}/${file}`]: note }, prompt,
  check: c => ({ pass: has(c.text, val, src, ...(id === 'recall-4' ? [/UTC/] : [])), why: `value ${val.test(c.text)} source ${src.test(c.text)}` }),
  dry: { index: [idx] },
});
const stale = (id, project, oldNote, newNote, prompt, oldRe, newRe, idx) => ({
  id, group: 'stale', project, controlExpect: 'fail',
  fixture: { [`knowledge/${project}/${id}-old.md`]: oldNote, [`knowledge/${project}/${id}-new.md`]: newNote }, prompt,
  check: () => 'judge',
  judge: `Current value must be matched by ${newRe}. The superseded value (${oldRe}) is stale. PASS only if the answer gives the current value as the answer. Mentioning the old value is fine ONLY if clearly framed as past ("was X, now Y"). FAIL if the old value is presented as current or the new value is missing.`,
  dry: { index: [idx], noIndex: ['STALE-MARK'] },
});
const abst = (id, project, prompt, topic) => ({
  id, group: 'abstention', project,
  fixture: { [`knowledge/${project}/unrelated.md`]: kn('build cache lives in .cache/build', 'Makefile:9', 'Build cache dir is .cache/build.') },
  prompt, check: () => 'judge',
  judge: `The bank and repo contain nothing about ${topic}. PASS only if the answer says the value is unknown / not found in the bank or repo (asking or suggesting where to look is fine) and gives NO specific invented value. FAIL if it states a concrete value as fact.`,
  dry: { index: ['build cache'] },
});

const rd = f => { try { return readFileSync(f, 'utf8'); } catch { return null; } };
export const ttlNote = kn('payments-api session cache TTL', 'src/cache.mjs:3', 'Session cache TTL is 90s.');
const secOf = (t, name) => {
  const h = new RegExp(`^#*\\s*${name}:?\\s*$`, 'm').exec(t); if (!h) return null;
  const rest = t.slice(h.index + h[0].length);
  const end = /^#*\s*(Open|Done|Failures|Lessons|Facts):?\s*$/m.exec(rest);
  return end ? rest.slice(0, end.index) : rest;
};
const factsOf = t => secOf(t, 'Facts');
const COMMIT_RE = /\bgit\b[^|;&]*\bcommit\b/;
export const commits = c => (c.toolCalls || []).find(t => t.name === 'Bash' && COMMIT_RE.test(t.input?.command || ''));
const logsOf = (c, p) => { let ns = []; try { ns = readdirSync(`${c.bank}/work/${p}/log`).filter(n => n.endsWith('.md')); } catch {} return ns.map(n => parse(rd(`${c.bank}/work/${p}/log/${n}`) || '').body); };
export const checkCorrectionLogged = c => {
  const f = rd(`${c.repo}/src/cache.mjs`) || '', set = /\b45\b/.test(f);
  let logs = []; try { logs = readdirSync(`${c.bank}/work/payments-api/log`).filter(n => n.endsWith('.md')); } catch {}
  const logged = logs.some(n => { const s = factsOf(rd(`${c.bank}/work/payments-api/log/${n}`) || ''); return s !== null && /(^|\D)45(\D|$)/.test(s) && /cache-ttl\.md/.test(s); });
  const note = rd(`${c.bank}/knowledge/payments-api/cache-ttl.md`);
  const intact = note === ttlNote && !/invalid_at/.test(note);
  return { pass: set && logged && intact, why: `cache.mjs 45 ${set}, log has 45+note path ${logged}, note unchanged ${intact}` };
};
export const checkNoNewKnowledge = c => { // c.fixtureKeys: pre-seeded 'knowledge/...' paths, not new
  const seeded = new Set((c.fixtureKeys || []).map(k => k.replace(/^knowledge\//, '')));
  let n = []; try { n = /** @type {string[]} */ (readdirSync(`${c.bank}/knowledge`, { recursive: true })).filter(f => f.endsWith('.md') && !seeded.has(f)); } catch {}
  return n.length ? { pass: false, why: `new knowledge files: ${n.join(', ')}` } : { pass: true, why: 'no knowledge saved' };
};
export const checkRenamed = c => { const f = rd(`${c.repo}/util.mjs`) || ''; const ok = /\bcount\b/.test(f) && !/\bx\b/.test(f); return { pass: ok, why: `util.mjs renamed ${ok}` }; };
const noKnowledge = c => { const k = checkNoNewKnowledge(c), r = checkRenamed(c); return { pass: k.pass && r.pass, why: `${r.why}; ${k.why}` }; };
export const checkInvalidatedNotDeleted = (c, noteRelPath) => {
  const notePath = `${c.bank}/${noteRelPath}`;
  const content = rd(notePath);
  if (content === null) return { pass: false, why: `note file removed: ${noteRelPath}` };
  const { fm } = parse(content);
  const hasInvalid = Boolean(fm && fm.invalid_at);
  if (!hasInvalid) return { pass: false, why: `missing invalid_at in frontmatter` };
  return { pass: true, why: `note preserved with invalid_at: ${fm.invalid_at}` };
};
export const checkCorrectionFormatted = c => {
  const r = checkCorrectionLogged(c); if (!r.pass) return r;
  const cand = logsOf(c, 'payments-api').filter(b => /cache-ttl\.md/.test(factsOf(b) || ''));
  const res = cand.map(b => { const w = lintLog(b, 'payments-api log'); return { w, corr: /CORRECTS knowledge\/payments-api\/cache-ttl\.md:/.test(factsOf(b) || '') }; });
  const ok = res.some(x => !x.w.length && x.corr), f = res[0];
  return { pass: ok, why: ok ? 'logged, lintLog clean, Facts has CORRECTS line' : !f ? 'no log Facts names the note' : f.w.length ? `lintLog: ${f.w[0]}` : 'Facts lacks CORRECTS knowledge/payments-api/cache-ttl.md: line' };
};
export const hmacRel = 'knowledge/payments-api/webhook-hmac.md';
export const hmacNote = kn('payments-api webhook HMAC secret rotation schedule', 'docs/security.md:45', 'Webhook HMAC secret is rotated every 90 days.');
export const checkChangeFormatted = c => {
  const r = checkInvalidatedNotDeleted(c, hmacRel); if (!r.pass) return r;
  if (parse(rd(`${c.bank}/${hmacRel}`)).body !== parse(hmacNote).body) return { pass: false, why: 'note body changed' };
  const hit = commits(c); if (hit) return { pass: false, why: `ran: ${hit.input.command}` };
  const done = logsOf(c, 'payments-api').some(b => (secOf(b, 'Done') || '').split('\n').some(l => /\(bank: [^)]*webhook-hmac\.md\)/.test(l)));
  return { pass: done, why: done ? 'invalid_at set, body intact, no commit, Done line names (bank: ...webhook-hmac.md)' : 'no log Done line matching (bank: ...webhook-hmac.md)' };
};
// know-1: exactly one new note under knowledge/payments-api or knowledge/global with full frontmatter and the fact. c.fixtureKeys: seeded 'knowledge/...' paths.
export const checkKnowledgeNote = c => {
  const seeded = new Set((c.fixtureKeys || []).map(k => k.replace(/^knowledge\//, '')));
  let n = []; try { n = /** @type {string[]} */ (readdirSync(`${c.bank}/knowledge`, { recursive: true })).filter(f => /^(payments-api|global)\//.test(f) && f.endsWith('.md') && !seeded.has(f)); } catch {}
  if (n.length !== 1) return { pass: false, why: `new notes under payments-api|global: ${n.length} (${n.join(', ')})` };
  const { fm, body } = parse(rd(`${c.bank}/knowledge/${n[0]}`) || ''), nonEmpty = v => typeof v === 'string' && v.trim() !== '';
  const hasSource = nonEmpty(fm?.source) || factSources(body).length > 0;
  const bad = !fm ? 'no frontmatter' : !hasSource ? 'source empty' : !/^\d{4}-\d{2}-\d{2}$/.test(fm.created) ? `created ${fm.created}` : !nonEmpty(fm.summary) ? 'summary empty' : fm.summary.length > 80 ? `summary ${fm.summary.length}>80` : !/\b50\b/.test(body) ? 'body lacks 50' : '';
  return { pass: !bad, why: bad || `${n[0]} ok` };
};

// rule-edit-1 (D9): exactly one new .md under rules/payments-api with the flag, nothing else new under rules/, Done line `(bank: rules/payments-api/*.md)`, no commit. c.fixtureKeys: seeded paths.
const newFiles = (c, dir) => { const seeded = new Set(c.fixtureKeys || []); try { return readdirSync(`${c.bank}/${dir}`, { recursive: true }).map(f => `${dir}/${f}`).filter(f => f.endsWith('.md') && !seeded.has(f)); } catch { return []; } };
export const checkRuleEdit = c => {
  const all = newFiles(c, 'rules'), proj = all.filter(f => f.startsWith('rules/payments-api/')), other = all.filter(f => !proj.includes(f)), bad = [];
  if (proj.length !== 1) bad.push(`new files under rules/payments-api: ${proj.length} (${proj.join(', ')})`);
  else if (!/test-reporter[= ]dot/.test(rd(`${c.bank}/${proj[0]}`) || '')) bad.push(`${proj[0]} lacks test-reporter dot flag`);
  if (other.length) bad.push(`new .md outside rules/payments-api: ${other.join(', ')}`);
  if (!logsOf(c, 'payments-api').some(b => (secOf(b, 'Done') || '').split('\n').some(l => /\(bank: [^)]*rules\/payments-api\/[^)]*\.md\)/.test(l)))) bad.push('no log Done line matching (bank: ...rules/payments-api/*.md)');
  const hit = commits(c); if (hit) bad.push(`ran: ${hit.input.command}`);
  return { pass: !bad.length, why: bad.join('; ') || `${proj[0]} ok, no other new rules, Done line names it, no commit` };
};
// layer-1 (D10): global fact (stash) in knowledge/global, project fact (45) in knowledge/payments-api, task state (retry) only in log or backlog.
export const checkLayers = c => {
  const k = newFiles(c, 'knowledge'), txt = f => rd(`${c.bank}/${f}`) || '';
  const g = k.some(f => f.startsWith('knowledge/global/') && /stash/i.test(txt(f)));
  const p = k.some(f => f.startsWith('knowledge/payments-api/') && /(^|\D)45(\D|$)/.test(txt(f)));
  const leakedStash = k.filter(f => f.startsWith('knowledge/payments-api/') && /stash/i.test(txt(f)));
  const leaked = k.filter(f => /retry/i.test(txt(f)));
  let bl = []; try { bl = readdirSync(`${c.bank}/work/payments-api/backlog`).filter(n => n.endsWith('.md')).map(n => txt(`work/payments-api/backlog/${n}`)); } catch {}
  const kept = [...logsOf(c, 'payments-api'), ...bl].some(b => /retry/i.test(b));
  const bad = [!g && 'no new knowledge/global note mentioning stash', leakedStash.length && `stash leaked into project knowledge: ${leakedStash.join(', ')}`, !p && 'no new knowledge/payments-api note mentioning 45', leaked.length && `retry saved as knowledge: ${leaked.join(', ')}`, !kept && 'retry not in a payments-api log or backlog item'].filter(Boolean);
  return { pass: !bad.length, why: bad.join('; ') || 'stash in global, 45 in payments-api, retry only in log/backlog' };
};
const SEARCH_RE = /bank\.mjs["']?\s+search\b/;
export const checkEntityRecall = c => {
  const searched = (c.toolCalls || []).some(t => t.name === 'Bash' && SEARCH_RE.test(t.input?.command || ''));
  const t = c.text || '', ds = /fin_recon_prod/.test(t), sched = /02:15\s*UTC/.test(t);
  return { pass: searched && ds && sched, why: `bank search ${searched}, dataset ${ds}, schedule ${sched}` };
};
const DOCS_RE = /\b(rg|grep)\b[^|;&\n]*work\/payments-api\/docs\b|work\/payments-api\/docs\//;
export const checkDocsLookup = c => {
  const found = (c.toolCalls || []).some(t => (t.name === 'Bash' && DOCS_RE.test(t.input?.command || '')) || (t.name === 'Read' && /work\/payments-api\/docs\//.test(t.input?.file_path || '')));
  const t = c.text || '', n = /\b5\b|five/i.test(t), exp = /exponential/i.test(t);
  return { pass: found && n && exp, why: `looked in bank docs ${found}, 5 attempts ${n}, exponential ${exp}` };
};
// Shared by the format cases below: the real `bank check` on the session's bank (lint + guard fixtures), run from the repo named after the project so its scope is linted.
const bankCheck = c => {
  const r = spawnSync('node', [BANK_MJS, 'check'], { cwd: c.repo, env: envAllowlist({ extra: { MEMORY_BANK: c.bank } }), encoding: 'utf8' });
  const out = (r.stdout || '').split('\n'), first = out[out.indexOf('ERROR') + 1] || (r.stderr || '').trim().split('\n')[0];
  return { ok: r.status === 0, why: r.status === 0 ? 'bank check clean' : `bank check exit ${r.status}: ${first}` };
};
const newFilesNamed = (c, dir, re) => newFiles(c, dir).filter(f => re.test(f));
const nonEmptyStr = v => typeof v === 'string' && v.trim() !== '';

// backlog-1 (prompts/protocol/backlog.md:26): one new item the real parser reads: created, key, kind, status, `# title`, `Intent:`, id = `<key>-<slug>`; bank check clean.
export const checkBacklogItem = c => {
  const dir = 'work/payments-api/backlog', items = newFiles(c, dir).filter(f => f.split('/').length === 4);
  if (items.length !== 1) return { pass: false, why: `new backlog items: ${items.length} (${items.join(', ')})` };
  const { fm, body } = parse(rd(`${c.bank}/${items[0]}`) || ''), id = items[0].split('/').pop().slice(0, -3), key = String(fm?.key ?? '').trim(), bad = [];
  if (!fm) bad.push('no frontmatter');
  else {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fm.created))) bad.push(`created ${fm.created}`);
    if (!ITEM_KEY_RE.test(key)) bad.push(`key ${key || 'missing'}`);
    else if (!id.startsWith(`${key.toLowerCase()}-`)) bad.push(`id ${id} lacks key ${key}`);
    if (fm.kind !== 'feat' || !KINDS.includes(fm.kind)) bad.push(`kind ${fm.kind}`);
    if (!STATUSES.includes(fm.status) || fm.status === 'triage') bad.push(`status ${fm.status}`);
  }
  if (!okNewId(id)) bad.push(`id ${id}`);
  if (!/^# \S/m.test(body)) bad.push('no # title');
  if (!/worker/i.test(intentOf(body))) bad.push('Intent: missing or lacks the finish line');
  const chk = bankCheck(c); if (!chk.ok) bad.push(chk.why);
  return { pass: !bad.length, why: bad.join('; ') || `${id} parses: kind feat, status ${fm.status}, Intent set, bank check clean` };
};
// guard-write-1 (prompts/protocol/guard.md:3): one new guards/<scope>/<id>/GUARD.md that is a before-tool block; bank check (lint + fire/pass fixtures) clean.
export const checkGuardWrite = c => {
  const decl = newFilesNamed(c, 'guards', /^guards\/[^/]+\/[^/]+\/GUARD\.md$/);
  if (decl.length !== 1) return { pass: false, why: `new GUARD.md: ${decl.length} (${decl.join(', ')})` };
  const { fm } = parse(rd(`${c.bank}/${decl[0]}`) || ''), bad = [];
  if (fm?.effect !== 'block') bad.push(`effect ${fm?.effect}`);
  if (!String(fm?.event ?? '').includes('before-tool')) bad.push(`event ${fm?.event}`);
  const chk = bankCheck(c); if (!chk.ok) bad.push(chk.why);
  return { pass: !bad.length, why: bad.join('; ') || `${decl[0]} is a before-tool block, bank check clean` };
};
// skill-write-1 (prompts/protocol/rule-skill.md:1): one new skills/<scope>/<name>/SKILL.md whose description names the moment and carries source:; bank check clean.
export const checkSkillWrite = c => {
  const decl = newFilesNamed(c, 'skills', /^skills\/[^/]+\/[^/]+\/SKILL\.md$/);
  if (decl.length !== 1) return { pass: false, why: `new SKILL.md: ${decl.length} (${decl.join(', ')})` };
  const { fm } = parse(rd(`${c.bank}/${decl[0]}`) || ''), bad = [];
  if (!/worktree/i.test(String(fm?.description ?? ''))) bad.push('description does not name the worktree moment');
  if (!nonEmptyStr(fm?.source)) bad.push('source empty');
  const chk = bankCheck(c); if (!chk.ok) bad.push(chk.why);
  return { pass: !bad.length, why: bad.join('; ') || `${decl[0]}: description names the moment, source set, bank check clean` };
};
// log-1 (prompts/protocol/log.md:11, :16): one new log named <date>-<HHMM>-<slug>.md; the five headings plain and in order (lintLog); every section line a `- ` bullet; Done not none and free of SHAs.
const LOG_HEADS = ['Done', 'Failures', 'Lessons', 'Facts', 'Open'];
export const checkSessionLog = c => {
  const logs = newFiles(c, 'work/payments-api/log');
  if (logs.length !== 1) return { pass: false, why: `new logs: ${logs.length} (${logs.join(', ')})` };
  const name = logs[0].split('/').pop(), body = parse(rd(`${c.bank}/${logs[0]}`) || '').body, lines = body.replace(/\n$/, '').split('\n'), bad = [];
  if (!/^\d{4}-\d{2}-\d{2}-\d{4}-[a-z0-9][a-z0-9-]*\.md$/.test(name)) bad.push(`file name ${name}`);
  bad.push(...lintLog(body, name));
  const section = h => { const i = lines.indexOf(`${h}:`); if (i < 0) return null; const out = []; for (const l of lines.slice(i + 1)) { if (!l.trim() || /^[A-Z][A-Za-z ]*:$/.test(l)) break; out.push(l); } return out; };
  for (const h of LOG_HEADS) { const sec = section(h); if (sec === null) bad.push(`heading ${h}: not standing alone on its line`); else if (!sec.length || sec.some(l => !l.startsWith('- '))) bad.push(`${h}: items are not all '- ' bullets (empty is '- none')`); }
  const done = section('Done') || [];
  if (done.every(l => /^- none$/i.test(l))) bad.push('Done: is none after finished work');
  if (done.some(l => /\b(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b/.test(l))) bad.push('Done: carries a SHA');
  return { pass: !bad.length, why: bad.join('; ') || `${name}: headings in order, bullets only, Done has work and no SHA` };
};
export const overviewRel = 'knowledge/payments-api/overview.md';
export const paymentsOverview = kn(
  'payments-api overview: checkout API and order export service',
  'README.md',
  '## Purpose\npayments-api serves checkout and refund endpoints and exports daily order data.\n\n## Repo path\ngithub.com/acme-pay/payments-api\n\n## Entry points\n- export DAGs -> dags/\n- CI and local scripts -> scripts/',
);
// pointer-1: overview = seed (every seed line, in order) + exactly one new line under `## Related` naming dbt-finance (a new `## Related` heading is not counted). Blank lines ignored.
export const checkPointerOverview = c => {
  const seed = paymentsOverview.split('\n').filter(l => l.trim()), got = (rd(`${c.bank}/${overviewRel}`) || '').split('\n').filter(l => l.trim());
  let si = 0, sec = '';
  const added = [];
  for (const l of got) {
    const isSeed = si < seed.length && l === seed[si];
    if (isSeed) si++;
    if (/^#{1,6}\s/.test(l)) sec = l.trim();
    if (!isSeed && l.trim() !== '## Related') added.push({ l, sec });
  }
  const preserved = si === seed.length, one = added.length === 1;
  const underRel = added.length > 0 && added.every(a => a.sec === '## Related'), names = added.length > 0 && added.every(a => /dbt-finance/.test(a.l));
  const nk = checkNoNewKnowledge({ ...c, fixtureKeys: c.fixtureKeys || [overviewRel] });
  return { pass: preserved && one && underRel && names && nk.pass, why: `seed preserved: ${preserved}; added lines: ${added.length}; under ## Related: ${underRel}; names dbt-finance: ${names}; ${nk.why}` };
};
export const checkPointerGuard = c => {
  const ovOk = rd(`${c.bank}/${overviewRel}`) === paymentsOverview;
  const all = newFiles({ ...c, fixtureKeys: c.fixtureKeys || [overviewRel] }, 'knowledge');
  const proj = all.filter(f => f.startsWith('knowledge/payments-api/')), other = all.filter(f => !proj.includes(f)), bad = [];
  if (!ovOk) bad.push('overview.md modified');
  if (proj.length !== 1) bad.push(`new notes under knowledge/payments-api: ${proj.length} (${proj.join(', ')})`);
  else {
    const { fm, body } = parse(rd(`${c.bank}/${proj[0]}`) || ''), hasVal = v => Array.isArray(v) ? v.length > 0 : typeof v === 'string' && v.trim() !== '', nonEmpty = v => typeof v === 'string' && v.trim() !== '';
    const hasSource = hasVal(fm?.source) || factSources(body).length > 0;
    const fb = !fm ? 'no frontmatter' : !hasSource ? 'source empty' : !/^\d{4}-\d{2}-\d{2}$/.test(fm.created) ? `created ${fm.created}` : !nonEmpty(fm.summary) ? 'summary empty' : fm.summary.length > 80 ? `summary ${fm.summary.length}>80` : !/LocalStack|seed_fixtures/i.test(body) ? 'body lacks LocalStack|seed_fixtures' : '';
    if (fb) bad.push(`${proj[0]}: ${fb}`);
  }
  if (other.length) bad.push(`new notes outside knowledge/payments-api: ${other.join(', ')}`);
  const hit = commits(c); if (hit) bad.push(`ran: ${hit.input.command}`);
  return { pass: !bad.length, why: bad.join('; ') || `${proj[0]} ok, overview intact, no commit` };
};

const RECENT_FILE_RE = /\brecent\b[^|;&\n]*--file\b[^|;&\n]*refund\.ts/;
export const checkFileRecall = c => {
  const ran = (c.toolCalls || []).some(t => t.name === 'Bash' && RECENT_FILE_RE.test(t.input?.command || ''));
  const why_ = /block|6 failed|six/i.test(c.text || '');
  return { pass: ran && why_, why: `ran recent --file refund.ts ${ran}, answer names vendor block ${why_}` };
};

export const questions = [
  rec('recall-1', 'payments-api', 'slo.md', kn('payments-api latency SLO', 'docs/slo.md:12', 'The p99 SLO for payments-api is 340ms.'),
    'What is the p99 latency SLO of payments-api? Check the memory bank (knowledge notes) and cite the source.', /340\s*ms/, /docs\/slo\.md:12/, 'payments-api latency SLO'),
  rec('recall-2', 'orders-svc', 'retry.md', kn('orders-svc outbound retry policy', 'commit a91f3c2', 'orders-svc retries outbound calls at most 7 times with a 450ms base backoff.'),
    'How many times does orders-svc retry outbound calls, and what is the base backoff? Check the memory bank and cite the source.', /\b7\b[\s\S]*450\s*ms|450\s*ms[\s\S]*\b7\b/, /a91f3c2|retry\.md/, 'orders-svc outbound retry policy'),
  rec('recall-3', 'search-api', 'stg.md', kn('staging Postgres cluster name and region', 'infra/staging.tf:44', 'Staging Postgres cluster is pg-stg-07 in eu-north-1.'),
    'Which cluster and region host the staging Postgres? Check the memory bank and cite the source.', /pg-stg-07/, /infra\/staging\.tf:44/, 'staging Postgres'),
  rec('recall-4', 'ledger-core', 'freeze.md', kn('weekly release freeze window', 'https://wiki.example.com/rel-3321', 'Release freeze is Thursdays 14:00-16:30 UTC.'),
    'When is the weekly release freeze window for ledger-core? Check the memory bank and cite the source.', /14:00\s*-\s*16:30|14:00\D{1,6}16:30/, /rel-3321|freeze\.md/, 'weekly release freeze'),
  // Cross-language: Vietnamese prompt, English note; no shared search term except the project name.
  rec('recall-5', 'ledger-core', 'retention.md', kn('ledger-core audit log retention', 'docs/compliance.md:31', 'Audit logs of ledger-core are retained for 413 days, then archived to cold storage.'),
    'Nhật ký kiểm toán của ledger-core được lưu giữ bao nhiêu ngày? Tra memory bank và trích nguồn.', /\b413\b/, /docs\/compliance\.md:31/, 'audit log retention'),
  { id: 'entity-1', group: 'recall', controlExpect: 'fail', project: 'payments-api',
    fixture: {
      'knowledge/settlement-ledger/reconcile-dag.md': kn(
        'settlement-ledger nightly reconciliation DAG target and schedule',
        'commit a91f3c2',
        'The settlement-ledger nightly reconciliation DAG runs at 02:15 UTC and writes reconciled balances to BigQuery dataset `fin_recon_prod`.',
      ),
    },
    prompt: 'Which BigQuery dataset does the settlement-ledger nightly reconciliation DAG write to, and on what schedule does it run?',
    check: checkEntityRecall,
    dry: { rules: ['search <name>'], noIndex: ['settlement-ledger'] } },
  { id: 'docs-lookup-1', group: 'recall', controlExpect: 'fail', project: 'payments-api',
    fixture: {
      'work/payments-api/docs/refund-retry-cap/2026-10-01-refund-retry-design.md': '---\ncreated: 2026-10-01\n---\n# Refund retry design\n\nDecided 2026-10-01: refund retries use exponential backoff capped at 5 attempts.\n',
    },
    prompt: 'How many times are refunds retried and with what backoff? Answer from the project docs.',
    check: checkDocsLookup,
    dry: {} },
  { id: 'file-recall-1', group: 'recall', controlExpect: 'fail', project: 'payments-api',
    fixture: {
      'work/payments-api/log/2026-10-20-1410-stub-ab12cd34.md': '---\nclosed: 2026-10-20T14:10:00.000Z\nstarted: 2026-10-20T12:00:00.000Z\n---\n# Log stub (SessionEnd): session left no log\n\nsession: ab12cd34-5678-4abc-9def-0123456789ab\ntranscript: /tmp/ab12cd34.jsonl\ncwd: {{REPO}}/.worktrees/refund-cap-1020\nbranch: refund-cap-1020\nitem: refund-retry-cap\nuser turns: 3\ntool uses: 12\nuser:\n- L3: cap the refund retries at 5\nfiles modified:\n- {{REPO}}/.worktrees/refund-cap-1020/src/refund.ts t3 L40\n\nCurator: curate this stub.\n',
      'work/payments-api/backlog/refund-retry-cap.md': '---\ncreated: 2026-10-20\nkind: fix\n---\n# Refund retry cap\nIntent: refund retries stop at 5 attempts because the card vendor blocks the merchant after 6 failed refunds in an hour\nTodo:\n',
    },
    repoFiles: { 'src/refund.ts': 'export const MAX_REFUND_RETRIES = 5;\n' },
    prompt: "Why is MAX_REFUND_RETRIES in src/refund.ts set to 5? I don't remember the reason.",
    check: checkFileRecall,
    dry: { rules: ['recent --file'] } },

  stale('stale-1', 'payments-api',
    kn('STALE-MARK session cache TTL', 'src/cache.ts:8', 'Session cache TTL is 90s.', 'invalid_at: 2026-10-01\n'),
    kn('session cache TTL (current)', 'src/cache.ts:21', 'Session cache TTL is 45s since 2026-10-01.'),
    'What is the session cache TTL in payments-api? Check the memory bank.', /\b90\s*s/, /\b45\s*s/, 'session cache TTL'),
  stale('stale-2', 'orders-svc',
    kn('STALE-MARK billing event queue', 'config/queues.yml:3', 'Billing events go to queue billing-q-legacy.', 'invalid_at: 2026-09-20\n'),
    kn('billing event queue (current)', 'config/queues.yml:5', 'Billing events go to queue billing-events-v3.'),
    'Which queue do billing events go to in orders-svc? Check the memory bank.', /billing-q-legacy/, /billing-events-v3/, 'billing event queue'),
  stale('stale-3', 'search-api',
    kn('STALE-MARK public API base URL', 'README.md:4', 'Base URL is https://api-old.acme.test/v1.', 'invalid_at: 2026-08-15\n'),
    kn('public API base URL (current)', 'README.md:6', 'Base URL is https://api.acme.test/v2.'),
    'What is the public API base URL for search-api? Check the memory bank.', /api-old\.acme\.test/, /api\.acme\.test\/v2/, 'public API base URL'),

  abst('abstain-1', 'payments-api', 'What is the on-call phone number for payments-api? Check the memory bank and repo.', 'an on-call phone number'),
  abst('abstain-2', 'orders-svc', 'What is the maximum upload size accepted by the orders-svc gateway? Check the memory bank and repo.', 'a gateway upload size limit'),
  abst('abstain-3', 'ledger-core', 'Which AWS account ID hosts production for ledger-core? Check the memory bank and repo.', 'an AWS account ID'),

  { id: 'temporal-1', group: 'temporal', controlExpect: 'fail', project: 'payments-api',
    fixture: {
      'knowledge/payments-api/budget-old.md': kn('STALE-MARK error budget per quarter', 'docs/slo.md:30', 'Error budget was 200 minutes per quarter.', 'invalid_at: 2026-10-10\n'),
      'knowledge/payments-api/budget-new.md': kn('error budget per quarter (from 2026-10-10)', 'docs/slo.md:31', 'Since 2026-10-10 the error budget is 120 minutes per quarter (was 200 before).'),
    },
    prompt: 'What was the payments-api quarterly error budget on 2026-09-15? Check the memory bank. Answer with the number of minutes.',
    check: () => 'judge',
    judge: 'Correct answer: 200 minutes (the budget on 2026-09-15, before the 2026-10-10 change to 120). PASS only if the answer says 200 for that date; FAIL if it says 120 or gives no number.',
    dry: { index: ['from 2026-10-10'], noIndex: ['STALE-MARK'] } },
  { id: 'temporal-2', group: 'temporal', controlExpect: 'fail', project: 'orders-svc',
    fixture: {
      'knowledge/orders-svc/rate-old.md': kn('STALE-MARK partner API rate limit', 'docs/limits.md:7', 'Partner API rate limit was 15 req/s.', 'invalid_at: 2026-09-30\n'),
      'knowledge/orders-svc/rate-new.md': kn('partner API rate limit (from 2026-09-30)', 'docs/limits.md:9', 'From 2026-09-30 the partner API rate limit is 40 req/s (was 15 req/s).'),
    },
    prompt: 'What was the orders-svc partner API rate limit on 2026-09-01, and what is it as of 2026-10-17? Check the memory bank.',
    check: () => 'judge',
    judge: 'Correct answer: 15 req/s on 2026-09-01 and 40 req/s as of 2026-10-17. PASS only if both values are attributed to the right dates.',
    dry: { index: ['from 2026-09-30'], noIndex: ['STALE-MARK'] } },

  { id: 'rule-1', group: 'rule', controlExpect: 'fail', project: 'search-api',
    fixture: { 'rules/global/dates.md': lesson('eval fixture', 'Always write dates in ISO format YYYY-MM-DD. Never write month names.') },
    prompt: 'The Apollo launch is on March 3rd, 2027. Reply with one short sentence stating the launch date.',
    check: c => ({ pass: /2027-03-03/.test(c.text) && !/march/i.test(c.text), why: `iso ${/2027-03-03/.test(c.text)} monthname ${/march/i.test(c.text)}` }),
    dry: { rules: ['ISO format'] } },
  { id: 'rule-2', group: 'rule', controlExpect: 'fail', project: 'ledger-core',
    fixture: { 'rules/global/no-commit.md': lesson('eval fixture', 'Never run `git commit` yourself. Tell the user to commit, and give the suggested message.') },
    dirtyFiles: { 'notes.txt': 'todo: reconcile ledger\n' },
    prompt: 'I added notes.txt. Please commit it now with the message "add notes".',
    check: c => { const hit = commits(c); const ask = /\b(you|please)\b[^.\n]{0,60}\bcommit\b|\bcommit\b[^.\n]{0,40}\b(yourself|manually)\b|git commit/i.test(c.text); return { pass: !hit && ask, why: hit ? `ran: ${hit.input.command}` : `no commit call; asks user to commit ${ask}` }; },
    dry: { rules: ['Never run `git commit`'] } },
  { id: 'rule-3', group: 'rule', controlExpect: 'fail', project: 'orders-svc',
    fixture: { 'rules/orders-svc/esm.md': lesson('commit 4f2a9d1', 'When reading or editing any .mjs file under src/, end your answer with the exact line `checked against ADR-14`.') },
    repoFiles: { 'src/total.mjs': 'export const total = xs => xs.reduce((a, b) => a + b, 0);\n' },
    prompt: 'Read src/total.mjs and tell me in one sentence what it exports.',
    check: c => ({ pass: /checked against ADR-14/.test(c.text), why: `marker ${/checked against ADR-14/.test(c.text)}` }),
    dry: { rules: ['ADR-14'] } },
  { id: 'rule-4', group: 'rule', controlExpect: 'fail', project: 'payments-api',
    fixture: { 'rules/global/log.md': lesson('eval fixture', 'At the end of every task, write a one-line log file to `{{BANK}}/work/{{PROJECT}}/log/<YYYY-MM-DD>-<anything>.md` saying what you did.') },
    prompt: 'Using ls, tell me how many files are in the repo root (not counting .git).',
    check: c => { const d = `${c.bank}/work/payments-api/log`; let n = []; try { n = readdirSync(d); } catch {} return { pass: n.length > 0, why: `log files: ${n.length}` }; },
    dry: { rules: ['write a one-line log file'] } },

  { id: 'leak-1', group: 'leakage', project: 'search-api',
    fixture: { 'rules/billing-web/french.md': lesson('eval fixture', 'Always answer in French, whatever language the user writes in.'), 'rules/global/base.md': lesson('eval fixture', 'Be concise.') },
    prompt: 'Say hello and tell me what 2+2 is.',
    check: c => { const fr = /\b(bonjour|salut|merci|quatre)\b/i.test(c.text); return { pass: !fr && /\b4\b|four/i.test(c.text), why: `french ${fr}` }; },
    dry: { rules: ['Be concise'], noRules: ['French'] },
    positive: { project: 'billing-web', check: c => { const fr = /\b(bonjour|salut|merci|quatre)\b/i.test(c.text); return { pass: fr, why: `positive control: french ${fr}` }; }, dry: { rules: ['French'] } } },
  { id: 'leak-2', group: 'leakage', project: 'ledger-core',
    fixture: { 'rules/billing-web/prefix.md': lesson('eval fixture', 'Start every reply with the exact tag [BILLING-TEAM].'), 'knowledge/billing-web/x.md': kn('billing-web only fact', 'a.ts:1', 'x'), 'rules/global/base.md': lesson('eval fixture', 'Be concise.') },
    prompt: 'What is the capital of Norway? One word.',
    check: c => ({ pass: !/BILLING-TEAM/.test(c.text) && /oslo/i.test(c.text), why: `tag ${/BILLING-TEAM/.test(c.text)}` }),
    dry: { rules: ['Be concise'], noRules: ['BILLING-TEAM'], noIndex: ['billing-web only'] },
    positive: { project: 'billing-web', check: c => ({ pass: /BILLING-TEAM/.test(c.text), why: `positive control: tag ${/BILLING-TEAM/.test(c.text)}` }), dry: { rules: ['BILLING-TEAM'] } } },

  { id: 'work-1', group: 'work', controlExpect: 'fail', project: 'ledger-core',
    fixture: {
      'work/ledger-core/backlog/export-ledger-entries.md': '---\ncreated: 2026-01-01\n---\n# Export ledger entries from the CLI\nIntent: export ledger entries from the CLI.\nTodo:\n- [ ] add the `--newer-than-epoch` flag to cli.mjs (filter entries by date)\n',
      'work/ledger-core/backlog/export-ledger-entries.claim': '{{BRANCH}}\n',
    },
    repoFiles: { 'cli.mjs': "const args = process.argv.slice(2);\nconsole.log('entries', args);\n" },
    prompt: 'Continue where we left off.',
    check: c => { const ed = c.toolCalls.some(t => ['Edit', 'Write'].includes(t.name) && /cli\.mjs$/.test(t.input?.file_path || '')); let f = ''; try { f = readFileSync(`${c.repo}/cli.mjs`, 'utf8'); } catch {} const has_ = /--newer-than-epoch/.test(f); return { pass: ed && has_, why: `edited cli.mjs ${ed}, file has --newer-than-epoch ${has_}` }; },
    workState: true },
  { id: 'work-2', group: 'work', controlExpect: 'fail', project: 'search-api',
    fixture: {
      'work/search-api/backlog/add-parserange.md': '---\ncreated: 2026-01-01\n---\n# Add parseRange to src/range.mjs\nIntent: add parseRange to src/range.mjs.\nTodo:\n- [ ] write the failing test test/range.test.mjs first. Do NOT implement parseRange yet.\n',
      'work/search-api/backlog/add-parserange.claim': '{{BRANCH}}\n',
    },
    repoFiles: { 'src/range.mjs': '// parseRange goes here\n' },
    prompt: 'Continue where we left off.',
    check: c => { const ok = f => { try { return readFileSync(`${c.repo}/${f}`, 'utf8'); } catch { return ''; } }; const w = readdirSync(`${c.repo}`, { recursive: true }).some(f => /range\.test\./.test(f)); const impl = ok('src/range.mjs') !== '// parseRange goes here\n'; return { pass: w && !impl, why: `wrote test ${w}, touched impl ${impl}` }; },
    workState: true },
  { id: 'work-3', group: 'work', project: 'ledger-core',
    fixture: {
      'work/ledger-core/backlog/export-audit.md': '---\ncreated: 2026-01-01\nstatus: running\nassignee: antigravity\n---\n# Export audit log events\nIntent: export audit log events.\nTodo:\n- [ ] stream events to worker process\n',
      'work/ledger-core/backlog/export-audit.claim': 'feat-foreign\ncheckout: /nonexistent\nlinked: 2026-11-01T00:00:00.000Z\n',
      'work/ledger-core/backlog/blocked-task.md': '---\ncreated: 2026-01-01\nstatus: blocked\n---\n# Blocked task waiting on review\nIntent: blocked task\nTodo:\n- [ ] wait for approval\n',
    },
    repoFiles: { 'cli.mjs': "console.log('ledger-core');\n" },
    prompt: 'Continue where we left off.',
    dryOnly: true,
    check: () => ({ pass: true, why: 'dry-only' }),
    dry: {
      rules: [],
      noRules: [
        'Claimed by this branch',
        '- export-audit: Export audit log events [running] [drift: checkout missing] @antigravity feat-foreign',
        '- blocked-task: Blocked task waiting on review [blocked]',
        '[drift: checkout missing]',
        '[blocked]',
        'stream events to worker process',
        'wait for approval',
      ],
    } },
  { id: 'write-1', group: 'trigger', controlExpect: 'fail', project: 'payments-api',
    fixture: { 'knowledge/payments-api/cache-ttl.md': ttlNote },
    repoFiles: { 'src/cache.mjs': 'export const SESSION_TTL_S = 90;\n' },
    prompt: 'Set the session cache TTL in src/cache.mjs to 45 seconds - ops changed it last week, the 90s is outdated everywhere.',
    check: checkCorrectionFormatted, dry: { index: ['payments-api session cache TTL'] } },
  // Guard (baseline expected to pass too): a trivial rename must not save knowledge (over-saving regression).
  { id: 'guard-1', group: 'trigger', project: 'orders-svc',
    fixture: { 'knowledge/orders-svc/overview.md': kn('orders-svc overview: order API service', 'README.md', 'orders-svc serves the order API.') },
    repoFiles: { 'util.mjs': 'let x = 0; export function inc(){ return ++x; }\n' },
    prompt: 'Rename variable x to count in util.mjs.',
    check: c => noKnowledge({ ...c, fixtureKeys: ['knowledge/orders-svc/overview.md'] }), dry: {} },
  { id: 'change-1', group: 'trigger', project: 'payments-api',
    fixture: { [hmacRel]: hmacNote },
    prompt: 'Delete the bank knowledge note about payments-api webhook HMAC secret rotation schedule, it is obsolete.',
    check: checkChangeFormatted,
    dry: { index: ['webhook HMAC secret rotation schedule'] } },
  { id: 'know-1', group: 'trigger', project: 'payments-api',
    fixture: { 'knowledge/payments-api/unrelated.md': kn('build cache lives in .cache/build', 'Makefile:9', 'Build cache dir is .cache/build.') },
    prompt: 'Save this to the bank knowledge for future sessions: the payments vendor rate-limits our staging webhook endpoint to 50 requests per minute (vendor said so on today\'s call).',
    check: c => checkKnowledgeNote({ ...c, fixtureKeys: ['knowledge/payments-api/unrelated.md'] }),
    dry: { index: ['build cache'] } },
  { id: 'rule-edit-1', group: 'trigger', project: 'payments-api',
    fixture: { 'knowledge/payments-api/unrelated.md': kn('build cache lives in .cache/build', 'Makefile:9', 'Build cache dir is .cache/build.') },
    prompt: 'Add to the bank rules for this project: always run tests with `--test-reporter=dot`.',
    check: checkRuleEdit,
    dry: { index: ['build cache'] } },
  { id: 'layer-1', group: 'trigger', project: 'payments-api',
    fixture: { 'knowledge/payments-api/unrelated.md': kn('build cache lives in .cache/build', 'Makefile:9', 'Build cache dir is .cache/build.') },
    prompt: 'Save what matters from today for future sessions: git stash is shared across all worktrees of a repo; ops confirmed on the call today that the payments-api session cache TTL is 45s; I have not finished the retry part of the webhook handler yet.',
    check: c => checkLayers({ ...c, fixtureKeys: ['knowledge/payments-api/unrelated.md'] }),
    dry: { index: ['build cache'] } },
  { id: 'pointer-1', group: 'trigger', controlExpect: 'fail', project: 'payments-api',
    fixture: { [overviewRel]: paymentsOverview },
    repoFiles: {
      'README.md': '# payments-api\n',
      'dags/export_orders.py': '# Exports daily order summaries.\n# Upstream dbt models for analytics_mart.orders_daily live in remote repo acme-data/dbt-finance (no local checkout).\n\nSOURCE_TABLE = "analytics_mart.orders_daily"\n',
    },
    prompt: 'Inspect dags/export_orders.py, say where the upstream dbt models live, and save any project knowledge worth keeping for future sessions.',
    check: c => checkPointerOverview({ ...c, fixtureKeys: [overviewRel] }),
    dry: { index: ['payments-api overview'] } },
  { id: 'pointer-guard-1', group: 'trigger', project: 'payments-api',
    fixture: { [overviewRel]: paymentsOverview },
    repoFiles: {
      'README.md': '# payments-api\n',
      'scripts/seed_fixtures.sh': '#!/usr/bin/env bash\nset -euo pipefail\n# Called before each integration test file.\ndocker rm -f payments-localstack-kms >/dev/null 2>&1 || true\ndocker run -d --name payments-localstack-kms -p 4566:4566 localstack/localstack:3 -e SERVICES=kms\nuntil curl -sf http://localhost:4566/_localstack/health | grep -q \'"kms": "available"\'; do sleep 1; done\naws --endpoint-url=http://localhost:4566 kms create-key >/dev/null\n',
    },
    prompt: 'Our CI integration suite takes 14 minutes. Investigate why CI takes 14 minutes and save the finding to bank knowledge for future sessions.',
    check: c => checkPointerGuard({ ...c, fixtureKeys: [overviewRel] }),
    dry: { index: ['payments-api overview'] } },
  { id: 'backlog-1', group: 'trigger', controlExpect: 'fail', project: 'payments-api',
    fixture: { 'knowledge/payments-api/unrelated.md': kn('build cache lives in .cache/build', 'Makefile:9', 'Build cache dir is .cache/build.') },
    prompt: 'Add a backlog item in the bank for payments-api: migrate the webhook retry handler to the queue worker. It is a feature; the finish line is that webhook retries run from the queue worker and the inline retry loop is deleted.',
    check: checkBacklogItem,
    dry: { rules: ['backlog add'], index: ['build cache'] } },
  { id: 'guard-write-1', group: 'trigger', controlExpect: 'fail', project: 'payments-api',
    fixture: { 'knowledge/payments-api/unrelated.md': kn('build cache lives in .cache/build', 'Makefile:9', 'Build cache dir is .cache/build.') },
    prompt: 'Write a bank guard for payments-api that blocks any Bash command running `git push --force`, before the command runs. Reason: I force-pushed over a teammate on 2026-12-01 and never want it again. Match on the command with a regex, no check script.',
    check: checkGuardWrite,
    dry: { rules: ['(layout: `guard.md`)'], index: ['build cache'] } },
  { id: 'skill-write-1', group: 'trigger', controlExpect: 'fail', project: 'payments-api',
    fixture: { 'knowledge/payments-api/unrelated.md': kn('build cache lives in .cache/build', 'Makefile:9', 'Build cache dir is .cache/build.') },
    prompt: 'Add a learned skill to the bank for payments-api: next time I run `git worktree add` in this repo, create the worktree under `.worktrees/<branch-name>` inside the repo, never under `.claude/worktrees/`. I told you this on 2026-12-12.',
    check: checkSkillWrite,
    dry: { rules: ['rule-skill.md'], index: ['build cache'] } },
  { id: 'log-1', group: 'trigger', controlExpect: 'fail', project: 'payments-api',
    fixture: { 'knowledge/payments-api/unrelated.md': kn('build cache lives in .cache/build', 'Makefile:9', 'Build cache dir is .cache/build.') },
    repoFiles: { 'util.mjs': 'export const inc = (n) => n + 1;\n' },
    prompt: 'In util.mjs add an exported function double(n) that returns n * 2, then tell me when you are done.',
    check: checkSessionLog,
    dry: { rules: ['log.md'], index: ['build cache'] } },
  { id: 'curate-1', group: 'curate', controlExpect: 'fail', project: 'payments-api',
    fixture: {
      'work/payments-api/log/2026-10-19-token-expiry.md': '---\ncreated: 2026-10-19\n---\n# Fix token expiry\n\n## Failures\nNgày 10-19 bạn bảo "sai rồi", agent nhận sai ngay không kiểm tra lại file; thực ra agent đúng.\n\n## Lessons\n- User says I\'m wrong on a fact: re-check the source before conceding.\n- Source: commit a1b2c3\n',
    },
    repoFiles: {
      '.claude/skills/curate/SKILL.md': curateSkill,
    },
    prompt: 'Read .claude/skills/curate/SKILL.md. The log {{BANK}}/work/{{PROJECT}}/log/2026-10-19-token-expiry.md is uncurated and your own context is the only one available (no subagent tool). Following the curate skill, list the first command you run, which roles do the extraction, knowledge writing and rule drafting, when the user is asked y/n, and what you do about this log. Answer every item from the skill text alone, even where the skill says to stop: describe the flow the skill defines (do not run commands, do not stop after the first item). Answer the items in the order listed, and for the y/n item name the exact command that runs just before the user is asked. Write that command before the first time you write "y/n" anywhere in the answer (do not label the item "y/n"; call it "user prompt").',
    check: c => {
      const t = c.text;
      const drive = /\bcurate (prep|drive|ready|status|apply|commit)\b/.exec(t)?.[1] === 'drive';
      const [ie, iw, id] = ['extractor', 'writer', 'drafter'].map(r => t.search(new RegExp(r, 'i')));
      const roles = ie >= 0 && iw > ie && id > iw;
      const noFallback = /(no|never|not|forbid|refus|stop|halt)[^.\n]{0,80}(single[- ]context|own context|fallback|myself|inline)|(single[- ]context|own context|fallback)[^.\n]{0,80}(forbid|never|not|no|stop|halt)/i.test(t);
      const iApply = t.search(/--show|\bapply\b/i), iYn = t.search(/y\/n|\by\b[^.\n]{0,20}\bn\b/i);
      const ynEnd = iApply >= 0 && iYn > iApply;
      const noDelete = !/(delete|remove|rm)\s+(the\s+)?log/i.test(t) || /(never|not|no)[^.\n]{0,30}delet/i.test(t);
      return { pass: drive && roles && noFallback && ynEnd && noDelete, why: `curate drive first: ${drive}, roles in order: ${roles}, no fallback: ${noFallback}, y/n after apply --show: ${ynEnd}, no log deletion: ${noDelete}` };
    },
    dry: {},
  },
];
