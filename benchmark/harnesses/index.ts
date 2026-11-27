// Assembles the full list of Track 2 harnesses run-agentic.ts iterates over. Every harness here is
// autonomous-hosted (vendor's own model reasons internally), so providers without such a product, such as
// Kernel, aren't part of Track 2.
import { anchorAgentHarness } from './anchor-browser.js';
import { browserbaseAgentsHarness } from './browserbase-agents.js';
import { browserlessAgentHarness } from './browserless-agent.js';
import { firecrawlAgentHarness } from './firecrawl-agent.js';
import { notteAgentHarness } from './notte.js';
import { browserUseAgentHarness } from './browser-use-cloud.js';
import type { Harness } from './types.js';

export const HARNESSES: Harness[] = [
  anchorAgentHarness,
  browserbaseAgentsHarness,
  browserlessAgentHarness,
  firecrawlAgentHarness,
  notteAgentHarness,
  browserUseAgentHarness,
];

export * from './types.js';
