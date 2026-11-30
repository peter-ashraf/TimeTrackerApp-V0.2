import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateDeploy, FORCE_HINT } from '../scripts/deploy-guard-lib.mjs';

const ok = { dirty: false, headContainsOriginMain: true, lastDeployed: 'abc', headContainsLastDeployed: true };

test('clean, up-to-date deploy passes', () => assert.deepEqual(evaluateDeploy(ok), []));
test('first run without meta passes', () =>
  assert.deepEqual(evaluateDeploy({ ...ok, lastDeployed: null, headContainsLastDeployed: true }), []));
test('dirty tree, stale main and stale deploy are each refused', () => {
  assert.equal(evaluateDeploy({ ...ok, dirty: true }).length, 1);
  assert.equal(evaluateDeploy({ ...ok, headContainsOriginMain: false }).length, 1);
  assert.equal(evaluateDeploy({ ...ok, headContainsLastDeployed: false }).length, 1);
});
test('force hint mentions DEPLOY_FORCE', () => assert.match(FORCE_HINT, /DEPLOY_FORCE=1/));
