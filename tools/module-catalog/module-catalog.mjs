// Tool: generates 09-module-catalog.json from module and tool first-line headers. Run: node tools/module-catalog/module-catalog.mjs [--check]. Used by: owner.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitMs } from '../../bin/infra/git.mjs';

export const LAYERS = ['cmd', 'feature', 'entity', 'infra', 'source'];
const ROLE_MAX = 70;
const REPO = join(dirname(fileURLToPath(import.meta.url)), '../..');
export const SPEC_PATH = 'docs/overview/specs/09-module-catalog.json';

const cut = (s) => {
  const t = s.split(' Used by:')[0].split(/\. /)[0].replace(/\.$/, '').trim();
  if (t.length <= ROLE_MAX) return t;
  const head = t.slice(0, ROLE_MAX - 1);
  return `${head.slice(0, head.lastIndexOf(' '))}…`;
};

const role = (layer, src) => {
  const first = src.split('\n').find((l, i) => !(i === 0 && l.startsWith('#!')) && l.trim() !== '');
  if (first?.startsWith('//')) return cut(first.replace(/^\/\/\s*/, ''));
  const feat = layer === 'cmd' && src.match(/\.\.\/feature\/([\w/-]+)\.mjs/);
  return feat ? `thin descriptor, runs feature/${feat[1]}.mjs` : '';
};

const walk = (root, dir) =>
  readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) return walk(root, rel);
    return e.name.endsWith('.mjs') && !e.name.endsWith('.test.mjs') ? [rel] : [];
  });

const TOOL_HEADER_RE = /^\/\/ Tool:\s*(.+?)\.\s+Run:\s*(.+?)\.\s+Used by:\s*(.+?)\.$/;

const parseToolHeader = (src) => {
  const first = src.split('\n').find((l, i) => !(i === 0 && l.startsWith('#!')) && l.trim() !== '');
  const m = first?.trimEnd().match(TOOL_HEADER_RE);
  if (!m) return { role: '', run: '', usedBy: '' };
  return { role: cut(m[1]), run: m[2].trim(), usedBy: m[3].trim() };
};

const walkTools = (root) => {
  const dir = join(root, 'tools');
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(dir, e.name, `${e.name}.mjs`)))
    .map((e) => `tools/${e.name}/${e.name}.mjs`)
    .sort();
};

export function catalog(root = REPO) {
  const bin = LAYERS.flatMap((layer) =>
    walk(root, `bin/${layer}`).sort().map((path) => ({ path, layer, role: role(layer, readFileSync(join(root, path), 'utf8')) })));
  const tools = walkTools(root).map((path) => ({
    path,
    layer: 'tools',
    ...parseToolHeader(readFileSync(join(root, path), 'utf8')),
  }));
  return [...bin, ...tools];
}

const id = (p) => p.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');

const SHOW_MAX = 36;
const short = (r) => {
  const t = r.replace(/^[\w-]+ entity: the one owner of (the )?/, 'owns ').replace(/`/g, '');
  if (t.length <= SHOW_MAX) return t;
  const head = t.slice(0, SHOW_MAX - 1);
  return `${head.slice(0, head.lastIndexOf(' '))}…`;
};

const W = 300;
const H = 40;
const PITCH = 312;
const STEP = 50;
const COLS = 4;
const X0 = 40;
const LABEL = 30;
const PAD = 12;
const GAP = 18;
const TYPE = { cmd: 'frontend', feature: 'backend', entity: 'cloud', infra: 'security', source: 'external', tools: 'external' };
const BAND = {
  feature: 'feature/ - use cases (each bank command)',
  entity: 'entity/ - one owner per bank file format',
  infra: 'infra/ - fs, git, paths, hooks',
  source: 'source/ - session readers',
  tools: 'tools/ - dev, CI, and skill scripts',
};

function buildSpec(modules, revision) {
  const components = [];
  const boundaries = [];
  let y = 24;
  const place = (m, row, col, x0 = X0, y0 = y) => ({
    id: id(m.path), type: TYPE[m.layer], label: basename(m.path), sublabel: short(m.role),
    pos: [x0 + col * PITCH, y0 + row * STEP], size: [W, H], sources: [{ path: m.path }],
  });
  const grid = (list, cols, x0, y0) => list.map((m, i) => place(m, Math.floor(i / cols), i % cols, x0, y0));
  const rowsOf = (n, cols) => Math.ceil(n / cols);
  const height = (rows) => rows * STEP - (STEP - H);
  const by = (layer) => modules.filter((m) => m.layer === layer);

  const cmd = by('cmd');
  components.push({
    id: 'cmd', type: TYPE.cmd, label: `${cmd.length} command descriptors`, sublabel: 'one per bank command; loads feature/<x>.mjs lazily',
    pos: [X0, y + LABEL], size: [W * 2 + (PITCH - W), H], sources: cmd.slice(0, 2).map((m) => ({ path: m.path })),
  });
  boundaries.push({ kind: 'region', label: 'cmd/ - thin descriptors, dispatch by registry', wraps: ['cmd'], pad: PAD });
  y += LABEL + H + PAD + GAP;

  const feat = by('feature');
  const top = feat.filter((m) => m.path.split('/').length === 3);
  const cur = feat.filter((m) => m.path.split('/').length > 3);
  const top0 = y + LABEL;
  components.push(...grid(top, COLS, X0, top0));
  const cur0 = top0 + height(rowsOf(top.length, COLS)) + PAD + LABEL + 4;
  components.push(...grid(cur, COLS, X0, cur0));
  boundaries.push({ kind: 'region', label: BAND.feature, wraps: feat.map((m) => id(m.path)), pad: PAD });
  boundaries.push({ kind: 'security-group', label: 'feature/curate/ - the curate pipeline', wraps: cur.map((m) => id(m.path)), pad: PAD });
  y = cur0 + height(rowsOf(cur.length, COLS)) + PAD + GAP;

  const ent = by('entity');
  components.push(...grid(ent, COLS, X0, y + LABEL));
  boundaries.push({ kind: 'region', label: BAND.entity, wraps: ent.map((m) => id(m.path)), pad: PAD });
  y += LABEL + height(rowsOf(ent.length, COLS)) + PAD + GAP;

  const inf = by('infra');
  const src = by('source');
  const infCols = 3;
  const srcX = X0 + 3 * PITCH + 2 * PAD;
  components.push(...grid(inf, infCols, X0, y + LABEL));
  components.push(...src.map((m, i) => place(m, i, 0, srcX, y + LABEL)));
  boundaries.push({ kind: 'region', label: BAND.infra, wraps: inf.map((m) => id(m.path)), pad: PAD });
  boundaries.push({ kind: 'region', label: BAND.source, wraps: src.map((m) => id(m.path)), pad: PAD });
  y += LABEL + height(Math.max(rowsOf(inf.length, infCols), src.length)) + PAD + GAP;

  const tls = by('tools');
  if (tls.length) {
    components.push(...grid(tls, COLS, X0, y + LABEL));
    boundaries.push({ kind: 'region', label: BAND.tools, wraps: tls.map((m) => id(m.path)), pad: PAD });
  }

  return {
    schema_version: 1,
    diagram_type: 'architecture',
    meta: {
      title: 'bin/ module catalog',
      output: 'docs/overview/09-module-catalog.html',
      quality_profile: 'showcase',
      locale: 'en',
      repository: { url: 'https://github.com/thanthanhan93/luna-bank-framework', provider: 'github', revision },
      legend: { entries: { frontend: { label: 'cmd/' }, backend: { label: 'feature/' }, cloud: { label: 'entity/' }, security: { label: 'infra/' }, external: { label: 'source/' } } },
    },
    components,
    boundaries,
    cards: [{ dot: 'cyan', title: 'How to read', items: ['Layers top to bottom; imports point down only (edges: 08-code-dependencies)', 'Role = first comment line of each file; generated by tools/module-catalog/module-catalog.mjs'] }],
  };
}

export function drift(spec, modules) {
  const inSpec = new Set(spec.components.flatMap((n) => (n.sources ?? []).map((s) => s.path)).filter((p) => (p.startsWith('bin/') && !p.startsWith('bin/cmd/')) || p.startsWith('tools/')));
  const onDisk = new Set(modules.filter((m) => m.layer !== 'cmd').map((m) => m.path));
  return { missing: [...onDisk].filter((p) => !inSpec.has(p)), extra: [...inSpec].filter((p) => !onDisk.has(p)) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    const spec = JSON.parse(readFileSync(join(REPO, SPEC_PATH), 'utf8'));
    const d = drift(spec, catalog());
    if (d.missing.length || d.extra.length) {
      console.error(JSON.stringify(d, null, 2));
      process.exit(1);
    }
  } else {
    const rev = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8', timeout: gitMs() }).trim();
    writeFileSync(join(REPO, SPEC_PATH), `${JSON.stringify(buildSpec(catalog(), rev), null, 2)}\n`);
  }
}
