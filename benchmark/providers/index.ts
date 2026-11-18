// Assembles the full list of Track 1 providers run-infrastructure.ts iterates over.
import { anchorbrowser } from './anchorbrowser.js';
import { browserbase } from './browserbase.js';
import { browserless } from './browserless.js';
import { browserusecloud } from './browserusecloud.js';
import { driver } from './driver.js';
import { hyperbrowser } from './hyperbrowser.js';
import { kernelProvider } from './kernel.js';
import { notte } from './notte.js';
import { steel } from './steel.js';
import type { Provider } from './types.js';

export const providers: Provider[] = [
  browserless,
  browserbase,
  hyperbrowser,
  anchorbrowser,
  steel,
  kernelProvider,
  notte,
  browserusecloud,
  driver,
];

export * from './types.js';
