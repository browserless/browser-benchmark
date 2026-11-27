// Track 2 autonomous-hosted harness for Anchor Browser — its own model reasons internally.
import { computeBrowserSessionCostUsd } from './session-cost.js';
import { elapsed } from './timing.js';
import { MAX_AGENT_STEPS, taskPrompt } from './_shared.js';
import type { Harness } from './types.js';

export const anchorAgentHarness: Harness = {
  name: 'anchor-agent',
  envKeys: ['ANCHORBROWSER_API_KEY'],
  pricingProvider: 'anchorbrowser',
  category: 'autonomous-hosted',
  timeoutSafety: 'uncancellable',
  // signal unused: agentTask() has no cancellation hook — an aborted task keeps running/billing server-side.
  // Its resolved type has no status/success field (confirmed against the SDK's .d.ts), so a non-throwing
  // failure (agent gives up, hits maxSteps) looks identical to success here. Harmless since run-agentic.ts
  // overrides success with the judge's verdict, but this harness's timeoutRate/error taxonomy are
  // optimistic by construction, not measurement, unlike harnesses with a real status field.
  runTask: async (task) => {
    const start = Date.now();
    const { agentTask } = await import('anchorbrowser');
    let stepsTaken = 0;
    const result = await agentTask(taskPrompt(task), {
      taskOptions: {
        url: task.startingUrl,
        agent: 'anthropic-cua',
        maxSteps: MAX_AGENT_STEPS,
        onAgentStep: () => {
          stepsTaken++;
        },
      },
    });
    const executionTimeS = elapsed(start);
    return {
      success: true,
      executionTimeS,
      stepsTaken,
      errorType: 'none',
      output: JSON.stringify(result.data.result),
      // Estimated: the task's elapsed time at Anchor's published browser rate and creation fee. Its AI steps are
      // billed per step on a tiered rate the run doesn't report, so the task's total stays unknown.
      browserSessionCostUsd: computeBrowserSessionCostUsd('anchorbrowser', executionTimeS),
    };
  },
};
