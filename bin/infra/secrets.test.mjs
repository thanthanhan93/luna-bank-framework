import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SECRETS } from './secrets.mjs';

// Same application as bin/feature/log-stub.mjs redact(): every pattern, global replace, '[redacted]'.
const redact = t => SECRETS.reduce((x, [, re]) => x.replace(new RegExp(re.source, re.flags.replace('g', '') + 'g'), '[redacted]'), t);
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
