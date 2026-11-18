// Tests Browserless endpoint normalization without making a network connection.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserlessHttpUrl, browserlessWsEndpointIdentity, browserlessWsUrl } from '../browserless-endpoint.js';

function withEndpoint(endpoint: string | undefined, run: () => void): void {
  const original = process.env.BROWSERLESS_WS_ENDPOINT;
  try {
    if (endpoint === undefined) delete process.env.BROWSERLESS_WS_ENDPOINT;
    else process.env.BROWSERLESS_WS_ENDPOINT = endpoint;
    run();
  } finally {
    if (original === undefined) delete process.env.BROWSERLESS_WS_ENDPOINT;
    else process.env.BROWSERLESS_WS_ENDPOINT = original;
  }
}

test('browserlessWsUrl appends paths and preserves configured authentication query parameters', () => {
  withEndpoint('wss://production-ams.browserless.io/base/?token=endpoint-token&region=ams', () => {
    assert.equal(
      browserlessWsUrl('/chromium/cli?token=environment-token&humanlike=true'),
      'wss://production-ams.browserless.io/base/chromium/cli?token=endpoint-token&region=ams&humanlike=true',
    );
  });
});

test('Browserless endpoints require encrypted WebSockets', () => {
  withEndpoint('ws://production-ams.browserless.io', () => {
    assert.throws(() => browserlessWsUrl('/?token=test'), /must use wss:/);
  });
});

test('invalid endpoint errors do not echo configured secrets', () => {
  withEndpoint('not a URL?token=do-not-echo', () => {
    assert.throws(
      () => browserlessWsUrl('/?token=test'),
      (error: unknown) =>
        error instanceof Error && /valid URL/.test(error.message) && !/do-not-echo/.test(error.message),
    );
  });
});

test('browserlessWsEndpointIdentity omits credentials, query parameters, fragments, and trailing slashes', () => {
  withEndpoint('wss://user:password@production-ams.browserless.io/base/?token=secret#fragment', () => {
    assert.equal(browserlessWsEndpointIdentity(), 'wss://production-ams.browserless.io/base');
  });
});

test('browserlessHttpUrl serves the same fleet and base path over HTTPS', () => {
  withEndpoint('wss://production-ams.browserless.io/base?region=ams', () => {
    assert.equal(
      browserlessHttpUrl('/agent/run/run_1?token=t'),
      'https://production-ams.browserless.io/base/agent/run/run_1?region=ams&token=t',
    );
  });
});
