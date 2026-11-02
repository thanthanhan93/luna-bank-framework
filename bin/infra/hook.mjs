// Hook output envelope: one owner of the `additionalContext` JSON the guards print on stdout (hooks/hooks.json, opencode and pi adapters read it).
export const hookOut = (event, fields) => ({ hookSpecificOutput: { hookEventName: event, ...fields } });
export const say = (event, msg) => process.stdout.write(JSON.stringify(hookOut(event, { additionalContext: msg })));
