import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { notteAgentHarness } from '../../harnesses/notte.js';
import { MAX_AGENT_STEPS, taskPrompt } from '../../harnesses/_shared.js';
import type { Task } from '../../../shared/results-schema.js';

const task: Task = {
  id: 'notte-test',
  description: 'Find the price',
  startingUrl: 'https://example.test/product',
  groundTruth: '42',
  shape: 'read',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function serve(t: TestContext, agent: (request: Request) => Response | Promise<Response>) {
  const key = process.env.NOTTE_API_KEY;
  process.env.NOTTE_API_KEY = 'test-key';
  t.after(() => {
    if (key === undefined) delete process.env.NOTTE_API_KEY;
    else process.env.NOTTE_API_KEY = key;
  });
  let sessionStopped = false;
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    const path = new URL(request.url).pathname;
    if (path.endsWith('/sessions/start')) return json({ session_id: 'session-1', status: 'active' });
    if (path.endsWith('/sessions/session-1/stop')) {
      sessionStopped = true;
      return json({ session_id: 'session-1', status: 'closed' });
    }
    return agent(request);
  });
  return () => sessionStopped;
}

for (const success of [true, false]) {
  test(`Notte polls the hosted agent and preserves its ${success ? 'successful' : 'failed'} result`, async (t) => {
    let polls = 0;
    const stopped = serve(t, async (request) => {
      const path = new URL(request.url).pathname;
      if (path.endsWith('/agents/start')) {
        assert.equal(request.method, 'POST');
        assert.deepEqual(await request.json(), {
          session_id: 'session-1',
          task: taskPrompt(task),
          url: task.startingUrl,
          max_steps: MAX_AGENT_STEPS,
        });
        return json({ agent_id: 'agent-1', session_id: 'session-1', status: 'active' });
      }
      assert.ok(path.endsWith('/agents/agent-1'), `unexpected request: ${request.method} ${path}`);
      if (++polls === 1) return json({ agent_id: 'agent-1', status: 'active' });
      return json({
        agent_id: 'agent-1',
        status: 'closed',
        success,
        answer: '42',
        ...(success ? { steps: [{}, {}] } : {}),
      });
    });
    const result = await notteAgentHarness.runTask(task);
    assert.equal(result.success, success);
    assert.equal(result.errorType, success ? 'none' : 'agent-error');
    assert.equal(result.output, '42');
    assert.equal(result.providerRunId, 'agent-1');
    assert.equal(result.stepsTaken, success ? 2 : undefined);
    assert.equal(stopped(), true);
  });
}

for (const abortDuring of ['startup', 'polling', 'stop-failure']) {
  test(`Notte stops provider work and cleans up on abort during ${abortDuring}`, async (t) => {
    const controller = new AbortController();
    const aborted = new Error('benchmark deadline');
    let agentStopped = false;
    const stopped = serve(t, (request) => {
      const url = new URL(request.url);
      if (url.pathname.endsWith('/agents/start')) {
        if (abortDuring === 'startup') controller.abort(aborted);
        return json({ agent_id: 'agent-1', session_id: 'session-1', status: 'active' });
      }
      if (url.pathname.endsWith('/agents/agent-1/stop')) {
        assert.equal(request.method, 'DELETE');
        assert.equal(url.searchParams.get('session_id'), 'session-1');
        assert.equal(request.signal.aborted, false, 'cleanup must not use the cancelled request signal');
        agentStopped = true;
        return json({}, abortDuring === 'stop-failure' ? 400 : 200);
      }
      assert.ok(url.pathname.endsWith('/agents/agent-1'));
      controller.abort(aborted);
      throw aborted;
    });
    await assert.rejects(notteAgentHarness.runTask(task, controller.signal), /benchmark deadline/);
    assert.equal(agentStopped, true);
    assert.equal(stopped(), true);
    assert.equal(notteAgentHarness.timeoutSafety, 'provider-stop');
  });
}

test('Notte does not start paid work for an already-aborted task', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => {
    throw new Error('unexpected request');
  });
  await assert.rejects(
    notteAgentHarness.runTask(task, AbortSignal.abort(new Error('already aborted'))),
    /already aborted/,
  );
  assert.equal(fetch.mock.callCount(), 0);
});
