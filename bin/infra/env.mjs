// Env-driven numeric settings: one parse rule for every BANK_* duration or cap.
export const envMs = (name, fallback, env = process.env) => {
  const n = Number(env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};
