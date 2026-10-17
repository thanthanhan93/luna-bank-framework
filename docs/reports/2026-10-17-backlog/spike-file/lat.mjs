import { spawnSync } from 'node:child_process';
const S = new URL('../../../../bin/bank.mjs', import.meta.url).pathname;
const t = (env, ...a) => { const r = []; let st; for (let i = 0; i < 5; i++) { const s = performance.now(); st = spawnSync('node', [S, ...a], { env: { ...process.env, ...env }, encoding: 'utf8' }); r.push(Math.round(performance.now() - s)); } return `${r.sort((a, b) => a - b)[2]} ms (exit ${st.status}) ${st.stdout.split('\n').find(l => l.startsWith('backlog')) || ''}`; };
console.log('context with   ', t({}, 'context', 'rules', '--no-mirror'));
console.log('context without', t({ BANK_NO_BACKLOG: '1' }, 'context', 'rules', '--no-mirror'));
console.log('list alone     ', t({}, 'backlog', 'list'));
console.log('offline (bank dir unreadable)', t({ MEMORY_BANK: '/nonexistent' }, 'context', 'rules', '--no-mirror'));
