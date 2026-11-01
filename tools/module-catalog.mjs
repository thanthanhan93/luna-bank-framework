// Module catalog: bin/ layer modules with a role line, and the archify tree spec built from them
// (docs/overview/09-module-catalog.html). Roles come from each file's first comment; none are hand-edited.
// Run `node tools/module-catalog.mjs` to rewrite docs/overview/specs/09-module-catalog.json.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

export const LAYERS = ['cmd', 'feature', 'entity', 'infra', 'source'];
const ROLE_MAX = 70;
const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
export const SPEC_PATH = 'docs/overview/specs/09-module-catalog.json';

const cut = (s) => {
  const t = s.split(' Used by:')[0].split(/\. /)[0].replace(/\.$/, '').trim();
  if (t.length <= ROLE_MAX) return t;
  const head = t.slice(0, ROLE_MAX - 1);
  return `${head.slice(0, head.lastIndexOf(' '))}…`;
};

const role = (file, layer, src) => {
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

export function catalog(root = REPO) {
  return LAYERS.flatMap((layer) =>
    walk(root, `bin/${layer}`).sort().map((path) => ({ path, layer, role: role(path, layer, readFileSync(join(root, path), 'utf8')) })));
}

const id = (p) => p.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');

export function buildSpec(modules, revision) {
  const nodes = [{ id: 'bin', label: 'bin/', sublabel: `${modules.length} modules in 5 layers; imports point down only` }];
  for (const layer of LAYERS) {
    const mine = modules.filter((m) => m.layer === layer);
    nodes.push({ id: layer, label: `${layer}/`, parent: 'bin', sublabel: `${mine.length} modules` });
    const sub = new Set();
    for (const m of mine) {
      const rest = m.path.split('/').slice(2);
      let parent = layer;
      if (rest.length > 1) {
        const dir = `${layer}_${rest[0]}`;
        if (!sub.has(dir)) {
          sub.add(dir);
          nodes.push({ id: dir, label: `${rest[0]}/`, parent: layer, sublabel: `${mine.filter((x) => x.path.split('/')[2] === rest[0]).length} modules` });
        }
        parent = dir;
      }
      nodes.push({ id: id(m.path), label: basename(m.path), parent, ...(m.role && { sublabel: m.role }), sources: [{ path: m.path }] });
    }
  }
  return {
    schema_version: 1,
    diagram_type: 'tree',
    meta: {
      title: 'bin/ module catalog',
      subtitle: 'Every non-test module per layer with its role (first comment line of the file). Generated: tools/module-catalog.mjs.',
      output: 'docs/overview/09-module-catalog.html',
      quality_profile: 'showcase',
      locale: 'en',
      repository: { url: 'https://github.com/thanthanhan93/luna-bank-framework', provider: 'github', revision },
    },
    layout: { direction: 'right' },
    nodes,
  };
}

// Paths in a spec that point at modules (nodes with a bin/ source), against paths on disk.
export function drift(spec, modules) {
  const inSpec = new Set(spec.nodes.flatMap((n) => (n.sources ?? []).map((s) => s.path)).filter((p) => p.startsWith('bin/')));
  const onDisk = new Set(modules.map((m) => m.path));
  return { missing: [...onDisk].filter((p) => !inSpec.has(p)), extra: [...inSpec].filter((p) => !onDisk.has(p)) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const rev = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).trim();
  writeFileSync(join(REPO, SPEC_PATH), `${JSON.stringify(buildSpec(catalog(), rev), null, 2)}\n`);
}
