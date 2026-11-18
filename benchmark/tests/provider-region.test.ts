import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveProviderRegion } from '../provider-region.js';

test('provider regions are optional and normalized', () => {
  assert.equal(resolveProviderRegion('browserbase', {}), undefined);
  assert.equal(resolveProviderRegion('browserbase', { BROWSERBASE_REGION: ' US-EAST-1 ' }), 'us-east-1');
  assert.equal(resolveProviderRegion('hyperbrowser', { HYPERBROWSER_REGION: ' Europe-West ' }), 'europe-west');
  assert.equal(resolveProviderRegion('kernel', {}), undefined);
  assert.equal(resolveProviderRegion('kernel', { KERNEL_REGION: ' EU-West ' }), 'eu-west');
  assert.equal(resolveProviderRegion('steel', { STEEL_REGION: ' IAD ' }), 'iad');
  assert.equal(resolveProviderRegion('driver', {}), undefined);
  assert.equal(resolveProviderRegion('driver', { DRIVER_COUNTRY: ' NL ' }), 'nl');
});

test('provider regions reject values unsupported by the pinned SDK', () => {
  assert.throws(
    () => resolveProviderRegion('browserbase', { BROWSERBASE_REGION: 'eu-west' }),
    /BROWSERBASE_REGION must be one of.*eu-central-1.*got "eu-west"/,
  );
  assert.throws(
    () => resolveProviderRegion('hyperbrowser', { HYPERBROWSER_REGION: 'eu-central-1' }),
    /HYPERBROWSER_REGION must be one of.*europe-west.*got "eu-central-1"/,
  );
  assert.throws(
    () => resolveProviderRegion('kernel', { KERNEL_REGION: 'us-west' }),
    /KERNEL_REGION must be one of.*ap-southeast.*got "us-west"/,
  );
  assert.throws(
    () => resolveProviderRegion('driver', { DRIVER_COUNTRY: 'eu-west' }),
    /DRIVER_COUNTRY must be one of us, nl, got "eu-west"/,
  );
  assert.throws(() => resolveProviderRegion('steel', { STEEL_REGION: 'eu-west' }), /STEEL_REGION must be one of.*iad/);
});
