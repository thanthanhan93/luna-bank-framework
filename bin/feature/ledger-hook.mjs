// Dispatch and outcome ledger hook (`bank ledger-hook`): records dispatch, unit:done, review and pr:open rows from canonical hook JSON. Used by: bin/cmd/ledger-hook.mjs.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BANK } from '../infra/roots.mjs';
import { branch, project } from '../infra/git.mjs';
import { appendAction } from '../entity/action-ledger.mjs';
import { claimedBy } from '../entity/backlog.mjs';
import { ROLES, readRoleEntry } from '../entity/role-map.mjs';

const REVIEWER_ROLES = new Set(['reviewer', 'thermo-nuclear-reviewer', 'thermo-nuclear-code-quality-review-subagent', 'thermo-nuclear-review-subagent']);
const AGENT_TOOLS = new Set(['Agent', 'Subagent', 'invoke_subagent']);
const CLI_MAP = { antigravity: 'agy', claude: 'claude', opencode: 'opencode', agy: 'agy' };

const readStdin = () => {
  try { return process.stdin.isTTY ? '' : readFileSync(0, 'utf8'); } catch { return ''; }
};

function splitCommandSegments(cmd) {
  const segments = [[]];
  let cur = '', quote = '', esc = false;
  const s = String(cmd ?? '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (esc) {
      if (ch !== '\n' && ch !== '\r') cur += ch;
      esc = false;
      continue;
    }
    if (ch === '\\' && quote !== "'") { esc = true; continue; }
    if (quote) {
      if (ch === quote) quote = '';
      else cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === ';' || ch === '|' || ch === '\n' || ch === '\r') {
      if (cur) { segments[segments.length - 1].push(cur); cur = ''; }
      if (ch === '|' && s[i + 1] === '|') i++;
      if (segments[segments.length - 1].length) segments.push([]);
      continue;
    }
    if (ch === '&' && s[i + 1] === '&') {
      if (cur) { segments[segments.length - 1].push(cur); cur = ''; }
      i++;
      if (segments[segments.length - 1].length) segments.push([]);
      continue;
    }
    if (/\s/.test(ch)) {
      if (cur) { segments[segments.length - 1].push(cur); cur = ''; }
      continue;
    }
    cur += ch;
  }
  if (cur) segments[segments.length - 1].push(cur);
  return segments.filter(seg => seg.length > 0).map(seg => {
    let k = 0;
    while (k < seg.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(seg[k])) k++;
    return seg.slice(k);
  }).filter(seg => seg.length > 0);
}

function readFlag(tokens, name) {
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] === name && i + 1 < tokens.length) return tokens[i + 1];
    if (tokens[i].startsWith(`${name}=`)) return tokens[i].slice(name.length + 1);
  }
  return '';
}

function hasFlag(tokens, name) {
  return tokens.some(t => t === name || t.startsWith(`${name}=`));
}

function normalizeRole(raw) {
  const clean = String(raw ?? '').replace(/^(?:luna-bank|pstack):/, '').trim().toLowerCase();
  if (!clean) return '?';
  if (ROLES.includes(clean)) return clean;
  if (clean === 'general' || clean === 'general-purpose' || clean === 'self') return 'subagent';
  return clean;
}

function roleFromSpec(specText) {
  const m = String(specText ?? '').match(/prompts\/agents\/([a-z0-9-]+)\.md/i);
  return m ? normalizeRole(m[1]) : '?';
}

export function parseReportFields(text) {
  const s = String(text ?? '');
  const commitMatch = s.match(/^COMMIT:\s*([0-9a-f]{7,40})\b/mi);
  const testsMatch = s.match(/^TESTS:\s*(.+)$/mi);
  const verdictMatch = s.match(/^VERDICT:\s*([A-Z_]+)/mi);
  const reviewedMatch = s.match(/^REVIEWED:\s*(\S+)/mi);
  const findings = {};
  for (const sev of ['critical', 'major', 'minor', 'nit']) {
    const m = s.match(new RegExp(`\\b${sev}\\s*[:=]\\s*(\\d+)`, 'i')) || s.match(new RegExp(`(\\d+)\\s+${sev}\\b`, 'i'));
    if (m) findings[sev] = Number(m[1]);
  }
  return {
    commit: commitMatch ? commitMatch[1] : null,
    tests: testsMatch ? testsMatch[1].trim() : null,
    verdict: verdictMatch ? verdictMatch[1].toUpperCase() : null,
    range: reviewedMatch ? reviewedMatch[1] : null,
    findings: Object.keys(findings).length ? findings : null,
  };
}

function responseText(resp) {
  if (typeof resp === 'string') return resp;
  if (resp && typeof resp === 'object') {
    if (typeof resp.text === 'string') return resp.text;
    if (typeof resp.output === 'string') return resp.output;
    if (typeof resp.stdout === 'string') return resp.stdout;
    try { return JSON.stringify(resp); } catch { return ''; }
  }
  return '';
}

function parseOrcaWorkerStartOutput(resp) {
  let obj = resp && typeof resp === 'object' ? resp : null;
  if (!obj && typeof resp === 'string') {
    try { obj = JSON.parse(resp); } catch {}
  }
  const r = obj?.result && typeof obj.result === 'object' ? obj.result : obj;
  const text = responseText(resp);
  const dispatchId = r?.dispatchId ?? r?.dispatch_id ?? (text.match(/\b(ctx_[a-f0-9]+)\b/)?.[1] || null);
  const terminal = r?.terminal ?? (text.match(/\b(term_[a-f0-9-]+)\b/)?.[1] || null);
  return { dispatchId, terminal };
}

function handleSubagentDispatch(event, { bank, cwd, env, cli }) {
  const input = event.tool_input ?? {};
  const resp = event.tool_response && typeof event.tool_response === 'object' ? event.tool_response : {};
  const rawType = input.subagent_type ?? input.type_name ?? input.agent ?? input.role ?? '';
  let role = normalizeRole(rawType);
  if (role === '?' || role === 'subagent') {
    const fromPrompt = roleFromSpec(input.prompt);
    if (fromPrompt !== '?') role = fromPrompt;
  }
  const requestedModel = input.model ? String(input.model) : null;
  const resolvedModel = resp.resolvedModel ? String(resp.resolvedModel) : null;
  const model = requestedModel || resolvedModel || null;
  const effort = input.effort ? String(input.effort) : null;
  const childSession = resp.agentId ?? resp.sessionID ?? resp.metadata?.sessionID ?? resp.output?.sessionID ?? null;
  const detail = `via=subagent role=${role} model=${model || '-'} effort=${effort || '-'} child=${childSession || '-'}`;
  appendAction(
    {
      action: 'dispatch',
      cli,
      session: event.session_id || '',
      role,
      detail,
      meta: { via: 'subagent', model, ...(resolvedModel ? { resolved_model: resolvedModel } : {}), effort, child_session: childSession, dispatch_id: null },
    },
    { bank, cwd, env },
  );
}

function handleOrcaWorkerStart(tokens, event, { bank, cwd, env, cli }) {
  const rawAgent = readFlag(tokens, '--agent');
  const targetCli = CLI_MAP[rawAgent.toLowerCase()] || rawAgent || cli;
  const model = readFlag(tokens, '--model') || null;
  const effort = readFlag(tokens, '--effort') || null;
  const rawWt = readFlag(tokens, '--worktree');
  const wtPath = rawWt ? resolve(cwd, rawWt.replace(/^path:/, '')) : '';
  const specFile = readFlag(tokens, '--spec-file');
  let specText = readFlag(tokens, '--spec');
  if (!specText && specFile) {
    const absSpec = resolve(cwd, specFile);
    if (existsSync(absSpec)) try { specText = readFileSync(absSpec, 'utf8'); } catch {}
  }
  const role = roleFromSpec(specText);
  const { dispatchId, terminal } = parseOrcaWorkerStartOutput(event.tool_response);
  const targetDir = wtPath && existsSync(wtPath) ? wtPath : cwd;
  const br = branch(targetDir) || undefined;
  const proj = project(targetDir);
  const item = proj && br && br !== '?' && br !== 'HEAD' ? claimedBy(proj, br, bank) : undefined;
  const detail = `via=orca role=${role} cli=${targetCli} model=${model || '-'} effort=${effort || '-'} dispatch=${dispatchId || '-'}`;
  appendAction(
    {
      action: 'dispatch',
      ...(proj ? { project: proj } : {}),
      cli: targetCli,
      session: event.session_id || '',
      ...(terminal ? { actor: terminal } : {}),
      role,
      ...(br ? { branch: br } : {}),
      ...(item ? { item } : {}),
      detail,
      meta: { via: 'orca', target_cli: targetCli, model, effort, child_session: null, dispatch_id: dispatchId, terminal },
    },
    { bank, cwd: targetDir, env },
  );
}

function handleOrcaWorkerDone(tokens, event, { bank, cwd, env, cli }) {
  if (readFlag(tokens, '--type') !== 'worker_done') return;
  const outcome = readFlag(tokens, '--outcome') || 'succeeded';
  const body = readFlag(tokens, '--body');
  const subject = readFlag(tokens, '--subject');
  const from = readFlag(tokens, '--from');
  const dispatchId = readFlag(tokens, '--dispatch-id') || null;
  const taskId = readFlag(tokens, '--task-id') || null;
  const role = (from && readRoleEntry(from, bank)?.role) || '?';
  const report = parseReportFields(`${subject}\n${body}`);
  const detail = `dispatch=${dispatchId || '-'} role=${role} status=${outcome}${report.commit ? ` commit=${report.commit}` : ''}`;
  appendAction(
    {
      action: 'unit:done',
      cli,
      session: event.session_id || '',
      ...(from ? { actor: from } : {}),
      role,
      detail,
      meta: { via: 'orca', child_session: event.session_id || null, dispatch_id: dispatchId, task_id: taskId, status: outcome, commit: report.commit, tests: report.tests },
    },
    { bank, cwd, env },
  );
  if (REVIEWER_ROLES.has(role) || report.verdict || report.range) {
    appendAction(
      {
        action: 'review',
        cli,
        session: event.session_id || '',
        ...(from ? { actor: from } : {}),
        role,
        detail: `dispatch=${dispatchId || '-'} verdict=${report.verdict || '-'} range=${report.range || '-'}`,
        meta: { via: 'orca', child_session: event.session_id || null, dispatch_id: dispatchId, verdict: report.verdict, range: report.range, findings: report.findings },
      },
      { bank, cwd, env },
    );
  }
}

function handlePrOpen(tokens, event, { bank, cwd, env, cli }) {
  const head = readFlag(tokens, '--head');
  const text = responseText(event.tool_response);
  const urlMatch = text.match(/https:\/\/[^\s]+\/pull\/(\d+)/);
  const pr = urlMatch ? Number(urlMatch[1]) : (text.match(/\bPR\s*#?(\d+)\b/i)?.[1] ? Number(text.match(/\bPR\s*#?(\d+)\b/i)[1]) : null);
  const url = urlMatch ? urlMatch[0] : null;
  appendAction(
    {
      action: 'pr:open',
      cli,
      session: event.session_id || '',
      ...(head ? { branch: head } : {}),
      detail: `PR #${pr ?? '?'}${url ? ` ${url}` : ''}`,
      meta: { pr, url },
    },
    { bank, cwd, env },
  );
}

function handleSubagentStop(event, { bank, cwd, env, cli }) {
  const childSession = event.agent_id || event.session_id || null;
  const role = normalizeRole(event.agent_type);
  const status = event.status ? String(event.status) : 'stopped';
  const report = parseReportFields(event.last_assistant_message);
  appendAction(
    {
      action: 'unit:done',
      cli,
      session: event.session_id || '',
      role,
      detail: `child=${childSession || '-'} role=${role} status=${status}${report.commit ? ` commit=${report.commit}` : ''}`,
      meta: { via: 'subagent', child_session: childSession, dispatch_id: null, status, commit: report.commit, tests: report.tests },
    },
    { bank, cwd, env },
  );
  if (REVIEWER_ROLES.has(role) || report.verdict || report.range) {
    appendAction(
      {
        action: 'review',
        cli,
        session: event.session_id || '',
        role,
        detail: `child=${childSession || '-'} verdict=${report.verdict || '-'} range=${report.range || '-'}`,
        meta: { via: 'subagent', child_session: childSession, dispatch_id: null, verdict: report.verdict, range: report.range, findings: report.findings },
      },
      { bank, cwd, env },
    );
  }
}

export function processLedgerHook(event, { cli: cliArg, bank = BANK, env = process.env } = {}) {
  if (!event || typeof event !== 'object' || Array.isArray(event)) return;
  const cli = cliArg || event.cli || '?';
  const cwd = event.cwd || process.cwd();
  const hook = event.hook_event_name;
  if (hook === 'PostToolUse') {
    const tool = event.tool_name;
    if (AGENT_TOOLS.has(tool)) return handleSubagentDispatch(event, { bank, cwd, env, cli });
    if (tool === 'Bash') {
      const cmd = String(event.tool_input?.command ?? '');
      for (const tokens of splitCommandSegments(cmd)) {
        if (tokens[0] === 'orca' && tokens[1] === 'orchestration' && tokens[2] === 'worker-start') {
          handleOrcaWorkerStart(tokens, event, { bank, cwd, env, cli });
        } else if (tokens[0] === 'orca' && tokens[1] === 'orchestration' && tokens[2] === 'send' && hasFlag(tokens, '--type')) {
          handleOrcaWorkerDone(tokens, event, { bank, cwd, env, cli });
        } else if ((tokens[0] === 'gh' || tokens[0] === 'gh-axi') && tokens[1] === 'pr' && tokens[2] === 'create') {
          handlePrOpen(tokens, event, { bank, cwd, env, cli });
        }
      }
      return;
    }
    return;
  }
  if (hook === 'SubagentStop' || (hook === 'Stop' && cli === 'agy')) return handleSubagentStop(event, { bank, cwd, env, cli });
}

export function ledgerHookMain(args = [], { bank = BANK, env = process.env, readInput = readStdin } = {}) {
  try {
    let cli = '';
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--cli' && args[i + 1] && !args[i + 1].startsWith('--')) { cli = args[i + 1]; break; }
      if (args[i].startsWith('--cli=')) { cli = args[i].slice(6); break; }
    }
    const raw = readInput();
    if (!raw || !raw.trim()) return 0;
    const event = JSON.parse(raw);
    processLedgerHook(event, { cli, bank, env });
  } catch {}
  return 0;
}
