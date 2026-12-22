import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import {
  PROP_SEED,
  PROP_ITERS,
  makeRng,
  propMsg,
  quoteShellArg,
  genShellArgv,
  genShellFlags,
  genShellHeredoc,
  genShellPipeline,
} from '../testkit.mjs';

const shellMod = process.env.BANK_PROP_OVERRIDE
  ? await import(pathToFileURL(process.env.BANK_PROP_OVERRIDE).href)
  : await import('./shell-parse.mjs');
const { splitCommandSegments, readFlag, hasFlag, resolveToken } = shellMod;

test('property: splitCommandSegments round-trips single-command argv', () => {
  const rng = makeRng(PROP_SEED);
  for (let i = 0; i < PROP_ITERS; i++) {
    const argv = genShellArgv(rng);
    const cmd = argv.map(a => quoteShellArg(rng, a)).join(' ');
    const { segments } = splitCommandSegments(cmd);
    assert.equal(segments.length, 1, propMsg(PROP_SEED, i, cmd, 'expected 1 segment'));
    assert.deepEqual(segments[0].tokens, argv, propMsg(PROP_SEED, i, { argv, cmd }, 'argv mismatch'));
  }
});

test('property: readFlag and hasFlag find flags placed anywhere in tokens', () => {
  const rng = makeRng(PROP_SEED);
  for (let i = 0; i < PROP_ITERS; i++) {
    const flags = genShellFlags(rng);
    const units = [['sub'], ['arg1'], ['arg2']];
    for (const f of flags) {
      units.push(f.equalsStyle ? [`${f.name}=${f.value}`] : [f.name, f.value]);
    }
    const tokens = ['cmd', ...rng.shuffle(units).flat()];
    for (const f of flags) {
      assert.equal(hasFlag(tokens, f.name), true, propMsg(PROP_SEED, i, { tokens, f }, 'hasFlag false'));
      assert.equal(readFlag(tokens, f.name), f.value, propMsg(PROP_SEED, i, { tokens, f }, 'readFlag mismatch'));
    }
    assert.equal(hasFlag(tokens, '--nonexistent-flag-xyz'), false, propMsg(PROP_SEED, i, tokens, 'unexpected hasFlag'));
    assert.equal(readFlag(tokens, '--nonexistent-flag-xyz'), '', propMsg(PROP_SEED, i, tokens, 'unexpected readFlag'));
  }
});

test('property: splitCommandSegments extracts exact heredoc body', () => {
  const rng = makeRng(PROP_SEED);
  for (let i = 0; i < PROP_ITERS; i++) {
    const { cmd, delim, stripTabs, body } = genShellHeredoc(rng);
    const op = stripTabs ? '<<-' : '<<';
    const quotedDelim = rng.bool(0.5) ? `'${delim}'` : delim;
    const rawBody = stripTabs && body
      ? body.split('\n').map(l => (rng.bool(0.5) ? `\t${l}` : l)).join('\n')
      : body;
    const script = rawBody ? `${cmd} ${op}${quotedDelim}\n${rawBody}\n${delim}` : `${cmd} ${op}${quotedDelim}\n${delim}`;
    const { segments, heredocs } = splitCommandSegments(script);
    assert.equal(segments.length, 1, propMsg(PROP_SEED, i, script, 'expected 1 segment'));
    assert.equal(segments[0].heredocIdx, 0, propMsg(PROP_SEED, i, script, 'expected heredocIdx 0'));
    assert.equal(heredocs[0], body, propMsg(PROP_SEED, i, script, 'heredoc body mismatch'));
  }
});

test('property: splitCommandSegments splits operators and records op fields', () => {
  const rng = makeRng(PROP_SEED);
  for (let i = 0; i < PROP_ITERS; i++) {
    const pipeline = genShellPipeline(rng);
    const cmd = pipeline
      .map((seg, idx) => `${idx === 0 ? '' : `${seg.op} `}${seg.argv.map(a => quoteShellArg(rng, a)).join(' ')}`)
      .join(' ');
    const { segments } = splitCommandSegments(cmd);
    assert.equal(segments.length, pipeline.length, propMsg(PROP_SEED, i, cmd, 'segment count mismatch'));
    for (let j = 0; j < pipeline.length; j++) {
      assert.equal(segments[j].op, pipeline[j].op, propMsg(PROP_SEED, i, { cmd, j }, 'op mismatch'));
      assert.deepEqual(segments[j].tokens, pipeline[j].argv, propMsg(PROP_SEED, i, { cmd, j }, 'tokens mismatch'));
    }
  }
});

test('resolveToken resolves a literal, a ${VAR:-default}, and tracked variables transitively', () => {
  assert.equal(resolveToken('orca'), 'orca');
  assert.equal(resolveToken('gh'), 'gh');
  assert.equal(resolveToken('${ORCA_CLI_COMMAND:-orca}'), 'orca');
  assert.equal(resolveToken('${ORCA_CMD:-codex}'), 'codex');
  assert.equal(resolveToken('${ORCA_CMD:-codex}', { ORCA_CMD: 'orca' }), 'orca');
  assert.equal(resolveToken('$UNTRACKED_VAR'), '$UNTRACKED_VAR');
  assert.equal(resolveToken('$ORCA_CMD', { ORCA_CMD: 'orca' }), 'orca');
  assert.equal(resolveToken('$ORCA_CMD', { ORCA_CMD: '${ORCA_CLI_COMMAND:-orca}' }), 'orca');
  assert.equal(resolveToken('$B', { A: 'orca', B: '$A' }), 'orca');
  assert.equal(resolveToken('$B', { A: '$B', B: '$A' }), '$B');
});

test('resolveToken substitutes variables inside a token mixing text and variables, iteratively', () => {
  assert.equal(resolveToken('repo/.worktrees/$ID', { ID: 'LBF-336' }), 'repo/.worktrees/LBF-336');
  assert.equal(resolveToken('$WT', { ID: 'LBF-336', WT: 'repo/.worktrees/$ID' }), 'repo/.worktrees/LBF-336');
  assert.equal(resolveToken('${ROOT}/sub', { ROOT: '/repo' }), '/repo/sub');
  assert.equal(resolveToken('${A:-def}/x', {}), 'def/x');
  assert.equal(resolveToken('path:$D/x', { D: '/repo' }), 'path:/repo/x');
  assert.equal(resolveToken('$D/missing', { UNRELATED: 'x' }), '$D/missing');
});

test('splitCommandSegments tracks VAR=value assignments across segments', () => {
  const plain = splitCommandSegments('ls -la');
  assert.deepEqual(plain.assignments, {});

  const prefixed = splitCommandSegments('FOO=1 orca orchestration worker-start --terminal term_1');
  assert.deepEqual(prefixed.assignments, { FOO: '1' });
  assert.equal(prefixed.segments[0].tokens[0], 'orca');

  const assigned = splitCommandSegments('ORCA_CMD="${ORCA_CLI_COMMAND:-orca}"\n"$ORCA_CMD" orchestration worker-start --terminal term_1');
  assert.deepEqual(assigned.assignments, { ORCA_CMD: '${ORCA_CLI_COMMAND:-orca}' });
  assert.equal(assigned.segments[0].tokens[0], '$ORCA_CMD');
  assert.equal(resolveToken(assigned.segments[0].tokens[0], assigned.assignments), 'orca');
});

test('splitCommandSegments does not extract heredoc inside ANSI-C or dollar-quoted tokens', () => {
  const probe = splitCommandSegments("$'a\\'<<b'");
  assert.deepEqual(probe.heredocs, []);
  assert.deepEqual(probe.segments, [{ tokens: ["a'<<b"], op: '', heredocIdx: -1 }]);

  const hexProbe = splitCommandSegments("$'a\\x27<<b'");
  assert.deepEqual(hexProbe.heredocs, []);
  assert.equal(hexProbe.segments.length, 1);
  assert.equal(hexProbe.segments[0].heredocIdx, -1);
  assert.equal(hexProbe.segments[0].tokens[0].includes('__HEREDOC_'), false);

  const dollarDouble = splitCommandSegments('$"a\\"\\<<b"');
  assert.deepEqual(dollarDouble.heredocs, []);
  assert.equal(dollarDouble.segments.length, 1);
  assert.equal(dollarDouble.segments[0].heredocIdx, -1);

  const dollarDoubleHeredocLookalike = splitCommandSegments('$"a\\"<<"b"');
  assert.deepEqual(dollarDoubleHeredocLookalike.heredocs, []);
  assert.equal(dollarDoubleHeredocLookalike.segments.length, 1);
  assert.equal(dollarDoubleHeredocLookalike.segments[0].heredocIdx, -1);
});
