// Assembles the full list of Track 2 harnesses run-agentic.ts iterates over. Every harness here is
// autonomous-hosted (vendor's own model reasons internally). Kernel had no such product, and HyperAgent's
// reasoning loop ran in our process rather than the vendor's — neither fits this category, so both were dropped.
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
