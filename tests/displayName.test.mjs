import test from 'node:test';
import assert from 'node:assert/strict';
import { getDisplayName, resolveDisplayName } from '../src/utils/displayName.js';

const user = { username: 'peter_ashraf', fullName: 'peter_ashraf' };

test('never returns the username', () => {
  assert.equal(getDisplayName({ name: 'peter_ashraf' }, user), null);
  assert.equal(getDisplayName({ name: '' }, user), null);
  assert.equal(getDisplayName({ name: 'Peter Ryad' }, user), 'Peter Ryad');
  assert.equal(getDisplayName({ name: 'peter_ashraf' }, { ...user, fullName: 'Peter R' }), 'Peter R');
});

test('real cloud name wins', () => {
  assert.deepEqual(
    resolveDisplayName({ cloudName: 'Peter Ryad', localName: 'Old', username: 'peter_ashraf' }),
    { name: 'Peter Ryad', pushToCloud: false });
});

test('username-valued cloud name never overwrites real local name; local is pushed', () => {
  assert.deepEqual(
    resolveDisplayName({ cloudName: 'peter_ashraf', localName: 'Peter Ryad', username: 'peter_ashraf' }),
    { name: 'Peter Ryad', pushToCloud: true });
  assert.deepEqual(
    resolveDisplayName({ cloudName: '', localName: 'Peter Ryad', username: 'peter_ashraf' }),
    { name: 'Peter Ryad', pushToCloud: true });
});

test('pending local change beats cloud', () => {
  assert.deepEqual(
    resolveDisplayName({ cloudName: 'Old', localName: 'New', username: 'u', localPending: true }),
    { name: 'New', pushToCloud: true });
});

test('nothing real known gives empty name', () => {
  assert.deepEqual(
    resolveDisplayName({ cloudName: 'u', localName: 'u', username: 'u' }),
    { name: '', pushToCloud: false });
});
