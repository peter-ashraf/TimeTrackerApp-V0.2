import test from 'node:test';
import assert from 'node:assert/strict';
import { pickStatusBanner } from '../src/utils/statusBanner.js';

test('nothing shows while online with nothing to report', () => {
  assert.equal(pickStatusBanner({ isOnline: true }), null);
});

test('offline banner shows only once the grace period confirmed it', () => {
  assert.equal(pickStatusBanner({ isOnline: false }), null);
  assert.equal(pickStatusBanner({ isOnline: false, showOfflineBanner: true }), 'offline');
});

test('online banners never show while offline', () => {
  assert.equal(
    pickStatusBanner({ isOnline: false, showOfflineBanner: true, showBackOnline: true, queuedRequests: 3, isSyncing: true, isSlowConnection: true }),
    'offline');
  assert.equal(
    pickStatusBanner({ isOnline: false, showBackOnline: true, queuedRequests: 3 }),
    null);
});

test('exactly one banner is chosen when several apply online', () => {
  assert.equal(pickStatusBanner({ isOnline: true, isSyncing: true, showBackOnline: true, queuedRequests: 2 }), 'syncing');
  assert.equal(pickStatusBanner({ isOnline: true, showBackOnline: true, queuedRequests: 2, isSlowConnection: true }), 'back-online');
  assert.equal(pickStatusBanner({ isOnline: true, queuedRequests: 2, isSlowConnection: true }), 'queued');
  assert.equal(pickStatusBanner({ isOnline: true, isSlowConnection: true }), 'slow');
});
