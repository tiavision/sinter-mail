// The browser the browser tests run in: Chromium, or the one BROWSER names (`BROWSER=firefox npm run test:browser`).
// CI runs them in all three.
import { chromium, firefox, webkit, type Browser } from 'playwright';

const TYPES = { chromium, firefox, webkit };
export type Engine = keyof typeof TYPES;

const named = process.env.BROWSER || 'chromium';
if (!Object.hasOwn(TYPES, named)) throw new Error(`BROWSER is "${named}": it is one of ${Object.keys(TYPES).join(', ')}`);
export const ENGINE = named as Engine;

export const launch = (): Promise<Browser> => TYPES[ENGINE].launch();
