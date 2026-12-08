export { splitCommandSegments } from '../../../../bin/infra/shell-parse.mjs';

export function readFlag(tokens, name) {
  for (let i = 0; i < Math.min(tokens.length, 2); i++) {
    if (tokens[i] === name && i + 1 < tokens.length) return tokens[i + 1];
    if (tokens[i].startsWith(`${name}=`)) return tokens[i].slice(name.length + 1);
  }
  return '';
}

export function hasFlag(tokens, name) {
  return tokens.slice(0, 2).some(t => t === name || t.startsWith(`${name}=`));
}
