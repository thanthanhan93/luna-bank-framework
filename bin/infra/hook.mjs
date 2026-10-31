// Hook output envelope: one owner of the `additionalContext` JSON the guards print on stdout (hooks/hooks.json, opencode and pi adapters read it).
export const say = (event, msg) => process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: msg } }));
