// Track 2 autonomous-hosted harness for Notte — its own model reasons internally.
import { setTimeout as delay } from 'node:timers/promises';
import { elapsed } from './timing.js';
import { MAX_AGENT_STEPS, taskPrompt } from './_shared.js';
import type { Harness } from './types.js';
import type { TaskResult } from '../../shared/results-schema.js';

export const notteAgentHarness: Harness = {
  name: 'notte-agent',
  envKeys: ['NOTTE_API_KEY'],
  pricingProvider: 'notte',
  category: 'autonomous-hosted',
  timeoutSafety: 'provider-stop',
  runTask: async (task, signal) => {
    const start = Date.now();
    const deadline = AbortSignal.timeout(5 * 60 * 1000);
    const runSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
    runSignal.throwIfAborted();
    const { NotteClient, agentStart, agentStatus, agentStop } = await import('notte-sdk');
    const client = new NotteClient({ apiKey: process.env.NOTTE_API_KEY! });
    const transport = client.getClient();
    const session = client.Session();
    let agentId: string | undefined;
    let completed = false;
    let result: TaskResult | undefined;
    let runError: unknown;
    try {
      await session.start();
      runSignal.throwIfAborted();
      // Let creation return its ID even if aborted mid-request, so cleanup can stop the paid run.
      const { data: agent } = await agentStart({
        client: transport,
        body: {
          session_id: session.getId()!,
          task: taskPrompt(task),
          url: task.startingUrl,
          max_steps: MAX_AGENT_STEPS,
        },
        throwOnError: true,
      });
      agentId = agent.agent_id;
      while (true) {
        runSignal.throwIfAborted();
        const { data: response } = await agentStatus({
          client: transport,
          path: { agent_id: agentId },
          signal: runSignal,
          throwOnError: true,
        });
        if (response.status === 'closed') {
          completed = true;
          result = {
            success: response.success ?? false,
            executionTimeS: elapsed(start),
            // Missing steps are unknown, not zero.
            stepsTaken: response.steps?.length,
            errorType: response.success ? 'none' : 'agent-error',
            providerRunId: agentId,
            output: response.answer ?? undefined,
          };
          break;
        }
        await delay(1000, undefined, { signal: runSignal });
      }
    } catch (error) {
      runError = error;
    } finally {
      if (agentId && !completed) {
        try {
          await agentStop({
            client: transport,
            path: { agent_id: agentId },
            query: { session_id: session.getId()! },
            throwOnError: true,
          });
        } catch (error) {
          runError ??= error;
        }
      }
      try {
        await session.stop();
      } catch (error) {
        if (!runError && !result) runError = error;
      }
    }
    if (runError) throw runError;
    if (!result) throw new Error('Notte returned without a result');
    return result;
  },
};
