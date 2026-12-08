// TTY color: styleText on a color-capable stdout, plain text otherwise (pipes, agents, NO_COLOR). Used by: bin/feature/setup/setup.mjs, bin/feature/bank/check.mjs
import { styleText } from 'node:util';

const useColor = Boolean(process.stdout.isTTY && !process.env.NO_COLOR && process.env.NODE_DISABLE_COLORS !== '1');
/** @typedef {import('node:util').InspectColor | readonly import('node:util').InspectColor[]} ColorFormat */
/** @param {string | ColorFormat} fmt @param {string} txt */
export const color = (fmt, txt) => (useColor ? styleText(/** @type {ColorFormat} */ (fmt), txt) : txt);
