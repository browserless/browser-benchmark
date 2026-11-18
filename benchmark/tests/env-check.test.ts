// Tests env-check.ts's missing-env-key detection.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missingEnvKeys } from '../env-check.js';

test('missingEnvKeys returns keys that are unset or empty', () => {
  const originalFoo = process.env.TEST_ENV_CHECK_FOO;
  const originalBar = process.env.TEST_ENV_CHECK_BAR;
  try {
    delete process.env.TEST_ENV_CHECK_FOO;
    process.env.TEST_ENV_CHECK_BAR = 'set';
    assert.deepEqual(missingEnvKeys(['TEST_ENV_CHECK_FOO', 'TEST_ENV_CHECK_BAR']), ['TEST_ENV_CHECK_FOO']);
  } finally {
    if (originalFoo === undefined) delete process.env.TEST_ENV_CHECK_FOO;
    else process.env.TEST_ENV_CHECK_FOO = originalFoo;
    if (originalBar === undefined) delete process.env.TEST_ENV_CHECK_BAR;
    else process.env.TEST_ENV_CHECK_BAR = originalBar;
  }
});

test('missingEnvKeys returns an empty array when every key is set', () => {
  process.env.TEST_ENV_CHECK_BOTH = 'set';
  assert.deepEqual(missingEnvKeys(['TEST_ENV_CHECK_BOTH']), []);
  delete process.env.TEST_ENV_CHECK_BOTH;
});
