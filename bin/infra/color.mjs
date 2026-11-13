// TTY color: styleText on a color-capable stdout, plain text otherwise (pipes, agents, NO_COLOR). Used by: bin/feature/setup.mjs, bin/feature/check.mjs
import { styleText } from 'node:util';

export const useColor = Boolean(process.stdout.isTTY && !process.env.NO_COLOR && process.env.NODE_DISABLE_COLORS !== '1');
export const color = (fmt, txt) => (useColor ? styleText(fmt, txt) : txt);
