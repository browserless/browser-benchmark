// Track 2 autonomous-hosted harness for Notte — its own model reasons internally.
import { setTimeout as delay } from 'node:timers/promises';
import { computeBrowserSessionCostUsd } from './session-cost.js';
import { elapsed } from './timing.js';
import { MAX_AGENT_STEPS, taskPrompt } from './_shared.js';
import type { Harness } from './types.js';
import type { TaskResult } from '../../shared/results-schema.js';

const SESSION_DURATION_ATTEMPTS = 5;
const SESSION_DURATION_RETRY_MS = 1000;

// Notte reports session duration as an ISO 8601 duration such as "PT1M14.33S".
export function isoDurationSeconds(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined;
  const match = /^PT(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(value);
  if (!match || value === 'PT') return undefined;
  const [, h = '0', m = '0', sec = '0'] = match;
  return Number(h) * 3600 + Number(m) * 60 + Number(sec);
}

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
    const { NotteClient, agentStart, agentStatus, agentStop, sessionStatus } = await import('notte-sdk');
    const client = new NotteClient({ apiKey: process.env.NOTTE_API_KEY! });
    const transport = client.getClient();
    const session = client.Session();
    let agentId: string | undefined;
    // Kept here because the session forgets its ID once stopped, and the duration is read after that.
    let sessionId: string | undefined;
    let completed = false;
    let result: TaskResult | undefined;
    let runError: unknown;
    try {
      await session.start();
      sessionId = session.getId() ?? undefined;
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
    // Estimated: the closed session's duration at Notte's published browser rate. Its model tokens pass through at
    // cost but aren't reported per run, so the task's total stays unknown. Read after the task is timed; the duration
    // can take a moment to appear after the session stops.
    for (let attempt = 0; sessionId && attempt < SESSION_DURATION_ATTEMPTS; attempt++) {
      if (attempt > 0) await delay(SESSION_DURATION_RETRY_MS);
      const status = await sessionStatus({ client: transport, path: { session_id: sessionId } }).catch(() => undefined);
      const seconds = isoDurationSeconds((status?.data as { duration?: unknown } | undefined)?.duration);
      if (seconds !== undefined) {
        result.browserSessionCostUsd = computeBrowserSessionCostUsd('notte', seconds);
        break;
      }
    }
    return result;
  },
};
