import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SECRETS, redact, scanExempt } from './secrets.mjs';

const pat = label => SECRETS.find(([l]) => l === label)[1];

// Synthetic samples, assembled from parts so no real-looking credential is committed.
const S = {
  'aws key': ['AK', 'IA', 'ABCD1234EFGH5678'].join(''),
  'github token': ['gh', 'p_', 'x'.repeat(36)].join(''),
  'api key sk-': ['s', 'k-', 'test'.repeat(5)].join(''),
  'slack token': ['xo', 'xb-', '0000000000-fakefakefake'].join(''),
  'private key': ['-----BEG', 'IN RSA ', 'PRIVATE KEY-----'].join(''),
  'jwt': ['eyJ', 'fakeheaderpart', '.eyJ', 'fakepayloadpart', '.', 'fakesigpart1'].join(''),
  'gcp api key': ['AI', 'za', 'x'.repeat(35)].join(''),
  'stripe key': ['s', 'k_live_', 'FAKEFAKEFAKEFAKEFAKE'].join(''),
  'npm token': ['np', 'm_', 'x'.repeat(36)].join(''),
  'url credentials': ['https://', 'fakeuser', ':', 'fakepass123', '@host.example'].join(''),
  'bearer token': ['Bearer ', 'x'.repeat(20)].join(''),
  'assignment': ['api_', 'key = \'', 'fakefakefake123', '\''].join(''),
};

// Near misses: the sample shape minus the one thing that makes it a match.
const NEAR = {
  'aws key': 'AKIAABCD1234EFGH567',            // 15 chars after AKIA
  'github token': 'ghx_' + 'x'.repeat(36),     // unknown prefix letter
  'api key sk-': 'sk-short',                   // under 20 chars
  'slack token': 'xoxz-0000000000-fakefakefake', // z not in [abprs]
  'private key': '-----BEGIN PUBLIC KEY-----', // not a private key
  'jwt': 'eyJfakeheaderpart.fakepayloadpart',  // only one segment
  'gcp api key': 'AIza' + 'x'.repeat(34),      // 34 chars, needs 35
  'stripe key': 'pk_live_FAKEFAKEFAKEFAKEFAKE', // publishable, not secret
  'npm token': 'npm_' + 'x'.repeat(35),        // 35 chars, needs 36
  'url credentials': 'https://host.example/path', // no user:pass@
  'bearer token': 'Bearer short',              // under 20 chars
  'assignment': 'api_key = process.env.FAKE_KEY', // env reference, not literal
};

// Exact output after redact('x <sample> y'). Pattern boundaries decide the residue:
// url credentials stops at '@', assignment stops before the closing quote.
const OUT = {
  'url credentials': 'x [redacted]host.example y',
  'assignment': "x [redacted]' y",
};

for (const [label, sample] of Object.entries(S)) {
  test(`secrets: ${label} sample is redacted`, () => {
    assert.match(sample, pat(label));
    assert.equal(redact(`x ${sample} y`), OUT[label] ?? 'x [redacted] y');
  });
}

for (const [label, sample] of Object.entries(NEAR)) {
  test(`secrets: ${label} near miss is not redacted`, () => {
    assert.doesNotMatch(sample, pat(label));
    assert.equal(redact(sample), sample);
  });
}

test('secrets: assignment redacts the literal value, not a $VAR', () => {
  assert.equal(redact('password: $PASSWORD_VALUE_HERE'), 'password: $PASSWORD_VALUE_HERE');
});

const envRule = s => SECRETS.some(([l, re]) => l === 'env assignment' && re.test(s));

test('secrets: env assignment flags env-style secret assignments', () => {
  const pw = 'fakepw1', tok = 'faketok1';
  for (const s of [`PGPASSWORD=${pw}`, `DB_PASSWORD=${pw}`, `GITHUB_TOKEN=${tok}`, `export API_KEY="${tok}"`])
    assert.ok(envRule(s), s);
  assert.equal(redact('x PGPASSWORD=fakepw1 y'), 'x [redacted] y');
});

test('secrets: env assignment leaves non-secrets alone', () => {
  for (const s of ['ANTHROPIC_AUTH_TOKEN=$NINEROUTER_KEY', 'max_tokens=4096', 'key: true', 'TOKEN=<your-token>', 'KEY=${KEY}', 'MY_KEY=abc', 'password=hunter2', 'BANK_CTX_WARN_TOKENS=1000', 'GIT_CONFIG_KEY_0=core.hooksPath', 'MAX_TOKEN=100000']) {
    assert.ok(!envRule(s), s);
    assert.equal(redact(s), s);
  }
});

// False positives from the held-back Archify HTML pages (JS code, not secrets).
const CODE = [
  "viewer.frame.contentWindow.postMessage({kind:'archify-explainer-host',token:viewer.token,theme:root.dataset.theme},'*')",
  "const token = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');",
  'const password = getPasswordFromVault(arg);',
  'secret: config.secrets.value',
  'API_TOKEN=$(vault read thing)',
  'GH_TOKEN=settings.auth.value',
  'SOME_KEY=lookup(thing)',
];
for (const line of CODE) {
  test(`secrets: code line is not a secret: ${line.slice(0, 40)}`, () => {
    for (const [, re] of SECRETS) assert.doesNotMatch(line, re);
    assert.equal(redact(line), line);
  });
}

// Real literals that must keep matching.
const KEPT = [
  ['assignment', 'password: hunter2hunter2'],
  ['assignment', 'token = "abcdef1234567890xyz"'],
  ['env assignment', 'DB_PASSWORD=hunter2hunter2'],
  ['env assignment', 'API_KEY="abcd1234efgh"'],
];
for (const [label, line] of KEPT) {
  test(`secrets: ${label} still matches ${line}`, () => assert.match(line, pat(label)));
}

test('secrets: scanExempt covers only .html under docs/ and work/<p>/docs/', () => {
  assert.ok(scanExempt('work/cds-morpheus/docs/x/page.html'));
  assert.ok(scanExempt('docs/p/page.HTML'));
  assert.ok(!scanExempt('work/p/docs/x/note.md'));
  assert.ok(!scanExempt('work/p/log/page.html'));
  assert.ok(!scanExempt('knowledge/p/page.html'));
});

test('secrets: redact keeps the full list on exempt html text', () => {
  const t = 'ghp_' + 'a'.repeat(36);
  assert.equal(redact(t), '[redacted]');
});
