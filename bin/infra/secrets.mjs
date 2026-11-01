// secret-scan regexes. Used by: bin/feature/log-stub.mjs (redact), bin/feature/check.mjs (lint), bin/feature/sync.mjs
// ponytail: known token shapes + `key: <long value>`; misses free-form secrets. Upgrade: gitleaks in a pre-push hook.
export const SECRETS = [
  ['aws key', /\bAKIA[0-9A-Z]{16}\b/], ['github token', /\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_\w{20,})/],
  ['api key sk-', /\bsk-[A-Za-z0-9_-]{20,}/], ['slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/], ['jwt', /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/],
  ['gcp api key', /\bAIza[\w-]{35}/], ['stripe key', /\b[sr]k_live_[A-Za-z0-9]{20,}/], ['npm token', /\bnpm_[A-Za-z0-9]{36}\b/],
  ['url credentials', /\b[a-z][a-z0-9+.-]*:\/\/[^\s:\/@<>${}]*:[^\s@\/<>${}]{3,}@/i], ['bearer token', /\bBearer\s+[A-Za-z0-9._~+\/=-]{20,}/],
  // value must look literal: not $VAR, ${..}, process.env, <placeholder>
  ['assignment', /\b(api[_-]?key|secret|password|passwd|token)\b["']?\s*[:=]\s*["']?(?![$<{]|process\.env)[^\s"'<>]{12,}/i],
  // R16: env-style NAME_(PASSWORD|SECRET|TOKEN|KEY)=value; case-sensitive, `=` only, value >= 4 chars, same literal-value guard
  ['env assignment', /\b[A-Z0-9_]*(PASSWORD|SECRET|TOKEN|KEY)[A-Z0-9_]*=["']?(?![$<{]|process\.env)[^\s"'<>]{4,}/],
];

// Replaces every SECRETS match in t with '[redacted]'. Sole owner of redaction; log-stub and tests import it.
export const redact = t => SECRETS.reduce((x, [, re]) => x.replace(new RegExp(re.source, re.flags.replace('g', '') + 'g'), '[redacted]'), t);
